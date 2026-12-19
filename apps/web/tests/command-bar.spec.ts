import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { mock } from './fixtures';

// The command bar (Cmd+K on a Mac, Ctrl+K elsewhere; components/CommandBar.tsx). Every /api call is answered here with
// fictional data and example.com addresses: nothing reaches a Taurus server, no AI is asked and no timer is set.
const shots = process.env.TAURUS_COMMAND_SHOTS ?? '../../qa-local/taurus/command';
const iso = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

const connectors = [
  { id: 'gmail', name: 'Gmail', group: 'Mail', reads: 'Unread primary inbox.', auth: 'oauth', connected: true, ready: true, missing: [], fields: [], setup: 'Create an OAuth client.', setupUrl: 'https://console.example.com', redirectUri: 'http://localhost:8787/api/oauth/callback' },
  { id: 'outlook-mail', name: 'Outlook Mail', group: 'Mail', reads: 'Unread focused inbox.', auth: 'oauth', connected: false, ready: true, missing: [], fields: [], setup: 'Sign in.', setupUrl: 'https://console.example.com' },
  { id: 'google-calendar', name: 'Google Calendar', group: 'Calendar and meetings', reads: 'Today and tomorrow.', auth: 'oauth', connected: true, ready: true, missing: [], fields: [], setup: 'Sign in.', setupUrl: 'https://console.example.com' },
  { id: 'slack', name: 'Slack', group: 'Chat', reads: 'Mentions and DMs.', auth: 'fields', connected: false, ready: false, missing: ['Token'], fields: [], setup: 'Add a token.', setupUrl: 'https://console.example.com' },
  { id: 'whoop', name: 'WHOOP', group: 'Health', reads: 'Recovery and sleep.', auth: 'oauth', connected: false, ready: true, oneClick: true, missing: [], fields: [], setup: 'Sign in.', setupUrl: 'https://console.example.com' },
];
const bots = [
  { id: 'mine-jade01', name: 'Jade', roleId: 'research', job: '', colour: '#7FC1EE', face: { horn: 1, eyes: 2 } },
  { id: 'mine-milo02', name: 'Milo', roleId: 'inbox', job: '', colour: '#F57EB6', face: { horn: 3, eyes: 0 } },
];
const hit = (title: string, up: string, snippet: string) => ({ title, up, snippet, files: [], score: 3 });
// What the Brain finds for a search; "boa" answers late, after the newer search, and must never show.
function found(q: string) {
  if (q === 'boa') return [hit('Boat trip packing list', 'Me', 'Life jackets, sunscreen')];
  if (q.startsWith('board')) return [hit('Board seat notes', 'Work', 'Dana wants one independent seat, chosen together.')];
  if (q.startsWith('ma')) return [hit('Mail rules', 'Me', 'Anything from dana@example.com goes to the top.'), hit('Maya Example', 'People', 'Birthday June 4. Likes the Example Club.')];
  return [];
}
const brainGraph = { nodes: [{ id: 'Work', title: 'Work', kind: 'hub', size: 2 }, { id: 'Board seat notes', title: 'Board seat notes', kind: 'note', up: 'Work', size: 1 }], links: [{ source: 'Board seat notes', target: 'Work' }] };
const brainNote = (title: string) => ({ title, path: `Work/${title}.md`, hub: false, up: 'Work', tags: [], updated: iso(-60), body: 'Dana wants one independent seat, chosen together.\n', links: [], files: [] });

const bar = (page: Page) => page.locator('dialog.command');
const field = (page: Page) => page.getByRole('combobox', { name: 'Jump to or ask' });
const chosen = (page: Page) => bar(page).locator('[role="option"][aria-selected="true"]');
const option = (page: Page, name: string | RegExp) => bar(page).getByRole('option', { name });

async function start(page: Page, hash = '#hud') {
  const asked: { text: string; via?: string }[] = [];
  const searched: string[] = [];
  // Anything this file doesn't answer gets a plain "not here" instead of the network.
  await page.route('**/api/**', r => r.request().url().includes('/stream')
    ? r.fulfill({ status: 200, headers: { 'Content-Type': 'text/event-stream' }, body: 'retry: 600000\n: idle\n\n' })
    : r.fulfill({ status: 404, json: { error: 'Not part of this test.' } }));
  await mock(page);
  await page.route('**/api/connectors', r => r.fulfill({ json: { connectors, redirectUri: 'http://localhost:8787/api/oauth/callback', home: '~/.taurus' } }));
  await page.route('**/api/brain/search?**', async r => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    searched.push(q);
    if (q === 'boa') await new Promise(done => setTimeout(done, 700));
    return r.fulfill({ json: { results: found(q) } });
  });
  await page.route('**/api/brain', r => r.fulfill({ json: { graph: brainGraph, suggestions: [], added: 0, folder: '~/.taurus/brain' } }));
  await page.route('**/api/brain/note?**', r => r.fulfill({ json: { note: brainNote(new URL(r.request().url()).searchParams.get('title') ?? '') } }));
  await page.route('**/api/ask', r => {
    const body = r.request().postDataJSON();
    asked.push({ text: body.turns.at(-1).text, via: body.via });
    return r.fulfill({ json: { provider: '', text: 'Timer set for 10 minutes.', proposals: [] } });
  });
  await page.addInitScript(list => { try { localStorage.setItem('taurus-bots', JSON.stringify(list)); } catch { /* storage blocked */ } }, bots);
  await page.goto(`/${hash}`);
  await expect(page.locator('#ask-input')).toBeVisible();
  return { asked, searched };
}
async function openBar(page: Page) {
  await page.keyboard.press('ControlOrMeta+K');
  await expect(bar(page)).toBeVisible();
  await expect(field(page)).toBeFocused();
}

test('opens on Cmd/Ctrl+K in the next frame, even from the chat field, without moving the page; Esc and Cmd/Ctrl+K close it and give focus back', async ({ page }) => {
  // Registered before the app's own listener, so the clock starts as the key goes down.
  await page.addInitScript(() => {
    const w = window as unknown as { timing: { open: number; seen: number }[] };
    w.timing = [];
    window.addEventListener('keydown', e => {
      if (e.key.toLowerCase() !== 'k' || document.querySelector('dialog.command[open]')) return;
      const t0 = e.timeStamp;
      let open = -1;
      const frame = () => {
        const d = document.querySelector<HTMLDialogElement>('dialog.command');
        const now = performance.now();
        if (d?.open && open < 0) open = now - t0;
        if (d?.open && Number(getComputedStyle(d).opacity) >= 0.9) { w.timing.push({ open, seen: now - t0 }); return; }
        if (now - t0 < 1000) requestAnimationFrame(frame); else w.timing.push({ open, seen: -1 });
      };
      requestAnimationFrame(frame);
    }, { capture: true });
  });
  await start(page);
  const chat = page.locator('#ask-input');
  await chat.click();
  await chat.fill('half a thought');
  // Measured once the page has settled, as when you'd reach for it; the first open is the cold one.
  for (let i = 0; i < 2; i++) await page.evaluate(() => new Promise(done => requestIdleCallback(() => done(null), { timeout: 2000 })));
  const before = await page.evaluate(() => ({ stage: document.querySelector('.stage')!.getBoundingClientRect().toJSON(), width: document.documentElement.clientWidth, scroll: scrollY }));

  await openBar(page);
  const timing = (await page.waitForFunction(() => (window as unknown as { timing: { open: number; seen: number }[] }).timing[0]).then(h => h.jsonValue()))!;
  console.log(`    first open: on screen in the frame ${timing.open.toFixed(1)} ms after the key; 90% opaque at ${timing.seen.toFixed(1)} ms`);
  expect(timing.open).toBeGreaterThanOrEqual(0);
  expect(timing.open).toBeLessThan(80);
  expect(timing.seen).toBeGreaterThanOrEqual(0);
  expect(timing.seen).toBeLessThan(120);
  expect(await page.evaluate(() => ({ stage: document.querySelector('.stage')!.getBoundingClientRect().toJSON(), width: document.documentElement.clientWidth, scroll: scrollY }))).toEqual(before);
  // The chat panel underneath is left as it was.
  await expect(chat).toHaveValue('half a thought');

  await page.keyboard.press('Escape');
  await expect(bar(page)).toBeHidden();
  await expect(chat).toBeFocused();
  await expect(chat).toHaveValue('half a thought');

  await openBar(page);
  await page.keyboard.type('gm');
  await page.keyboard.press('ControlOrMeta+K');
  await expect(bar(page)).toBeHidden();
  await expect(chat).toBeFocused();
  // It opens fresh each time, and warm it is quicker still.
  await openBar(page);
  await expect(field(page)).toHaveValue('');
  const warm = (await page.waitForFunction(() => (window as unknown as { timing: { open: number; seen: number }[] }).timing[2]).then(h => h.jsonValue()))!;
  console.log(`    third open: on screen ${warm.open.toFixed(1)} ms after the key; 90% opaque at ${warm.seen.toFixed(1)} ms`);
  expect(warm.seen).toBeGreaterThanOrEqual(0);
  expect(warm.seen).toBeLessThan(120);
});

test('is a labelled combobox over a grouped listbox, moved with the arrow keys, Home, End and Tab', async ({ page }) => {
  // axe is slow on a busy page; Legal is a quiet one.
  test.setTimeout(90_000);
  await start(page, '#legal');
  await openBar(page);
  const input = field(page);
  const listId = await input.getAttribute('aria-controls');
  expect(listId).toBeTruthy();
  await expect(input).toHaveAttribute('aria-expanded', 'true');
  await expect(input).toHaveAttribute('aria-autocomplete', 'list');
  const list = page.locator(`[id="${listId}"]`);
  await expect(list).toHaveAttribute('role', 'listbox');
  expect(await bar(page).evaluate(d => d.matches(':modal'))).toBe(true);

  // Every page, every settings page and both bots are there before anything is typed; connections arrive a moment later.
  const pages = page.getByRole('group', { name: 'Pages' });
  for (const name of ['Home', 'Ask', 'Brain', 'Bots', 'Profile', 'Legal', 'Personalize', 'Connections', 'AI', 'Skills', 'Scheduled', 'Scans', 'Actions', 'Phone', 'Notch']) {
    await expect(pages.getByRole('option', { name: new RegExp(`^${name}`) })).toBeVisible();
  }
  await expect(page.getByRole('group', { name: 'Bots' }).getByRole('option', { name: /^Jade/ })).toBeVisible();
  // Only connected apps show before you type, each with its state in words.
  const connections = page.getByRole('group', { name: 'Connections' });
  await expect(connections.getByRole('option')).toHaveText(['GmailConnected', 'Google CalendarConnected']);

  const activeIs = async (name: string) => {
    await expect(chosen(page)).toHaveCount(1);
    await expect(chosen(page)).toHaveText(new RegExp(`^${name}`));
    expect(await input.getAttribute('aria-activedescendant')).toBe(await chosen(page).getAttribute('id'));
  };
  await activeIs('Home');
  await page.keyboard.press('ArrowDown');
  await activeIs('Ask');
  await page.keyboard.press('Tab');
  await activeIs('Brain');
  await expect(input).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await activeIs('Ask');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  // Wraps to the last row, which scrolls into view.
  const last = (await bar(page).getByRole('option').allInnerTexts()).at(-1)!.split('\n')[0];
  await activeIs(last);
  await expect(chosen(page)).toBeInViewport();
  await page.keyboard.press('Home');
  await activeIs('Home');
  await page.keyboard.press('End');
  await activeIs(last);
  await expect(input).toBeFocused();

  // Hovering picks a row; it never takes focus from the field.
  await option(page, /^Legal/).hover();
  await activeIs('Legal');
  await expect(input).toBeFocused();

  // Screen readers hear the count; the group names are sentence case; nothing is under 13 px.
  await expect(bar(page).getByRole('status')).toHaveText(/^\d+ results$/);
  const labels = await bar(page).locator('.command-group-label').evaluateAll(els => els.map(e => ({ text: e.textContent ?? '', transform: getComputedStyle(e).textTransform })));
  for (const l of labels) { expect(l.transform).toBe('none'); expect(l.text).not.toBe(l.text.toUpperCase()); }
  const smallest = await bar(page).evaluate(d => Math.min(...[...d.querySelectorAll<HTMLElement>('*')].filter(e => e.offsetParent && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent?.trim())).map(e => parseFloat(getComputedStyle(e).fontSize))));
  expect(smallest).toBeGreaterThanOrEqual(13);
  expect((await new AxeBuilder({ page }).include('dialog.command').analyze()).violations.flatMap(v => v.nodes.map(n => ({ rule: v.id, target: n.target })))).toEqual([]);
});

test('arrow keys and Enter jump to a page, and typing finds pages by their other names', async ({ page }) => {
  await start(page);
  await openBar(page);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(chosen(page)).toHaveText(/^Brain/);
  await page.keyboard.press('Enter');
  await expect(bar(page)).toBeHidden();
  await expect(page).toHaveURL(/#brain$/);
  await expect(page.getByRole('heading', { name: 'Brain', level: 1 })).toBeVisible();

  await openBar(page);
  await page.keyboard.type('appearance');
  await expect(chosen(page)).toHaveText(/^Personalize/);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#look$/);
});

test('a connection opens its sheet, found by its name or by what it is', async ({ page }) => {
  await start(page);
  await openBar(page);
  await page.keyboard.type('mail');
  // Both mail apps, connected or not, said in words.
  await expect(option(page, 'Gmail Connected')).toBeVisible();
  await expect(option(page, 'Outlook Mail Not connected')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('gmail');
  await expect(chosen(page)).toHaveText('GmailConnected');
  // A single word that names something puts "Ask Taurus" last, not first.
  await expect(bar(page).getByRole('option').last()).toHaveText('Ask Taurus: gmail');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#connections\/gmail$/);
  await expect(page.locator('dialog.app-sheet[open]')).toBeVisible();
});

test('a bot opens its conversation', async ({ page }) => {
  await start(page);
  await openBar(page);
  await page.keyboard.type('jade');
  await expect(chosen(page)).toHaveText(/^Jade/);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#bots\/mine-jade01$/);
});

test('Brain notes are searched as you type, the newest answer wins, the field never moves, and Enter opens the note', async ({ page }) => {
  const { searched } = await start(page, '#legal');
  await openBar(page);
  const top = async () => ({ field: (await field(page).boundingBox())!.y, bar: (await bar(page).boundingBox())!.y });
  const empty = await top();

  await page.keyboard.type('boa');
  // "boa" is asked for and answers late; "board seat" answers first.
  await expect.poll(() => searched).toContain('boa');
  await page.keyboard.type('rd seat');
  await expect(option(page, /^Board seat notes/)).toBeVisible();
  await page.waitForTimeout(900);
  await expect(option(page, /^Boat trip/)).toHaveCount(0);
  expect(searched.filter(q => q !== 'boa').length).toBeLessThanOrEqual(2);
  expect(await top()).toEqual(empty);

  // Two words that match nothing here: asking comes first, the note right under it.
  await expect(chosen(page)).toHaveText('Ask Taurus: board seat');
  await page.keyboard.press('ArrowDown');
  await expect(chosen(page)).toHaveText(/^Board seat notes/);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#brain\/Board%20seat%20notes$/);
  await expect(page.locator('#brain-note-h')).toHaveText('Board seat notes');
});

test('a command goes through the chat bar’s ask path, so instant commands work, and asks are never kept', async ({ page }) => {
  const { asked } = await start(page);
  await openBar(page);
  await page.keyboard.type('set a 10 minute timer');
  await expect(bar(page).getByRole('option').first()).toHaveText('Ask Taurus: set a 10 minute timer');
  await expect(chosen(page)).toHaveText('Ask Taurus: set a 10 minute timer');
  await expect(bar(page).locator('.command-foot')).toContainText('↵ to ask');
  await page.keyboard.press('Enter');
  await expect(bar(page)).toBeHidden();
  await expect.poll(() => asked).toEqual([{ text: 'set a 10 minute timer', via: 'ask' }]);
  await expect(page.getByText('Timer set for 10 minutes.').first()).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('taurus-command-recent') ?? '')).not.toContain('timer');
});

test('what you opened shows as Recent next time, newest first', async ({ page }) => {
  await start(page);
  await openBar(page);
  await page.keyboard.type('gmail');
  await expect(chosen(page)).toHaveText('GmailConnected');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#connections\/gmail$/);
  await page.evaluate(() => { location.hash = '#hud'; });
  await expect(page.locator('dialog.app-sheet[open]')).toHaveCount(0);

  await openBar(page);
  await page.keyboard.type('legal');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#legal$/);

  await openBar(page);
  const recent = page.getByRole('group', { name: 'Recent' });
  await expect(recent.getByRole('option')).toHaveText(['LegalPage', 'GmailConnection']);
  await expect(chosen(page)).toHaveText('LegalPage');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#connections\/gmail$/);
});

test('in the desktop app it lists the summon shortcut choices and changes it', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { summonSet: string[]; taurusDesktop: unknown };
    w.summonSet = [];
    let state = { accelerator: 'Alt+Space', label: 'Option Space', on: true, registered: true, choices: [{ accelerator: 'Alt+Space', label: 'Option Space' }, { accelerator: 'Control+Space', label: 'Control Space' }] };
    w.taurusDesktop = { platform: 'darwin', summon: {
      get: async () => state,
      set: async (accelerator: string) => { w.summonSet.push(accelerator); state = { ...state, accelerator, on: accelerator !== '' }; return state; },
    } };
  });
  await start(page);
  await openBar(page);
  await page.keyboard.type('summon');
  const group = page.getByRole('group', { name: 'Summon shortcut' });
  await expect(group.getByRole('option')).toHaveText(['Use Option SpaceIn use', 'Use Control Space', 'Turn off the summon shortcut']);
  await group.getByRole('option', { name: 'Use Control Space' }).click();
  await expect(bar(page)).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as { summonSet: string[] }).summonSet)).toEqual(['Control+Space']);
});

test('in a plain browser there is no summon shortcut to change', async ({ page }) => {
  await start(page);
  await openBar(page);
  await page.keyboard.type('summon');
  await expect(page.getByRole('group', { name: 'Summon shortcut' })).toHaveCount(0);
  await expect(chosen(page)).toHaveText('Ask Taurus: summon');
});

test.describe('screens', () => {
  test.use({ reducedMotion: 'reduce' });
  test.beforeAll(() => mkdirSync(shots, { recursive: true }));
  for (const theme of ['dark', 'light'] as const) {
    for (const [width, height] of [[1440, 1000], [390, 844]] as const) {
      test(`${width} ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.addInitScript(t => localStorage.setItem('taurus-appearance', t), theme);
        await start(page);
        await openBar(page);
        // Under Reduce Motion it simply appears.
        expect(await bar(page).evaluate(d => getComputedStyle(d).animationName)).toBe('none');
        await page.keyboard.type('ma');
        await expect(page.getByRole('group', { name: 'Brain notes' })).toBeVisible();
        await expect(page.getByRole('group', { name: 'Connections' })).toBeVisible();
        const box = (await bar(page).boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(8);
        expect(box.x + box.width).toBeLessThanOrEqual(width - 8);
        // Long names end in an ellipsis inside their row instead of pushing it wider.
        expect(await bar(page).evaluate(d => [...d.querySelectorAll('[role="option"]')].every(o => o.scrollWidth <= o.clientWidth + 1))).toBe(true);
        if (width < 700) {
          const heights = await bar(page).getByRole('option').evaluateAll(os => os.map(o => o.getBoundingClientRect().height));
          for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);
        }
        await page.screenshot({ path: `${shots}/command-${width}-${theme}.png` });
        await page.keyboard.press('ControlOrMeta+A');
        await page.keyboard.press('Backspace');
        await page.screenshot({ path: `${shots}/command-${width}-${theme}-empty.png` });
      });
    }
  }
});
