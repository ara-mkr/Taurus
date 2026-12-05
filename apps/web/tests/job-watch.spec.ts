import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { ScansInfo } from '../src/api';
import { mock, shots } from './fixtures';

test.use({ reducedMotion: 'reduce' });

for (const width of [1440, 390]) {
  for (const theme of ['light', 'dark']) {
    test(`job watches can be set up and paused at ${width}px in ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      await page.addInitScript(value => localStorage.setItem('taurus-appearance', value), theme);
      await page.route('**/api/**', route => route.fulfill({ json: {} }));
      await mock(page);

      const state: ScansInfo = { scans: [], sources: ['email', 'calendar'], feed: [], messages: { on: false, state: 'off' } };
      let saved: unknown = null;
      await page.route('**/api/scans', route => {
        if (route.request().method() === 'POST') {
          const input = route.request().postDataJSON();
          if (input.id) {
            state.scans[0].on = input.on;
          } else {
            saved = input;
            state.scans.push({ id: 's-abc123', ai: 'free', sources: [], instruction: '', everyMinutes: 1440, ...input });
          }
        }
        return route.fulfill({ json: state });
      });
      await page.route('**/api/scans/s-abc123/run', route => {
        state.scans[0].lastRunAt = '2026-11-24T15:15:00Z';
        state.scans[0].lastNote = 'Added 1 job match.';
        state.scans[0].lastError = 'Couldn’t read lever:example (HTTP 503).';
        state.feed = [{
          id: 'job-42', scan: 's-abc123', at: state.scans[0].lastRunAt, kind: 'job',
          text: 'Embedded Systems Intern · Boston, MA', source: 'example · Greenhouse',
          url: 'https://example.com/jobs/42',
        }];
        return route.fulfill({ json: state });
      });

      await page.goto('/#scans');
      await expect(page.getByText('Nothing yet. Switch a scan on, or press Run now.')).toBeVisible();
      await page.getByRole('button', { name: 'Add a job watch' }).press('Enter');
      const form = page.getByRole('form', { name: 'New job watch' });
      const name = form.getByRole('textbox', { name: 'Name' });
      await expect(name).toBeFocused();
      await name.fill('Engineering internships');
      await page.keyboard.press('Tab');
      const boardInput = form.getByRole('textbox', { name: 'Job boards' });
      await expect(boardInput).toBeFocused();
      await boardInput.fill('greenhouse:example\nlever:example');
      await form.getByRole('textbox', { name: 'Role phrases' }).fill('Embedded systems\n\nInternship');
      if (width === 1440) await page.screenshot({ path: `${shots}/job-watch-form-${width}-${theme}.png` });
      await form.getByRole('button', { name: 'Save' }).click();
      await expect(form).toHaveCount(0);
      expect(saved).toMatchObject({ name: 'Engineering internships', on: true, jobWatch: { boards: ['greenhouse:example', 'lever:example'], roles: ['Embedded systems', 'Internship'] } });

      const paused = page.getByRole('switch', { name: 'Engineering internships on' });
      await expect(paused).toBeChecked();
      await page.getByRole('button', { name: 'Run now' }).click();
      await expect(page.getByText('Couldn’t read lever:example (HTTP 503).')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Open job: Embedded Systems Intern · Boston, MA' })).toHaveAttribute('href', 'https://example.com/jobs/42');
      await paused.press('Space');
      await expect(paused).not.toBeChecked();
      await expect(page.getByText('Job watch · daily · 2 boards')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      expect((await new AxeBuilder({ page }).include('main').analyze()).violations.map(v => v.id)).toEqual([]);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${shots}/job-watch-results-${width}-${theme}.png`, fullPage: true });
    });
  }
}
