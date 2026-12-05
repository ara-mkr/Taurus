import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout } from 'node:timers/promises';

const folder = mkdtempSync(join(tmpdir(), 'taurus-plan-status-'));
process.env.TAURUS_HOME = process.env.TAURUS_CLI_DIR = folder;
const binary = join(folder, 'codex');
after(() => rmSync(folder, { recursive: true, force: true }));

test('Codex plan status distinguishes account, API key, sign-out, and an inconclusive check', async () => {
  const setStatus = (message: string, code: number) => {
    writeFileSync(binary, `#!/bin/sh\n[ "$*" = "login status" ] || exit 91\nprintf '%s\\n' '${message}' >&2\nexit ${code}\n`);
    chmodSync(binary, 0o700);
  };
  const { planStatus, knownSignedOut } = await import('../src/subscriptions.ts');
  setStatus('Logged in using ChatGPT', 0);
  assert.equal((await planStatus('chatgpt-plan', true)).how, 'your ChatGPT account');
  setStatus('API key configured - example fixture', 0);
  assert.equal((await planStatus('chatgpt-plan', true)).how, 'an API key');
  assert.equal(knownSignedOut('chatgpt-plan'), true, 'an API-key login does not activate the subscription route');
  setStatus('Status check temporarily unavailable', 2);
  const uncertain = await planStatus('chatgpt-plan', true);
  assert.equal(uncertain.signedIn, true);
  assert.match(uncertain.error ?? '', /confirm the Codex sign-in/);
  setStatus('Not logged in', 1);
  assert.equal((await planStatus('chatgpt-plan', true)).signedIn, false);
});

test('Codex sign-in opens a fixed CLI, validates complete device codes, and clears them on cancel or confirmation', async () => {
  const { planLogin, startPlanLogin } = await import('../src/subscriptions.ts');
  const id = 'chatgpt-plan';
  const fixture = (mode: 'waiting' | 'success' | 'disabled' | 'unsafe' | 'unconfirmed' | 'browser') => {
    const source = `
const args = process.argv.slice(2).join(' ');
const scenario = ${JSON.stringify(mode)};
if (args === 'login status') {
  if (scenario === 'unconfirmed') { console.error('Not logged in'); process.exit(1); }
  console.error('Logged in using ChatGPT'); process.exit(0);
}
if (scenario === 'browser') process.exit(args === 'login' ? 0 : 91);
if (args !== 'login --device-auth') process.exit(91);
if (scenario === 'disabled') { console.error('Device code authentication is not enabled, sensitive-fixture'); process.exit(1); }
console.error(scenario === 'unsafe' ? 'https://example.com/codex/device' : '\\x1b[36mhttps://auth.openai.com/codex/device\\x1b[0m');
process.stderr.write('Code: DEMO-');
setTimeout(() => {
  console.error('USE1');
  if (scenario === 'success' || scenario === 'unconfirmed') setTimeout(() => process.exit(0), 200);
}, 35);
if (scenario === 'waiting' || scenario === 'unsafe') setInterval(() => {}, 1000);
`;
    writeFileSync(binary, `#!/usr/bin/env node\n${source}`);
    chmodSync(binary, 0o700);
  };
  const until = async (attempt: string, condition: (login: ReturnType<typeof planLogin>) => boolean) => {
    for (let i = 0; i < 100; i++) {
      const login = planLogin(id, attempt);
      if (condition(login)) return login;
      await setTimeout(20);
    }
    assert.fail('Sign-in did not reach the expected state.');
  };
  let active: string | undefined;
  try {
    fixture('waiting');
    active = startPlanLogin(id, 'device').attempt;
    assert.equal(startPlanLogin(id, 'device').attempt, active);
    assert.equal(planLogin(id, 'unknown-attempt', true), undefined);
    const waiting = await until(active, login => login?.state === 'waiting' && Boolean(login.device));
    assert.deepEqual(waiting, { attempt: active, state: 'waiting', mode: 'device', device: { authorizationUrl: 'https://auth.openai.com/codex/device', userCode: 'DEMO-USE1' } });
    assert.deepEqual(planLogin(id, active, true), { attempt: active, state: 'cancelled' });

    fixture('disabled');
    active = startPlanLogin(id, 'device').attempt;
    const failed = await until(active, login => login?.state === 'failed');
    assert.deepEqual(failed, { attempt: active, state: 'failed', message: 'Enable device-code login in ChatGPT security settings, or use browser sign-in.' });

    fixture('unsafe');
    active = startPlanLogin(id, 'device').attempt;
    await setTimeout(130);
    assert.deepEqual(planLogin(id, active), { attempt: active, state: 'waiting', mode: 'device' });
    planLogin(id, active, true);

    fixture('unconfirmed');
    active = startPlanLogin(id, 'device').attempt;
    assert.equal((await until(active, login => login?.state === 'failed'))?.state, 'failed');

    fixture('success');
    active = startPlanLogin(id, 'device').attempt;
    assert.deepEqual(await until(active, login => login?.state === 'confirmed'), { attempt: active, state: 'confirmed' });
    fixture('browser');
    active = startPlanLogin(id).attempt;
    assert.deepEqual(await until(active, login => login?.state === 'confirmed'), { attempt: active, state: 'confirmed' });
  } finally {
    if (active) planLogin(id, active, true);
  }
});
