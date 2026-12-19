// Learning on its own (December 19, 2026): facts from the owner's own words are kept (never secrets, never twice, a
// person gets a note), a job that worked becomes a skill waiting for the owner, and the portrait is written only from
// what was learned. A scripted fake AI; nothing real.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';

process.env.TAURUS_HOME = mkdtempSync(join(tmpdir(), 'taurus-learn-'));
process.env.TAURUS_BROKER_URL = '';
for (const key of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY']) delete process.env[key];
const { store } = await import('../src/store.ts');
const { noticeFacts, keepable, parseFacts, worthReading, hubForPerson } = await import('../src/autolearn.ts');
const { learnSkill, worthLearning, resetSkillLearning } = await import('../src/skill-learn.ts');
const { buildPortrait, parsePortrait, portraitDue, portraitText } = await import('../src/portrait.ts');
const { memories, resetMemory } = await import('../src/memory.ts');
const { getNote, hasNote } = await import('../src/brain.ts');
const { skills } = await import('../src/skills.ts');

let replies: string[] = [];
let asked: string[] = [];
globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  if (String(input) !== 'https://api.deepseek.com/chat/completions') throw new Error(`Unexpected ${input}`);
  const body = JSON.parse(String(init.body));
  asked.push(body.messages.at(-1).content);
  return new Response(JSON.stringify({ choices: [{ message: { content: replies.shift() ?? '{}' } }] }), { headers: { 'Content-Type': 'application/json' } });
}) as typeof fetch;
store.setSecrets({ DEEPSEEK_API_KEY: 'ds-test' });
beforeEach(() => { replies = []; asked = []; resetSkillLearning(); });

test('secrets are never kept, and plain requests are not read for facts', () => {
  assert.equal(keepable('My gym locker code is 4417 2231 9'), false);
  assert.equal(keepable('My password is hunter2'), false);
  assert.equal(keepable('My sister Maya lives in Austin'), true);
  assert.equal(worthReading('play some lofi', false), false);
  assert.equal(worthReading('my sister maya just moved to austin', true), true);
  assert.equal(worthReading('what time is it in tokyo', true), false);
  assert.equal(hubForPerson('sister'), 'Family');
  assert.equal(hubForPerson('manager'), 'Career');
  assert.equal(hubForPerson('roommate'), 'Friends');
});

test('facts from the owner\'s own words are kept once, and a person gets a note in the Brain', async () => {
  resetMemory();
  replies = [JSON.stringify({ facts: [{ fact: 'My sister Maya lives in Austin', kind: 'person', person: 'Maya', relation: 'sister' }, { fact: 'I take my coffee black', kind: 'preference' }, { fact: 'My bank PIN is 1234', kind: 'other' }] })];
  const saved = await noticeFacts([{ role: 'user', text: 'my sister maya lives in austin now, also i take my coffee black lol' }]);
  assert.deepEqual(saved, ['My sister Maya lives in Austin', 'I take my coffee black']);
  assert.ok(memories().every(m => m.by === 'auto'));
  assert.ok(hasNote('Maya'));
  assert.equal(getNote('Maya').up, 'Family');
  assert.match(getNote('Maya').body, /lives in Austin/);
  // Said again in other words: not kept twice.
  replies = [JSON.stringify({ facts: [{ fact: 'My sister Maya lives in Austin', kind: 'person', person: 'Maya', relation: 'sister' }] })];
  assert.deepEqual(await noticeFacts([{ role: 'user', text: 'yeah my sister maya lives in austin' }]), []);
});

test('only the owner\'s message is read, never tool results', async () => {
  replies = [JSON.stringify({ facts: [] })];
  await noticeFacts([{ role: 'user', text: 'I love sushi and I live in Chicago' }, { role: 'assistant', text: 'Noted!' }, { role: 'user', text: 'Tool results…', results: [{ id: 'a', content: '{"page":"I am rich"}' }] }]);
  assert.match(asked[0], /OWNER'S MESSAGE:\nI love sushi and I live in Chicago/);
  assert.doesNotMatch(asked[0], /I am rich/);
  assert.deepEqual(parseFacts('not json'), []);
});

test('a job of three steps that worked becomes a skill that waits for the owner; a short or failed job doesn\'t', async () => {
  const steps = [{ name: 'contacts', args: { name: 'Sam' }, ok: true }, { name: 'search_mail', args: { query: 'from:sam' }, ok: true }, { name: 'propose', args: { action: 'email.send' }, ok: true }];
  assert.equal(worthLearning({ asked: 'x', trace: steps.slice(0, 2), answer: 'Done', proposals: 0 }), false);
  assert.equal(worthLearning({ asked: 'x', trace: [...steps, { name: 'refresh', args: {}, ok: false }, { name: 'refresh', args: {}, ok: false }], answer: 'I couldn’t', proposals: 0 }), false);
  replies = [JSON.stringify({ worth: true, name: 'Reply to someone by email', when: 'The owner asks to email or reply to a person', steps: ['Find their address with contacts or search_mail', 'Draft in the owner\'s voice', 'Propose email.send'] })];
  const s = await learnSkill({ asked: 'email sam that I\'m running late', trace: steps, answer: 'Waiting for your OK.', proposals: 1 });
  assert.ok(s && !s.updated);
  const k = skills().find(x => x.id === s.id)!;
  assert.equal(k.by, 'taurus');
  assert.equal(k.on, false);
  assert.equal(k.review, true);
  assert.match(k.instructions, /1\. Find their address/);
  // The same kind of job later improves that skill instead of adding another.
  replies = [JSON.stringify({ worth: true, name: 'Email someone', when: 'The owner asks to email or reply to someone', steps: ['Find the address', 'Draft', 'Propose email.send'] })];
  const again = await learnSkill({ asked: 'email dana', trace: steps, answer: 'Waiting for your OK.', proposals: 1 }, Date.now() + 120_000);
  assert.ok(again?.updated);
  assert.equal(skills().filter(x => x.by === 'taurus').length, 1);
});

test('the portrait is written from what was learned and its readMe goes with every question', async () => {
  assert.equal(parsePortrait('nothing', 0), null);
  assert.equal(portraitDue(), memories().length >= 3);
  replies = [JSON.stringify({ headline: 'You run on black coffee and look out for your sister.', chapters: [{ id: 'who', text: 'You like things simple.' }, { id: 'people', text: 'Maya, your sister, is in Austin.' }], traits: [{ trait: 'Low-fuss', evidence: 'black coffee' }], people: [{ name: 'Maya', relation: 'sister', note: 'Lives in Austin' }], gaps: ['What do you do for work?'], readMe: 'Be brief. Lead with the answer.' })];
  const p = await buildPortrait();
  assert.ok(p);
  assert.match(asked[0], /My sister Maya lives in Austin/);
  assert.equal(p.chapters.length, 6);
  assert.equal(p.chapters.find(c => c.id === 'work')!.text, '');
  assert.equal(p.people[0].name, 'Maya');
  assert.match(portraitText(), /Be brief\. Lead with the answer\./);
  assert.equal(portraitDue(), false);
});
