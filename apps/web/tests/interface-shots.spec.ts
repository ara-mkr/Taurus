import { test, type Page } from '@playwright/test';
import { food, mock, reply } from './fixtures';

// Screenshots of every page for a visual review (Interface team, December 18, 2026). Skipped unless TAURUS_SHOTS names
// a folder. TAURUS_SHOTS_LIVE=1 reads a running scratch server (a blank home) instead of the fictional fixtures.
const out = process.env.TAURUS_SHOTS;
const live = process.env.TAURUS_SHOTS_LIVE === '1';
const only = process.env.TAURUS_SHOTS_ONLY?.split(',');
test.skip(!out, 'Set TAURUS_SHOTS to a folder to take the review screenshots.');
test.use({ reducedMotion: 'reduce' });

const pages = ['hud', 'bots', 'brain', 'legal', 'profile', 'look', 'connections', 'ai', 'skills', 'schedule', 'scans', 'actions', 'phone', 'notch', 'ask', 'ring']
  .filter(p => !only || only.includes(p));
const sizes = [[1440, 900], [390, 844]] as const;

async function open(page: Page, hash: string, theme: 'light' | 'dark', palette = 'slate', waiting: unknown[] = []) {
  await page.addInitScript(([t, p]) => { localStorage.setItem('taurus-appearance', t); localStorage.setItem('taurus-palette', p); }, [theme, palette]);
  if (!live) {
    await mock(page, hash === 'ring', waiting);
    // Pages the shared fixtures don't cover get an empty answer, so nothing reads a real server.
    await page.route(/\/api\/(?!approvals|actions|dashboard|prefs|history|markets|news|connectors|phone|ring|activity|browser)/, r => r.fulfill({ json: {} }));
  }
  await page.goto(`/#${hash}`);
  await page.waitForTimeout(700);
}

for (const [width, height] of sizes) {
  for (const theme of ['dark', 'light'] as const) {
    for (const hash of pages) {
      test(`${hash} ${theme} ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await open(page, hash, theme);
        await page.screenshot({ path: `${out}/${live ? 'live-' : ''}${hash}-${theme}-${width}.png`, fullPage: hash !== 'hud' && hash !== 'ring' });
      });
    }
  }
}

// A fresh page for each shot: a second goto to the same hash would not reload, so the saved theme would not change.
for (const palette of ['slate', 'black', 'white', 'pinkblue', 'crimson']) {
  for (const theme of ['dark', 'light'] as const) {
    test(`home in ${palette} ${theme}`, async ({ page }) => {
      test.skip(Boolean(only) && !only?.includes('palettes'));
      await page.setViewportSize({ width: 1440, height: 900 });
      await open(page, 'hud', theme, palette);
      await page.screenshot({ path: `${out}/${live ? 'live-' : ''}palette-${palette}-${theme}.png` });
    });
  }
}

for (const [width, height] of sizes) {
  for (const theme of ['dark', 'light'] as const) {
    test(`approval cards ${theme} ${width}`, async ({ page }) => {
      test.skip(live || (Boolean(only) && !only?.includes('approval')));
      await page.setViewportSize({ width, height });
      await open(page, 'hud', theme, 'slate', [reply, food]);
      await page.screenshot({ path: `${out}/approval-${theme}-${width}.png` });
    });
  }
}

test('onboarding', async ({ browser }) => {
  test.skip(Boolean(only) && !only?.includes('onboarding'));
  for (const [width, height] of sizes) {
    for (const theme of ['dark', 'light'] as const) {
      const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width, height }, reducedMotion: 'reduce', colorScheme: theme });
      const page = await context.newPage();
      await page.addInitScript(t => localStorage.setItem('taurus-appearance', t), theme);
      if (!live) await mock(page);
      await page.goto('/');
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${out}/${live ? 'live-' : ''}onboarding-${theme}-${width}.png` });
      await context.close();
    }
  }
});
