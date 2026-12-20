import type { HomeState, MacState, SpeechState, Device } from '../../server/src/types';
import type { AiCard, AiInfo, AskTurn, Activity, Board, BrowserState, ConnectorInfo, Dashboard, Grant, History, Memory, MusicState, MarketRange, NewsTopic, PhoneSettings, Prefs, Proposal, Quote, Reminder, Ring } from '../../server/src/types';
import type { FeedItem, PlanLogin, PlanLoginMode, Scan, ScanSource } from '../../server/src/types';

export type { Grant, Proposal } from '../../server/src/types';
export type { FeedItem, Scan, ScanSource } from '../../server/src/types';
export type { PlanLogin, PlanLoginMode } from '../../server/src/types';
export type { Device, DeviceKind, HomeState, MacState, PanelSize, SpeechState, SpeechVoice, Hud, HudPanel } from '../../server/src/types';
export type { Activity, Background, BrowserState, Memory, MusicState, TaurusWindow, Profile, Reminder, Timer, Tone } from '../../server/src/types';
export type { AiCard, AiInfo, AskTurn, Board, CalendarEvent, ConnectorInfo, Dashboard, Group, Update, History, HistoryDay, MarketRange, Need, NewsTopic, Person, PhoneSettings, Prefs, Quote, Ring, Section, Tint, Todo, TrendMetric, Widget, WidgetConfig, WidgetSize, WidgetType } from '../../server/src/types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function request<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: init?.method ?? 'GET',
      credentials: 'same-origin',
      headers: init?.body !== undefined || init?.method ? { 'Content-Type': 'application/json', 'x-taurus': '1' } : undefined,
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, 'The Taurus server is not running. Start it with pnpm dev from the Taurus folder.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error ?? `Request failed (${response.status})`);
  return data as T;
}

// One sign-in that connects a whole provider (Google mail+calendar, Microsoft mail+calendar) at once.
export interface Bundle { provider: string; name: string; ids: string[]; connected: boolean; oneClick: boolean; ready: boolean }

export interface ComposioInfo { catalog: [string, string][]; readers: Record<string, string>; apps: { id?: string; slug: string; name: string; reads?: string; error?: string }[] }

export interface PhoneInfo { settings: PhoneSettings; channels: { screens: number; ntfy: boolean; call: boolean; lastCall: { at: string; ok: boolean; message: string } | null; number?: string | null }; ai: string | null; bound: string; pairing: string[]; lanReady: boolean; tls?: { fingerprint: string; certificate: string[] } | null }

// Skills, MCP servers and scheduled tasks (November 6, 2026).
export interface Skill { id: string; name: string; description: string; instructions: string; on: boolean; added: string; by?: 'owner' | 'taurus'; review?: boolean; uses?: number; updated?: string }
export interface McpServer { id: string; name: string; url: string; on: boolean; token: boolean; tools: { name: string; description: string; readOnly: boolean }[]; checked?: string; error?: string }
export interface Scheduled { id: string; task: string; when: string; repeat?: string; nextAt: string; next: string; on: boolean; lastAt?: string; last?: string; error?: string }

// Scans, their feed and Messages on this Mac (November 16, 2026).
export interface MessagesStatus { on: boolean; state: 'off' | 'ready' | 'no-access' | 'missing' | 'not-mac'; detail?: string; steps?: string[]; newest?: string }
export interface ScansInfo { scans: Scan[]; feed: FeedItem[]; messages: MessagesStatus; sources: ScanSource[]; error?: string; result?: { note: string } }
export interface PlanStatus { id: string; installed: boolean; signedIn?: boolean; plan?: string; how?: string; error?: string }

// Ask, streamed: lines of JSON as Taurus works. Falls back to the error a non-streamed reply carries.
async function askStream(turns: AskTurn[], options: { image?: string; files?: { name: string; text: string }[]; via?: 'ask' | 'talk'; cursors?: number; bot?: { name: string; colour: string; horn: number; eyes: number; heard?: string } }, on: { text?: (delta: string) => void; reset?: () => void; step?: (text: string) => void }): Promise<Answer> {
  let response: Response;
  try {
    response = await fetch('/api/ask', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'x-taurus': '1' }, body: JSON.stringify({ turns: turns.map(({ role, text }) => ({ role, text })), ...options, stream: true }) });
  } catch { throw new ApiError(0, 'The Taurus server is not running. Start it with pnpm dev from the Taurus folder.'); }
  if (!response.ok || !response.body || !(response.headers.get('content-type') ?? '').includes('ndjson')) {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(response.status, data.error ?? `Request failed (${response.status})`);
    return data as Answer;
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let end: number;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, end).trim(); buffer = buffer.slice(end + 1);
      if (!line) continue;
      const event = JSON.parse(line) as { type: string; delta?: string; text?: string; answer?: Answer; error?: string };
      if (event.type === 'text' && event.delta) on.text?.(event.delta);
      else if (event.type === 'reset') on.reset?.();
      else if (event.type === 'step' && event.text) on.step?.(event.text);
      else if (event.type === 'done' && event.answer) return event.answer;
      else if (event.type === 'error') throw new ApiError(409, event.error ?? 'Taurus couldn’t answer.');
    }
    if (done) throw new ApiError(0, 'The answer was cut off. Ask again.');
  }
}

export interface ActionsInfo { grants: Grant[]; log: Proposal[]; vision: { name: string; sees: boolean } | null }
export interface Answer { provider: string; text: string; proposals: Proposal[] }
type Via = 'board' | 'phone' | 'ring';

// The morning brief, the to-do list, the portrait and what Taurus picked up (December 19, 2026).
export interface TodoItem { id: string; text: string; why?: string; due?: string; done: boolean; doneAt?: string; by: 'brief' | 'taurus' | 'you'; source?: string; at: string }
export interface MorningBrief { date: string; at: string; greeting: string; summary: string; sections: { title: string; items: string[] }[]; todos: { text: string; why?: string; due?: string }[]; cantRead: string[]; seen?: string; pushed?: boolean }
export type LearnedFact = Memory & { home?: string };
export interface MorningSettings { on: boolean; time: string; push: boolean; headsUp: boolean }
export interface Portrait {
  at: string; facts: number; headline: string;
  chapters: { id: string; title: string; text: string }[];
  traits: { trait: string; evidence: string }[];
  people: { name: string; relation: string; note: string }[];
  gaps: string[]; readMe: string;
}

export const api = {
  morning: () => request<{ brief: MorningBrief | null; first: boolean; settings: MorningSettings; error?: string }>('/api/morning'),
  writeMorning: () => request<{ brief: MorningBrief | null }>('/api/morning/write', { method: 'POST' }),
  saveMorning: (settings: Partial<MorningSettings>) => request<{ settings: MorningSettings }>('/api/morning/settings', { method: 'POST', body: settings }),
  todos: () => request<{ todos: TodoItem[] }>('/api/todos'),
  addTodo: (text: string) => request<{ todos: TodoItem[] }>('/api/todos', { method: 'POST', body: { text } }),
  setTodo: (id: string, done: boolean) => request<{ todos: TodoItem[] }>(`/api/todos/${id}`, { method: 'PATCH', body: { done } }),
  removeTodo: (id: string) => request<{ todos: TodoItem[] }>(`/api/todos/${id}`, { method: 'DELETE' }),
  portrait: () => request<{ portrait: Portrait | null; facts: number }>('/api/portrait'),
  rewritePortrait: () => request<{ portrait: Portrait | null; facts: number }>('/api/portrait', { method: 'POST' }),
  learned: () => request<{ on: boolean; memories: LearnedFact[] }>('/api/learned'),
  setLearning: (on: boolean) => request<{ on: boolean }>('/api/learned/settings', { method: 'POST', body: { on } }),
  dashboard: (refresh = false) => request<Dashboard>(`/api/dashboard${refresh ? '?refresh' : ''}`),
  composio: (refresh = false) => request<ComposioInfo>('/api/composio', refresh ? { method: 'POST' } : undefined),
  connectors: () => request<{ connectors: ConnectorInfo[]; bundles?: Bundle[]; redirectUri: string; home: string }>('/api/connectors'),
  saveFields: (id: string, values: Record<string, string>) => request<{ connectors: ConnectorInfo[] }>(`/api/connectors/${id}/fields`, { method: 'POST', body: { values } }),
  disconnect: (id: string, account?: string) => request<{ connectors: ConnectorInfo[] }>(`/api/connectors/${id}/disconnect${account ? `?account=${encodeURIComponent(account)}` : ''}`, { method: 'POST' }),
  ask: (turns: AskTurn[], options: { image?: string; files?: { name: string; text: string }[]; via?: 'ask' | 'talk' } = {}) => request<Answer>('/api/ask', { method: 'POST', body: { turns: turns.map(({ role, text }) => ({ role, text })), ...options } }),
  approvals: () => request<{ pending: Proposal[] }>('/api/approvals'),
  skills: () => request<{ skills: Skill[]; mcp: McpServer[] }>('/api/skills'),
  saveSkill: (skill: Partial<Skill> & { text?: string }) => request<{ skills: Skill[] }>('/api/skills', { method: 'POST', body: skill }),
  removeSkill: (id: string) => request<{ skills: Skill[] }>(`/api/skills/${id}`, { method: 'DELETE' }),
  saveMcp: (server: { id?: string; name?: string; url?: string; token?: string; on?: boolean }) => request<{ mcp: McpServer[] }>('/api/mcp', { method: 'POST', body: server }),
  refreshMcp: (id: string) => request<{ mcp: McpServer[] }>(`/api/mcp/${id}/refresh`, { method: 'POST' }),
  removeMcp: (id: string) => request<{ mcp: McpServer[] }>(`/api/mcp/${id}`, { method: 'DELETE' }),
  askStream,
  warm: () => request<{ ai: string }>('/api/ask/warm', { method: 'POST' }),
  aiRoute: (body: { preset?: string; route?: Record<string, string> }) => request<AiInfo>('/api/ai/route', { method: 'POST', body }),
  aiPlans: (fresh = false) => request<{ plans: PlanStatus[] }>(`/api/ai/plans${fresh ? '?fresh' : ''}`),
  aiPlanLogin: (id: string, mode: PlanLoginMode) => request<{ login: PlanLogin }>('/api/ai/plans/login', { method: 'POST', body: { id, mode } }),
  aiPlanSession: (id: string, attempt: string, op: 'status' | 'cancel') =>
    request<{ login: PlanLogin }>('/api/ai/plans/login', { method: 'POST', body: { id, attempt, op } }),
  aiTest: (provider: string) => request<{ ok: boolean; text?: string; error?: string; ms: number }>('/api/ai/test', { method: 'POST', body: { provider } }),
  scans: () => request<ScansInfo>('/api/scans'),
  saveScan: (s: Partial<Scan>) => request<ScansInfo>('/api/scans', { method: 'POST', body: s }),
  runScan: (id: string) => request<ScansInfo>(`/api/scans/${id}/run`, { method: 'POST' }),
  removeScan: (id: string) => request<ScansInfo>(`/api/scans/${id}`, { method: 'DELETE' }),
  setMessages: (on: boolean) => request<MessagesStatus>('/api/messages', { method: 'POST', body: { on } }),
  schedules: () => request<{ schedules: Scheduled[] }>('/api/schedules'),
  saveSchedule: (s: { task: string; when: string; id?: string }) => request<{ schedules: Scheduled[] }>('/api/schedules', { method: 'POST', body: s }),
  scheduleDo: (id: string, what: 'on' | 'off' | 'run') => request<{ schedules: Scheduled[] }>(`/api/schedules/${id}/${what}`, { method: 'POST' }),
  removeSchedule: (id: string) => request<{ schedules: Scheduled[] }>(`/api/schedules/${id}`, { method: 'DELETE' }),
  actions: () => request<ActionsInfo>('/api/actions'),
  // keep: for a batch card, the items left checked.
  approve: (p: Proposal, text?: string, via: Via = 'board', keep?: string[]) => request<{ proposal: Proposal }>(`/api/approvals/${p.id}/approve`, { method: 'POST', body: { digest: p.digest, text, via, keep } }),
  decline: (p: Proposal, via: Via = 'board') => request<{ proposal: Proposal }>(`/api/approvals/${p.id}/decline`, { method: 'POST', body: { via } }),
  ai: () => request<AiInfo>('/api/ai'),
  saveAi: (next: { provider?: string; freeModel?: string }) => request<AiInfo>('/api/ai', { method: 'POST', body: next }),
  phone: () => request<PhoneInfo>('/api/phone'),
  cloudStatus: () => request<{ signedIn: boolean; email?: string; name?: string; cloudUrl: string }>('/api/cloud/status'),
  cloudSignOut: () => request<{ signedIn: boolean; email?: string; name?: string; cloudUrl: string }>('/api/cloud/token', { method: 'DELETE' }),
  savePhone: (settings: Partial<PhoneSettings>) => request<{ settings: PhoneSettings }>('/api/phone/settings', { method: 'POST', body: settings }),
  ring: (title?: string, detail?: string) => request<{ ring: Ring }>('/api/ring', { method: 'POST', body: { title, detail } }),
  testCall: () => request<{ at: string; ok: boolean; message: string }>('/api/ring/test-call', { method: 'POST' }),
  prefs: () => request<Prefs>('/api/prefs'),
  savePrefs: (prefs: Prefs) => request<Prefs>('/api/prefs', { method: 'POST', body: prefs }),
  history: () => request<History>('/api/history'),
  markets: (symbols: string[], range: MarketRange) => request<{ quotes: Quote[] }>(`/api/markets?symbols=${encodeURIComponent(symbols.join(','))}&range=${range}`),
  news: (topics: string[]) => request<{ topics: NewsTopic[] }>(`/api/news?${topics.map(t => `topic=${encodeURIComponent(t)}`).join('&')}`),
  buildBoard: (prompt: string, current?: Board) => request<{ board: Board; by: string }>('/api/boards/generate', { method: 'POST', body: { prompt, current } }),
  card: (prompt: string) => request<AiCard>('/api/cards', { method: 'POST', body: { prompt } }),
  activity: () => request<{ activity: Activity[] }>('/api/activity'),
  // Taurus windows (November 4, 2026) and the buttons inside them.
  closeWindow: (id: string) => request<{ ok: boolean }>('/api/windows/close', { method: 'POST', body: { id } }),
  music: () => request<MusicState>('/api/music'),
  musicControl: (what: string, value?: number) => request<{ text: string; music: MusicState }>('/api/music', { method: 'POST', body: { do: what, value } }),
  cancelTimer: (id: string) => request<{ ok: boolean }>('/api/timers/cancel', { method: 'POST', body: { id } }),
  reminderDone: (id: string) => request<{ ok: boolean }>('/api/reminders/done', { method: 'POST', body: { id } }),
  cancelReminder: (id: string) => request<{ ok: boolean }>('/api/reminders/cancel', { method: 'POST', body: { id } }),
  snooze: (id: string, minutes: number) => request<{ reminder: Reminder | null }>('/api/reminders/snooze', { method: 'POST', body: { id, minutes } }),
  forget: (id: string) => request<{ memories: Memory[] }>('/api/memory/forget', { method: 'POST', body: { id } }),
  browser: () => request<BrowserState>('/api/browser'),
  drive: (step: { do: string; url?: string; x?: number; y?: number; dy?: number; text?: string; key?: string }) => request<BrowserState>('/api/browser', { method: 'POST', body: step }),
  // A photo or video for the background goes up as itself, not as JSON.
  background: async (file: File) => {
    let response: Response;
    try { response = await fetch('/api/background', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': file.type, 'x-taurus': '1' }, body: file }); }
    catch { throw new ApiError(0, 'The Taurus server is not running.'); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(response.status, data.error ?? `Upload failed (${response.status})`);
    return data as { file: string; video: boolean };
  },
  // Taurus's voice, the home and this Mac (November 5, 2026).
  speech: () => request<SpeechState>('/api/speech'),
  setSpeech: (on: boolean) => request<SpeechState>('/api/speech', { method: 'POST', body: { on } }),
  home: (refresh = false) => request<HomeState>(`/api/home${refresh ? '?refresh' : ''}`),
  homeChange: (body: { ids: string[]; on?: boolean; brightness?: number; colour?: string; position?: number; target?: number; activate?: boolean }) => request<{ text: string; devices: Device[]; home: HomeState }>('/api/home', { method: 'POST', body }),
  secure: (ids: string[], what: 'lock' | 'unlock' | 'open' | 'close') => request<{ proposal: Proposal }>('/api/home/secure', { method: 'POST', body: { ids, do: what } }),
  pairHue: (bridge?: string) => request<{ bridge: string }>('/api/home/hue/pair', { method: 'POST', body: { bridge } }),
  mac: () => request<MacState>('/api/mac'),
  answer: (id: string, action: 'ack' | 'snooze') => request<{ ring: Ring }>(`/api/ring/${id}/${action}`, { method: 'POST' }),
  // The Brain (November 16, 2026).
  brain: () => request<{ graph: BrainGraph; suggestions: BrainSuggestion[]; added: number; folder: string }>('/api/brain'),
  brainNote: (title: string) => request<{ note: BrainNote }>(`/api/brain/note?title=${encodeURIComponent(title)}`),
  saveNote: (n: { title: string; body?: string; up?: string; was?: string }) => request<{ note: BrainNote; graph: BrainGraph }>('/api/brain/note', { method: 'POST', body: n }),
  removeNote: (title: string) => request<{ graph: BrainGraph }>(`/api/brain/note?title=${encodeURIComponent(title)}`, { method: 'DELETE' }),
  brainSearch: (q: string) => request<{ results: BrainHit[] }>(`/api/brain/search?q=${encodeURIComponent(q)}`),
  detachFile: (note: string, name: string) => request<{ note: BrainNote; graph: BrainGraph }>(`/api/brain/file?note=${encodeURIComponent(note)}&name=${encodeURIComponent(name)}`, { method: 'DELETE' }),
  fileText: (name: string) => request<{ name: string; text: string }>(`/api/brain/file/text?name=${encodeURIComponent(name)}`),
  // Core memory and recall (Luke's Day 2, November 20, 2026).
  brainMemory: () => request<BrainMemory>('/api/brain/memory'),
  pinCore: (text: string) => request<BrainMemory>('/api/brain/core', { method: 'POST', body: { text } }),
  unpinCore: (id: string) => request<BrainMemory>(`/api/brain/core?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  recallPreview: (q: string) => request<{ facts: RecallFact[]; pool: number; poolChars: number; sentChars: number }>(`/api/brain/recall?q=${encodeURIComponent(q)}`),
  memoryExport: () => request<{ text: string }>('/api/brain/export'),
  setMemorySharing: (on: boolean) => request<BrainMemory>('/api/brain/sharing', { method: 'POST', body: { on } }),
  setRecallPicker: (on: boolean) => request<BrainMemory>('/api/brain/picker', { method: 'POST', body: { on } }),
  decideSuggestion: (id: string, add: boolean) => request<{ suggestions: BrainSuggestion[]; graph: BrainGraph }>(`/api/brain/suggestions/${id}`, { method: 'POST', body: { add } }),
  attachFile: async (note: string, file: File) => {
    let response: Response;
    try { response = await fetch(`/api/brain/file?note=${encodeURIComponent(note)}&name=${encodeURIComponent(file.name)}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream', 'x-taurus': '1' }, body: file }); }
    catch { throw new ApiError(0, 'The Taurus server is not running.'); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(response.status, data.error ?? `Upload failed (${response.status})`);
    return data as { note: BrainNote; file: string; graph: BrainGraph };
  },
};

// The Brain: Obsidian-style notes in ~/.taurus/brain (shapes from apps/server/src/brain.ts).
export interface BrainNode { id: string; title: string; kind: 'hub' | 'note' | 'file' | 'missing'; up?: string; size: number }
export interface BrainGraph { nodes: BrainNode[]; links: { source: string; target: string }[] }
export interface BrainNote { title: string; path: string; hub: boolean; up?: string; tags: string[]; updated: string; body: string; links: string[]; files: string[] }
export interface BrainSuggestion { id: string; fact: string; note: string; at: string; why?: string }
// Core memory and recall (shapes from apps/server/src/recall.ts).
export interface CoreItem { id: string; text: string; kind: 'rule' | 'fact'; at: string }
export interface RecallFact { id: string; text: string; from: 'memory' | 'note' | 'file'; where?: string; at?: string }
export interface BrainMemory {
  core: CoreItem[]; used: number; budget: number; facts: number; chars: number; report: string; picker: boolean;
  sharing: { on: boolean; url: string; key?: string; uses: number; lastUse?: { at: string; app: string; tool: string } };
  stats: { questions: number; factsSent: number; charsSent: number; charsAll: number; last?: { at: string; asked: string; facts: RecallFact[]; pool: number; poolChars: number; sentChars: number } };
}
export interface BrainHit { title: string; up?: string; snippet: string; files: string[]; score: number }

export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export function ago(iso: string) {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
