// Tools the AI calls itself (December 19, 2026): a paid OpenAI-style provider gets a tool list and calls tools directly,
// results go back as "tool" messages, a provider that refuses tools falls back to <tool> lines, and Claude's turns are
// built with tool_use and tool_result blocks. Mocked providers only.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';

process.env.TAURUS_HOME = mkdtempSync(join(tmpdir(), 'taurus-native-'));
process.env.TAURUS_BROKER_URL = '';
for (const key of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY']) delete process.env[key];
const { store } = await import('../src/store.ts');
const { converse, toolSpecs } = await import('../src/agent.ts');
const { forgetNativeRefusals } = await import('../src/ai.ts');
const { claudeMessages } = await import('../src/claude.ts');

/* eslint-disable @typescript-eslint/no-explicit-any -- fake payloads */
let script: ((body: any) => Response)[] = [];
let bodies: any[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = String(input);
  if (url === 'https://api.deepseek.com/chat/completions') {
    const body = JSON.parse(String(init.body));
    if (String(body.messages[0]?.content).startsWith('You write the single line')) return json({ choices: [{ message: { content: 'Brief.' } }] });
    bodies.push(body);
    const next = script.shift();
    if (!next) throw new Error('the fake AI ran out of replies');
    return next(body);
  }
  throw new Error(`Unexpected request: ${init.method ?? 'GET'} ${url}`);
}) as typeof fetch;
store.setSecrets({ DEEPSEEK_API_KEY: 'ds-test' });
beforeEach(() => { script = []; bodies = []; forgetNativeRefusals(); });

test('every tool line becomes a tool the AI can call, with its argument names', () => {
  const specs = toolSpecs();
  const by = (n: string) => specs.find(s => s.name === n);
  for (const name of ['body_now', 'refresh', 'search_mail', 'browse', 'app_do', 'remind', 'propose', 'brain_search']) assert.ok(by(name), name);
  assert.deepEqual(Object.keys((by('search_mail')!.parameters as any).properties), ['query']);
  assert.ok(Object.keys((by('remind')!.parameters as any).properties).includes('when'));
  assert.match(by('propose')!.description, /Actions:/);
  assert.equal(new Set(specs.map(s => s.name)).size, specs.length);
});

test('a paid provider calls tools directly, and the results go back as tool messages', async () => {
  script = [
    () => json({ choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'refresh', arguments: '{"section":"needs"}' } }] } }] }),
    body => {
      const tool = body.messages.find((m: any) => m.role === 'tool');
      assert.equal(tool.tool_call_id, 'call_1');
      assert.equal(JSON.parse(tool.content).ok, true);
      const call = body.messages.find((m: any) => m.role === 'assistant' && m.tool_calls);
      assert.equal(call.tool_calls[0].function.name, 'refresh');
      return json({ choices: [{ message: { role: 'assistant', content: 'Nothing is waiting on you.' } }] });
    },
  ];
  const r = await converse([{ role: 'user', text: 'anyone waiting on me?' }], 'ask');
  assert.equal(r.text, 'Nothing is waiting on you.');
  assert.ok(bodies[0].tools.some((t: any) => t.function.name === 'refresh'));
  assert.doesNotMatch(bodies[0].messages[0].content, /reply with only tool lines/);
});

test('arguments that are not JSON are refused, not run', async () => {
  script = [
    () => json({ choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: 'c', type: 'function', function: { name: 'refresh', arguments: '{"section":' } }] } }] }),
    body => { assert.match(body.messages.find((m: any) => m.role === 'tool').content, /weren’t a JSON object/); return json({ choices: [{ message: { content: 'Sorry.' } }] }); },
  ];
  assert.equal((await converse([{ role: 'user', text: 'refresh my board' }], 'ask')).text, 'Sorry.');
});

test('a provider that refuses a tool list falls back to tool lines in the same job', async () => {
  script = [
    () => json({ error: { message: 'This model does not support tools' } }, 400),
    body => { assert.equal(body.tools, undefined); assert.match(body.messages[0].content, /reply with only tool lines/); return json({ choices: [{ message: { content: 'Your afternoon is clear.' } }] }); },
  ];
  assert.equal((await converse([{ role: 'user', text: 'what is on my schedule' }], 'ask')).text, 'Your afternoon is clear.');
});

test('three rounds that all fail get a stuck warning, and the job ends soon after', async () => {
  let n = 0;
  const bad = () => json({ choices: [{ message: { content: '', tool_calls: [{ id: `c${n++}`, type: 'function', function: { name: 'refresh', arguments: `{"section":"nonsense${n}"}` } }] } }] });
  script = [bad, bad, bad, body => { assert.match(body.messages.at(-1).content, /last rounds all failed/); return bad(); }, body => { assert.match(body.messages.at(-1).content, /Answer the owner now/); return json({ choices: [{ message: { content: 'I can’t read that.' } }] }); }];
  const r = await converse([{ role: 'user', text: 'refresh my board' }], 'ask');
  assert.equal(r.text, 'I can’t read that.');
  assert.equal(bodies.length, 5);
});

test('Claude turns carry tool_use and tool_result blocks, and its own replies go back unchanged', () => {
  const raw = [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: 'toolu_1', name: 'refresh', input: {} }];
  const m = claudeMessages([
    { role: 'user', text: 'hi' },
    { role: 'assistant', text: '<tool>…</tool>', calls: [{ id: 'toolu_1', name: 'refresh', args: {} }], raw: { from: 'anthropic', content: raw } },
    { role: 'user', text: 'Tool results…', results: [{ id: 'toolu_1', content: '{"ok":true}' }], note: 'Answer now.', image: 'data:image/png;base64,AAAA', imageFor: 'toolu_1' },
    { role: 'assistant', text: 'x', calls: [{ id: 'call.from-other', name: 'body_now', args: {} }], say: 'Checking.' },
  ]) as any[];
  assert.equal(m[1].content, raw);
  assert.equal(m[2].content[0].type, 'tool_result');
  assert.equal(m[2].content[0].content[0].type, 'image');
  assert.equal(m[2].content[1].text, 'Answer now.');
  assert.deepEqual(m[3].content.map((b: any) => b.type), ['text', 'tool_use']);
  assert.equal(m[3].content[1].id, 'call_from-other');
});
