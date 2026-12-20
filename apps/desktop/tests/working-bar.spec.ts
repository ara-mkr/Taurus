import { expect, test } from '@playwright/test';
import { workingBar, workingFrame } from '../src/working-bar';

// The installed Chrome, since these tests otherwise only drive Electron.
test.use({ channel: 'chrome' });

// "Taurus is working here" on a Mac app's window (December 20, 2026): the bar says who and where, carries the one
// Stop, and nothing a helper or an app name holds can turn into markup or a colour that isn't a colour.
test('the bar on a driven app window: who, where, Stop, and nothing injected', async ({ page }) => {
  await page.setContent(`<body style="margin:0;background:#3a3a3a;font:600 14px -apple-system,system-ui,sans-serif">${workingBar('Jade', '#7BE08A', 'Canva', 560)}</body>`);
  await expect(page.getByText('Taurus is working here')).toBeVisible();
  await expect(page.getByText('Jade')).toBeVisible();
  await expect(page.getByText('in Canva · Esc')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Stop' })).toHaveAttribute('href', 'taurus-stop:now');
  const evil = workingBar('<img src=x onerror=alert(1)>', 'red;background:url(//x)', 'Notes"><script>', 560);
  expect(evil).not.toContain('<img');
  expect(evil).not.toContain('<script');
  expect(evil).not.toContain('url(');
  expect(evil).toContain('#ECEBE6');
  expect(workingFrame('nope')).toContain('#ECEBE6');
  expect(workingFrame('#5BC0FF')).toContain('#5BC0FF');
});
