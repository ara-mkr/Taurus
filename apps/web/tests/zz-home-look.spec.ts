import { test, type Page } from '@playwright/test';
import { mock, prefs, hud } from './fixtures';

// Scratch review shots for the Home worker (Interface team, December 18, 2026). Deleted before hand-off.
const out = process.env.HOME_SHOTS;
const live = process.env.HOME_LIVE === '1';
const only = process.env.HOME_ONLY?.split(',');
test.skip(!out, 'Set HOME_SHOTS');
test.use({ reducedMotion: 'reduce' });
const want = (k: string) => !only || only.includes(k);
const now = (m = 0) => new Date(Date.now() + m * 60_000).toISOString();
const stream = (body: string) => ({ status: 200, headers: { 'Content-Type': 'text/event-stream' }, body: `retry: 600000\n${body}` });
const opensToHome = { ...prefs, hud: { ...hud, start: 'hud' } };

async function open(page: Page, { theme = 'dark', palette = 'slate', panel = 'schedule', log = false, bots = 0, browser = false }: { theme?: string; palette?: string; panel?: string; log?: boolean; bots?: number; browser?: boolean } = {}) {
  await page.addInitScript(([t, p, w]) => { localStorage.setItem('taurus-appearance', t); localStorage.setItem('taurus-palette', p); localStorage.setItem('taurus-deck-panel', JSON.stringify(w)); }, [theme, palette, panel]);
  if (!live) {
    await mock(page);
    await page.route('**/api/prefs', r => r.fulfill({ json: r.request().method() === 'POST' ? r.request().postDataJSON() : opensToHome }));
    if (log) await page.route('**/api/activity/stream', r => r.fulfill(stream(`event: hello\ndata: ${JSON.stringify([
      { id: 1, at: now(-6), kind: 'read', state: 'done', text: 'Read 4 new messages in Gmail', by: 'taurus' },
      { id: 2, at: now(-5), kind: 'ai', state: 'done', text: 'Dana needs a call on the board seat before 10:00', by: 'taurus' },
      { id: 3, at: now(-4), kind: 'browser', state: 'done', text: 'Opened www.example.com/flights', by: 'taurus' },
      { id: 4, at: now(-3), kind: 'tool', state: 'failed', text: 'Slack said: not_in_channel', by: 'taurus' },
      { id: 5, at: now(-2), kind: 'action', state: 'done', text: 'Drafted a reply to dana@example.com for your OK', by: 'taurus' },
      { id: 6, at: now(0), kind: 'read', state: 'running', text: 'Reading the calendar for tomorrow', by: 'taurus' },
    ])}\n\n`)));
    if (browser) await page.route('**/api/browser/stream', r => r.fulfill(stream(`data: ${JSON.stringify({ open: true, url: 'https://www.example.com/flights', title: 'Example Flights', by: 'taurus', loading: false, width: 1280, height: 800 })}\n\n`)));
    if (bots) {
      const crew = Array.from({ length: bots }, (_, i) => ({ id: `h${i + 1}`, n: i + 1, name: `Helper ${i + 1}`, colour: ['#7FC1EE', '#FF9CC5', '#FF8A3D', '#5B6B80'][i % 4],
        label: `example${i + 1}.com`, doing: `Reading example${i + 1}.com`, state: i === 1 ? 'done' : 'working', host: `example${i + 1}.com`, moves: 0, at: now() }));
      await page.route('**/api/swarm/stream', r => r.fulfill(stream(`event: swarm\ndata: ${JSON.stringify({ id: 's1', job: 'Compare desk lamps', kind: 'research', state: 'running', helpers: crew, startedAt: now(), width: 800, height: 1000, parallel: bots })}\n\n`)));
    }
    await page.route(/\/api\/(?!approvals|actions|dashboard|prefs|history|markets|news|connectors|phone|ring|activity|browser|swarm)/, r => r.fulfill({ json: {} }));
  }
  await page.goto('/#hud');
  await page.waitForTimeout(800);
}
const tag = live ? 'live-' : '';

for (const [w, h] of [[1440, 900], [1280, 800], [390, 844]] as const) {
  for (const theme of ['dark', 'light']) {
    test(`home ${theme} ${w}`, async ({ page }) => {
      test.skip(!want('home'));
      await page.setViewportSize({ width: w, height: h });
      await open(page, { theme });
      await page.screenshot({ path: `${out}/${tag}home-${theme}-${w}.png`, fullPage: w < 500 });
    });
    test(`home log ${theme} ${w}`, async ({ page }) => {
      test.skip(!want('log') || live);
      await page.setViewportSize({ width: w, height: h });
      await open(page, { theme, log: true, browser: true });
      await page.screenshot({ path: `${out}/log-${theme}-${w}.png`, fullPage: w < 500 });
    });
  }
}

for (const panel of ['schedule', 'needs', 'inbox', 'todo', 'focus', 'health', 'people', 'updates', 'news', 'stocks', 'clock', 'note']) {
  test(`panel ${panel}`, async ({ page }) => {
    test.skip(!want('panels'));
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, { theme: 'dark', panel });
    await page.locator('.deck-right').screenshot({ path: `${out}/${tag}panel-${panel}-dark.png` });
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    await page.waitForTimeout(200);
    await page.locator('.deck-right').screenshot({ path: `${out}/${tag}panel-${panel}-light.png` });
  });
}

for (const n of [5, 15]) {
  test(`bots ${n}`, async ({ page }) => {
    test.skip(!want('bots') || live);
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, { theme: n === 5 ? 'light' : 'dark', bots: n });
    if (n === 5) await page.getByRole('button', { name: /^Helper 3, Working/ }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/bots-${n}.png` });
  });
}

for (const palette of ['black', 'crimson']) {
  for (const theme of ['dark', 'light']) {
    test(`palette ${palette} ${theme}`, async ({ page }) => {
      test.skip(!want('palettes'));
      await page.setViewportSize({ width: 1440, height: 900 });
      await open(page, { theme, palette, log: true });
      await page.screenshot({ path: `${out}/${tag}palette-${palette}-${theme}.png` });
    });
  }
}

test('focus ring', async ({ page }) => {
  test.skip(!want('focus'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { theme: 'light' });
  await page.getByRole('button', { name: 'Team map' }).focus();
  await page.keyboard.press('Tab');
  await page.screenshot({ path: `${out}/${tag}focus-theme.png` });
  await page.getByRole('button', { name: 'Talk to Taurus' }).focus();
  await page.screenshot({ path: `${out}/${tag}focus-orb.png` });
  await page.getByRole('button', { name: /^What this window shows/ }).focus();
  await page.screenshot({ path: `${out}/${tag}focus-pick.png` });
  await page.getByRole('button', { name: /^What this window shows/ }).press('Enter');
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${out}/${tag}pick-open.png` });
});
