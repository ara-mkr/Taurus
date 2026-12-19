// The morning brief (December 19, 2026): written once a day from the day's data, its to-dos join the list, it goes to
// the phone as an ntfy push, the first open that morning is marked, and a meeting gets a heads-up 10 minutes before.
// Fake AI and fake push only.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.TAURUS_HOME = mkdtempSync(join(tmpdir(), 'taurus-morning-'));
process.env.TAURUS_BROKER_URL = '';
process.env.TAURUS_NO_SCHEDULER = '1';
for (const key of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY']) delete process.env[key];
const { store } = await import('../src/store.ts');
const { writeBrief, briefOnOpen, parseBrief, saveMorningSettings, morningSettings } = await import('../src/morning.ts');
const { todos, addTodo, doneByWords, open } = await import('../src/todos.ts');

let briefAsks = 0;
const pushes: { title: string; body: string }[] = [];
const brief = { greeting: 'Morning, Akhil.', summary: 'A light day: one call at 2. Reply to Dana first.', sections: [{ title: 'Waiting on you', items: ['Dana asked for the deck'] }, { title: 'Empty', items: [] }], todos: [{ text: 'Send Dana the deck', why: 'She asked yesterday', due: 'today' }] };
globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = String(input);
  if (url === 'https://api.deepseek.com/chat/completions') {
    const body = JSON.parse(String(init.body));
    if (String(body.messages[0]?.content).startsWith('You write the single line')) return new Response(JSON.stringify({ choices: [{ message: { content: 'Brief.' } }] }), { headers: { 'Content-Type': 'application/json' } });
    briefAsks++;
    assert.match(body.messages[0].content, /never invent/);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(brief) } }] }), { headers: { 'Content-Type': 'application/json' } });
  }
  if (url.startsWith('https://ntfy.sh/')) { pushes.push({ title: String((init.headers as Record<string, string>).Title), body: String(init.body) }); return new Response('ok'); }
  throw new Error(`Unexpected ${url}`);
}) as typeof fetch;
store.setSecrets({ DEEPSEEK_API_KEY: 'ds-test', NTFY_TOPIC: 'taurus-test-topic' });

test('the brief is written once a day, its to-dos join the list, and it goes to the phone', async () => {
  const b = await writeBrief();
  assert.ok(b);
  assert.equal(b.summary, brief.summary);
  assert.deepEqual(b.sections.map(s => s.title), ['Waiting on you']);
  assert.equal(b.pushed, true);
  assert.equal(pushes[0].title, 'Morning, Akhil.');
  assert.match(pushes[0].body, /• Send Dana the deck/);
  assert.equal(todos()[0].text, 'Send Dana the deck');
  assert.equal(todos()[0].by, 'brief');
  await writeBrief();
  assert.equal(briefAsks, 1);
});

test('the first open after the brief time is marked once', async () => {
  saveMorningSettings({ time: '00:00' });
  assert.equal((await briefOnOpen()).first, true);
  assert.equal((await briefOnOpen()).first, false);
  saveMorningSettings({ time: '7:30' });
  assert.equal(morningSettings().time, '07:30');
  saveMorningSettings({ time: '25:99' });
  assert.equal(morningSettings().time, '07:30');
});

test('to-dos: the same thing isn\'t added twice, and "I sent the deck" ticks it off', () => {
  addTodo({ text: 'send dana the deck', by: 'you' });
  assert.equal(open().length, 1);
  assert.equal(doneByWords('I sent dana the deck')?.text, 'Send Dana the deck');
  assert.equal(open().length, 0);
});

test('a brief the AI garbled is not saved', () => {
  assert.equal(parseBrief('sorry, no', '2026-12-19', []), null);
  const p = parseBrief(JSON.stringify({ summary: 'x', todos: [{ text: '' }, { text: 'Call mom' }] }), '2026-12-19', ['mail: expired']);
  assert.equal(p?.greeting, 'Good morning.');
  assert.deepEqual(p?.todos.map(t => t.text), ['Call mom']);
  assert.deepEqual(p?.cantRead, ['mail: expired']);
});
