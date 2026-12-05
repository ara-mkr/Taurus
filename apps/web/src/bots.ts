import { useEffect, useSyncExternalStore } from 'react';
import { api, type Activity, type BrowserState } from './api';
import type { ChatTurn } from './components/Ask';
import { useSwarm } from './components/Swarm';
import { faceFor, type Face } from './faces';

// Bots (owner, November 23, 2026: "small boxes ... around the taurus box ... depending on how many primary bots r working
// ... when u click on it ... a chat box ... of its thoughts ... a new tab on the left called Bots ... the entire chat with
// each bot"). Everyone who works for you: Taurus himself, his browser, and each helper of a swarm. App records what each
// one does into this store as it streams in (activity lines, your chat with Taurus, every step a helper takes), so a
// bot's history survives moving between pages. It lives in this window's memory only and is gone on reload; nothing is
// written anywhere. The Deck draws the boxes and the Agents window from it, the Bots page the full chat.

export type BotState = 'working' | 'waiting' | 'done' | 'failed' | 'idle';
export interface BotLine { at: string; kind: 'act' | 'thought' | 'result' | 'fail' | 'you' | 'reply'; text: string; ref?: string; running?: boolean }
export interface Bot {
  id: string; name: string; role: string; colour: string; state: BotState; doing: string; where?: string; frame?: string;
  // Working right now (drawn around Taurus), as opposed to remembered from earlier this session.
  live: boolean; lines: BotLine[];
  // Bots you made (November 24, 2026): their face, role, job and share of the helper cursors right now.
  face?: Face; roleId?: RoleId; job?: string; cursors?: number;
}

const MAX_LINES = 300;
const lines = new Map<string, BotLine[]>();
const known = new Map<string, Omit<Bot, 'lines' | 'live'>>();
const listeners = new Set<() => void>();
let current: Bot[] = [];
let base: Bot[] = [];

function add(id: string, line: BotLine) {
  const list = lines.get(id) ?? [];
  // A line with the same ref is the same thing updating (a running step finishing, Taurus's answer streaming in).
  const same = line.ref ? list.findIndex(l => l.ref === line.ref) : -1;
  if (same >= 0) { const was = list[same]; if (was.text === line.text && was.kind === line.kind && was.running === line.running) return false; list[same] = { ...line, at: was.at }; }
  else { const last = list.at(-1); if (!line.ref && last && last.text === line.text && last.kind === line.kind) return false; list.push(line); }
  if (list.length > MAX_LINES) list.splice(0, list.length - MAX_LINES);
  lines.set(id, list);
  return true;
}
const hostOf = (url?: string) => { try { return url ? new URL(url).host : ''; } catch { return url ?? ''; } };

// Called once, from App: keeps every bot's history and the current list up to date.
export function useBotRecorder(log: Activity[], browser: BrowserState | null, turns: ChatTurn[], now: number) {
  const { swarm, frames } = useSwarm();
  useEffect(() => {
    const at = new Date().toISOString();
    for (const e of log) {
      if (e.kind === 'feed') continue;
      add(e.kind === 'browser' ? 'browser' : 'taurus', { at: e.at, kind: e.state === 'failed' ? 'fail' : e.kind === 'ai' ? 'thought' : 'act', text: e.text, ref: `a${e.id}`, running: e.state === 'running' });
    }
    turns.forEach((t, i) => { if (t.text) add('taurus', { at, kind: t.role === 'user' ? 'you' : 'reply', text: t.text, ref: `t${i}` }); });
    if (browser?.open && browser.title) add('browser', { at, kind: 'act', text: `On ${browser.title}${browser.url ? ` (${hostOf(browser.url)})` : ''}` });

    const running = [...log].reverse().find(e => e.state === 'running' && e.kind !== 'feed' && now - Date.parse(e.at) < 90_000);
    const last = [...log].reverse().find(e => e.kind !== 'feed');
    const live: Omit<Bot, 'lines' | 'live'>[] = [{ id: 'taurus', name: 'Taurus', role: 'Chief of staff', colour: 'var(--ink)', state: running ? 'working' : 'idle', doing: running?.text ?? (last ? `Last: ${last.text}` : 'Standing by.') }];
    if (browser?.open) live.push({ id: 'browser', name: 'Browser', role: 'Taurus’s browser', colour: '#7FC1EE', state: browser.loading || browser.by === 'taurus' ? 'working' : 'idle',
      doing: browser.title || 'Opening a page', where: hostOf(browser.url), frame: browser.frame });
    const fresh = swarm && (swarm.state === 'running' || swarm.state === 'merging' || (swarm.endedAt && now - Date.parse(swarm.endedAt) < 5 * 60_000));
    if (swarm) for (const h of swarm.helpers) {
      const id = `h-${h.id}`;
      const state: BotState = h.state === 'opening' || h.state === 'working' ? 'working' : h.state === 'waiting' ? 'waiting' : h.state === 'done' ? 'done' : 'failed';
      const doing = h.state === 'done' && h.finding ? h.finding : h.state === 'failed' ? (h.error ?? `Couldn’t open ${h.host ?? h.label}`) : h.doing;
      add(id, { at: h.at || at, kind: h.state === 'done' && h.finding ? 'result' : h.state === 'failed' || h.state === 'stopped' ? 'fail' : h.act === 'look' || h.act === 'read' ? 'thought' : 'act', text: doing });
      const bot = { id, name: h.name, role: `Helper · ${swarm.job}`, colour: h.colour, state, doing, where: h.host, frame: frames[h.id] };
      if (fresh) live.push(bot); else known.set(id, { ...bot, frame: undefined, state: state === 'working' || state === 'waiting' ? 'idle' : state });
    }
    for (const b of live) known.set(b.id, b);
    const liveIds = new Set(live.map(b => b.id));
    base = [...live.map(b => ({ ...b, live: true, lines: [...(lines.get(b.id) ?? [])] })),
      ...[...known.values()].filter(b => !liveIds.has(b.id)).map(b => ({ ...b, live: false, state: (b.state === 'working' ? 'idle' : b.state) as BotState, lines: [...(lines.get(b.id) ?? [])] }))];
    publish();
  }, [log, browser, turns, swarm, frames, now]);
}

// ---------- Bots you make (owner, November 23, 2026: "in bots u cant create a new bot") ----------
// A bot you make has a profile and a job. It works on the job on its own, through Taurus (the same tools, approvals and
// rules), in its own conversation, so its steps and answers show in its own chat and you can keep talking to it there.
//
// November 24, 2026, the owner: "main subagents/bots the up to 15 one is only up to 15 acc bots ... agent swarm is the
// cursors each bot can have up to 10 cursors ... up to 150 in total one bot can use like 50 if the other ones r using
// none ... the workload gets distributed accordingly based on what agent has what roles ... each bot has its own profile
// like name, role, color ... face u can customize". The roster grows with the owner’s team and the shared cursor
// budget grows with active bots. Profiles are kept in this browser (localStorage); conversations last this session.

const BASE_CURSORS = 150, CURSORS_PER_ACTIVE_BOT = 10;
export const MAX_CURSORS = 50; // Current per-run limit in the server swarm.
export const ROLES = [
  { id: 'research', name: 'Research', weight: 3, about: 'Reads across many sites at once' },
  { id: 'shopping', name: 'Shopping', weight: 3, about: 'Compares prices and picks the best one' },
  { id: 'inbox', name: 'Inbox', weight: 2, about: 'Mail, Slack and messages' },
  { id: 'code', name: 'Code', weight: 2, about: 'Pull requests, issues and incidents' },
  { id: 'general', name: 'General', weight: 2, about: 'Anything you ask' },
  { id: 'schedule', name: 'Schedule', weight: 1, about: 'Calendar and meetings' },
  { id: 'writing', name: 'Writing', weight: 1, about: 'Drafts, replies and notes' },
  { id: 'health', name: 'Health', weight: 1, about: 'Sleep, recovery and workouts' },
  { id: 'money', name: 'Money', weight: 1, about: 'Revenue, spending and numbers' },
] as const;
export type RoleId = typeof ROLES[number]['id'];
export const roleOf = (id?: string) => ROLES.find(r => r.id === id) ?? ROLES[4];
export const BOT_COLOURS = ['#F57EB6', '#7FC1EE', '#FFB454', '#9BE38A', '#C79BFF', '#FF7A6B', '#5FE0D0', '#F2E46B', '#E8E6E1', '#8FA3FF'];

// The cursor pool, split among the bots at work by role weight, capped per bot; idle bots hold none.
export function shareCursors(list: { id: string; roleId?: string; state: BotState }[]): Map<string, number> {
  const out = new Map(list.map(b => [b.id, 0]));
  let open = list.filter(b => b.state === 'working');
  let pool = Math.max(BASE_CURSORS, open.length * CURSORS_PER_ACTIVE_BOT);
  const w = (b: { roleId?: string }) => roleOf(b.roleId).weight;
  for (;;) {
    const sum = open.reduce((t, b) => t + w(b), 0);
    const over = open.filter(b => (pool * w(b)) / sum >= MAX_CURSORS);
    if (!over.length) break;
    for (const b of over) { out.set(b.id, MAX_CURSORS); pool -= MAX_CURSORS; }
    open = open.filter(b => !over.includes(b));
    if (!open.length) return out;
  }
  if (!open.length) return out;
  const sum = open.reduce((t, b) => t + w(b), 0);
  const raw = open.map(b => ({ id: b.id, v: (pool * w(b)) / sum }));
  let left = pool;
  for (const r of raw) { const f = Math.floor(r.v); out.set(r.id, f); left -= f; }
  for (const r of [...raw].sort((a, b) => (b.v % 1) - (a.v % 1))) { if (left <= 0) break; out.set(r.id, out.get(r.id)! + 1); left--; }
  return out;
}

export interface Profile { id: string; name: string; roleId: RoleId; job: string; colour: string; face: Face }
interface Made extends Profile { state: BotState; doing: string; turns: { role: 'user' | 'assistant'; text: string }[] }
const made = new Map<string, Made>();
const KEY = 'taurus-bots';
function saveProfiles() {
  try { localStorage.setItem(KEY, JSON.stringify([...made.values()].map(({ id, name, roleId, job, colour, face }) => ({ id, name, roleId, job, colour, face })))); } catch { /* storage blocked: profiles last this visit */ }
}
(function loadProfiles() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Profile[];
    for (const p of Array.isArray(list) ? list : []) {
      if (!p?.id || typeof p.name !== 'string') continue;
      made.set(p.id, { id: p.id, name: p.name.slice(0, 40), roleId: roleOf(p.roleId).id, job: String(p.job ?? '').slice(0, 200), colour: /^#[\da-f]{6}$/i.test(p.colour) ? p.colour : BOT_COLOURS[0],
        face: p.face && Number.isFinite(p.face.horn) && Number.isFinite(p.face.eyes) ? p.face : faceFor(p.id), state: 'idle', doing: 'Ready.', turns: [] });
    }
  } catch { /* nothing saved, or storage blocked */ }
})();
let shares = new Map<string, number>();
function publish() {
  shares = shareCursors([...made.values()]);
  const mine = [...made.values()].map(m => ({ id: m.id, name: m.name, role: roleOf(m.roleId).name, colour: m.colour, state: m.state, doing: m.doing, live: m.state === 'working',
    lines: [...(lines.get(m.id) ?? [])], face: m.face, roleId: m.roleId, job: m.job, cursors: shares.get(m.id) ?? 0 }));
  current = [...base.slice(0, 1), ...mine, ...base.slice(1)];
  listeners.forEach(l => l());
}
export const isMadeBot = (id: string) => made.has(id);
export const madeCount = () => made.size;
export const profileOf = (id: string): Profile | undefined => { const m = made.get(id); return m && { id: m.id, name: m.name, roleId: m.roleId, job: m.job, colour: m.colour, face: m.face }; };
const newId = () => `mine-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
// start: false makes the bot without giving it work yet.
export function makeBot(p: Omit<Profile, 'id'>, start = true): string {
  const id = newId();
  made.set(id, { id, name: p.name.trim().slice(0, 40) || `Bot ${made.size + 1}`, roleId: roleOf(p.roleId).id, job: p.job.trim().slice(0, 200), colour: p.colour, face: p.face, state: 'idle', doing: 'Ready.', turns: [] });
  saveProfiles(); publish();
  if (start && p.job.trim()) tellBot(id, p.job).catch(() => undefined);
  return id;
}
export function updateBot(id: string, p: Partial<Omit<Profile, 'id'>>) {
  const m = made.get(id);
  if (!m) return;
  if (p.name !== undefined) m.name = p.name.trim().slice(0, 40) || m.name;
  if (p.roleId !== undefined) m.roleId = roleOf(p.roleId).id;
  if (p.job !== undefined) m.job = p.job.trim().slice(0, 200);
  if (p.colour !== undefined && /^#[\da-f]{6}$/i.test(p.colour)) m.colour = p.colour;
  if (p.face) m.face = p.face;
  saveProfiles(); publish();
}
export function removeBot(id: string) { if (made.delete(id)) { lines.delete(id); saveProfiles(); publish(); } }
// The names you can call your bots by ("hey Jade", November 24, 2026), for the wake word in Voice.tsx.
export const botNames = () => [...made.values()].map(m => ({ id: m.id, name: m.name }));
// Resolves to what the bot answered, or null when it was busy or the message was empty.
// spoken: called by voice ("hey Jade"), so the Mac's pill under the notch follows it. Either way its cursor and helpers
// wear its name and colour.
export async function tellBot(id: string, text: string, spoken = false): Promise<string | null> {
  const m = made.get(id);
  if (!m || !text.trim() || m.state === 'working') return null;
  const at = () => new Date().toISOString();
  const n = m.turns.length;
  m.turns.push({ role: 'user', text: text.trim() });
  add(id, { at: at(), kind: 'you', text: text.trim(), ref: `u${n}` });
  m.state = 'working'; m.doing = 'Working on it'; publish();
  const cursors = Math.max(1, shares.get(id) ?? 10);
  let reply = '', steps = 0;
  const role = roleOf(m.roleId);
  const intro = `You are "${m.name}", one of the owner's bots in Taurus. Your role: ${role.name} (${role.about.toLowerCase()}).${m.job ? ` Your standing job: ${m.job}.` : ''} You have ${cursors} helper cursors right now; if you send helpers out, send at most ${cursors}. Work on it now and answer briefly.

`;
  try {
    const answer = await api.askStream(m.turns.map((t, i) => i === m.turns.length - 1 && t.role === 'user' ? { ...t, text: intro + t.text } : t), { via: spoken ? 'talk' : 'ask', cursors, bot: { name: m.name, colour: m.colour, horn: m.face.horn, eyes: m.face.eyes, heard: text.trim() } }, {
      step: s => { add(id, { at: at(), kind: 'act', text: s, ref: `s${n}-${steps++}` }); m.doing = s; publish(); },
      text: d => { reply += d; add(id, { at: at(), kind: 'reply', text: reply, ref: `r${n}` }); publish(); },
      reset: () => { reply = ''; },
    });
    const said = answer.text || reply || 'Done.';
    m.turns.push({ role: 'assistant', text: said });
    add(id, { at: at(), kind: 'reply', text: said, ref: `r${n}` });
    m.state = 'done'; m.doing = said.split('\n')[0].slice(0, 120);
    publish();
    return said;
  } catch (e) {
    add(id, { at: at(), kind: 'fail', text: (e as Error).message || 'That didn’t work.', ref: `f${n}` });
    m.state = 'failed'; m.doing = 'Stopped';
    publish();
    throw e;
  }
}
// The bots you made are there as soon as the window opens, before anything else reports in.
publish();

// Everyone, Taurus first: the bots working now, then the ones remembered from earlier this session.
export function useBots(): Bot[] {
  return useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb); }, () => current);
}

export const stateNames: Record<BotState, string> = { working: 'Working', waiting: 'Waiting', done: 'Done', failed: 'Stopped', idle: 'Idle' };
export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
