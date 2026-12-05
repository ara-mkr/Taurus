// Calling and texting people by name (owner, November 24, 2026: "figure out a way for it to acc call cus it never does
// for some reason even when i ask"). Contacts come from a fake osascript and Twilio is never reached: every request
// fails the test. A call only ever becomes an approval card here.
// Run: pnpm --dir apps/server test
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';

process.env.TAURUS_HOME = mkdtempSync(join(tmpdir(), 'taurus-people-'));
process.env.TAURUS_BROKER_URL = '';
for (const key of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY']) delete process.env[key];
globalThis.fetch = (async (input: string | URL | Request) => { throw new Error(`Unexpected request: ${String(input)}`); }) as typeof fetch;
const { store } = await import('../src/store.ts');
const { instant } = await import('../src/instant.ts');
const { useRunner } = await import('../src/mac.ts');
await import('../src/actions/index.ts'); // registers the call and text actions, as the server does
const { pending, decline } = await import('../src/actions/approvals.ts');

const book: Record<string, { name: string; nickname?: string; phones: { label: string; number: string }[] }[]> = {
  mom: [{ name: 'Priya Raman', nickname: 'Mom', phones: [{ label: 'home', number: '(555) 201-0000' }, { label: 'mobile', number: '(555) 201-1111' }] }],
  sam: [{ name: 'Sam Lee', phones: [{ label: 'iPhone', number: '+1 555 303 2222' }] }],
};
let looked: string[] = [];
beforeEach(() => {
  looked = [];
  for (const p of pending()) decline(p.id, 'board');
  store.setSecrets({ TWILIO_ACCOUNT_SID: `AC${'0123456789abcdef'.repeat(2)}`, TWILIO_AUTH_TOKEN: 'token-test', TWILIO_FROM: '+15551230000', MY_PHONE: '(555) 765-4321', TWILIO_ACTIONS_ON: '1' });
  useRunner(async (program, args) => {
    if (program !== 'osascript' || !String(args[4] ?? '').length) throw new Error(`Unexpected ${program}`);
    looked.push(args[4]);
    return JSON.stringify({ status: 3, people: book[args[4].toLowerCase()] ?? [] });
  });
});

test('"call mom" finds her mobile in Contacts and waits for an OK; nothing dials', async () => {
  const said = await instant('Hey Taurus, call mom', 'ask');
  assert.deepEqual(looked, ['mom']);
  const [card] = pending();
  assert.equal(card.kind, 'call.connect');
  assert.equal(card.to, '+15552011111');
  assert.match(said!.text, /Call Priya Raman\?/);
});

test('a number said out loud skips Contacts', async () => {
  await instant('call 415 555 0100', 'talk');
  assert.deepEqual(looked, []);
  assert.equal(pending()[0].to, '+14155550100');
});

test('"text Sam saying …" drafts the text for approval', async () => {
  await instant('text sam saying running 5 late', 'ask');
  const [card] = pending();
  assert.equal(card.kind, 'text.send');
  assert.equal(card.to, '+15553032222');
  assert.equal(card.text, 'running 5 late');
});

test('not calls: an Uber, calling it a day, calling the helpers back, and "give me" all pass through', async () => {
  for (const words of ['call an uber', 'call it a day', 'call the helpers back', 'give me three ideas']) {
    const said = await instant(words, 'ask');
    assert.ok(!said || !/Call /.test(said.text), words);
  }
  assert.deepEqual(looked, []);
  assert.equal(pending().length, 0);
});

test('someone not in Contacts goes on to the AI instead of a dead end', async () => {
  assert.equal(await instant('call zed', 'ask'), null);
  assert.deepEqual(looked, ['zed']);
  assert.equal(pending().length, 0);
});
