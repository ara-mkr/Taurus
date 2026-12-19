import { defineConfig } from '@playwright/test';
// TAURUS_TEST_PORT lets parallel worktrees test side by side without reusing each other's dev server.
const port = Number(process.env.TAURUS_TEST_PORT ?? 5173);
const origin = `http://127.0.0.1:${port}`;
export default defineConfig({ testDir: './tests', fullyParallel: true, workers: 3, reporter: [['list'], ['json', { outputFile: 'test-results/results.json' }]], use: { channel: process.env.PLAYWRIGHT_CHANNEL, baseURL: origin, viewport: { width: 1440, height: 1000 }, trace: 'retain-on-failure', serviceWorkers: 'block',
    // Every test starts past the first-run welcome (Onboarding.tsx), which otherwise covers the page and takes the clicks.
    storageState: { cookies: [], origins: [{ origin, localStorage: [{ name: 'taurus-onboarded', value: '1' }] }] } }, webServer: { command: `node_modules/.bin/vite --host 127.0.0.1 --port ${port} --strictPort`, url: origin, reuseExistingServer: !process.env.CI } });
