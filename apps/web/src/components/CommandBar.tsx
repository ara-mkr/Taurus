import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { api, type BrainHit, type ConnectorInfo } from '../api';
import { stateNames, useBots, type Bot } from '../bots';
import { settingsPages } from './Settings';
import '../styles/command.css';

// The command bar (December 18, 2026): Cmd+K on a Mac, Ctrl+K elsewhere, from anywhere in the app, even while typing in
// the chat bar. One field: jump to a page, a bot, a connection or a Brain note, or ask Taurus what you typed through the
// same path as the chat bar, so "set a 10 minute timer" runs as an instant command. It opens in the same frame as the
// key press: nothing is loaded lazily and nothing is fetched before it shows. Connections load once in the background
// and Brain notes are searched as you type. Recent jumps (never what you asked) stay on this device in localStorage.

type Kind = 'page' | 'settings' | 'bot' | 'connection' | 'note' | 'ask' | 'summon';
interface Item { id: string; kind: Kind; label: string; hint?: string; keywords?: readonly string[]; href?: string; ask?: string; accelerator?: string }
type GroupId = 'recent' | 'ask' | 'pages' | 'bots' | 'connections' | 'notes' | 'summon';
interface Group { id: GroupId; label: string; items: Item[] }

const groupNames: Record<GroupId, string> = { recent: 'Recent', ask: 'Ask Taurus', pages: 'Pages', bots: 'Bots', connections: 'Connections', notes: 'Brain notes', summon: 'Summon shortcut' };
// What a recent row says it is, in place of its old group.
const kindNames: Record<Kind, string> = { page: 'Page', settings: 'Settings', bot: 'Bot', connection: 'Connection', note: 'Brain note', ask: '', summon: '' };

// ---------- Matching ----------
// Our own small scorer: case-insensitive, letters in order, with bonuses for a run of letters together and for letters
// that start a word, so "gm" finds Gmail, "con" Connections and "dark" Personalize (through its "dark mode" alias).
const BOUNDARY = /[\s\-_/.,:;()[\]'’"&+@#·]/;
const START = 1.5, FIRST = 2, RUN = 1.5, GAP = 0.1, LEAD = 0.03;
function fuzzy(label: string, token: string): number {
  const text = label.toLowerCase(), n = text.length, m = token.length;
  if (!m) return 1;
  if (m > n) return 0;
  if (text === token) return 1;
  for (let i = 0, j = 0; i < m; i++, j++) { j = text.indexOf(token[i], j); if (j < 0) return 0; }
  // best[j]: the best score for the letters so far with the last one at j. Gaps cost GAP per skipped letter.
  let prev = new Float64Array(n).fill(-Infinity);
  for (let i = 0; i < m; i++) {
    const cur = new Float64Array(n).fill(-Infinity);
    let gapped = -Infinity; // max over k <= j - 2 of prev[k] + GAP * k
    for (let j = 0; j < n; j++) {
      if (i > 0 && j >= 2 && prev[j - 2] > -Infinity) gapped = Math.max(gapped, prev[j - 2] + GAP * (j - 2));
      if (text[j] !== token[i]) continue;
      const camel = j > 0 && label[j] !== text[j] && label[j - 1] === text[j - 1] && /[a-z]/.test(text[j - 1]);
      const start = j === 0 || BOUNDARY.test(text[j - 1]) || camel;
      const own = 1 + (j === 0 ? FIRST : start ? START : 0);
      if (i === 0) { cur[j] = own - LEAD * j; continue; }
      let best = -Infinity;
      if (j > 0 && prev[j - 1] > -Infinity) best = prev[j - 1] + own + RUN;
      if (gapped > -Infinity) best = Math.max(best, gapped - GAP * (j - 1) + own);
      cur[j] = best;
    }
    prev = cur;
  }
  let raw = -Infinity;
  for (const v of prev) raw = Math.max(raw, v);
  if (raw === -Infinity) return 0;
  const ideal = 1 + FIRST + (m - 1) * (1 + RUN);
  return Math.max(0, Math.min(1, raw / ideal)) * (0.85 + 0.15 * (m / n));
}
// An alias counts only where one of its words starts with what you typed ("dark" for "dark mode"), never scattered.
const aliasMatch = (alias: string, token: string) => { const a = alias.toLowerCase(); return a.startsWith(token) || a.split(BOUNDARY).some(w => w.startsWith(token)); };
// Every word you type has to match the name or one of its aliases; aliases count a little less than the name.
function scoreItem(item: Item, tokens: string[]): number {
  let total = 0;
  for (const token of tokens) {
    let best = fuzzy(item.label, token);
    if (best < 1) for (const k of item.keywords ?? []) if (typeof k === 'string' && aliasMatch(k, token)) best = Math.max(best, 0.9 * fuzzy(k, token));
    if (best <= 0) return 0;
    total += best;
  }
  return total / tokens.length;
}
const SHOW = 0.3, GOOD = 0.6;
const tokensOf = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);

// ---------- Where things are ----------
const pages: Item[] = [
  { id: 'page:hud', kind: 'page', label: 'Home', href: '#hud', keywords: ['dashboard', 'deck', 'start', 'today'] },
  { id: 'page:ask', kind: 'page', label: 'Ask', href: '#ask', keywords: ['chat', 'conversation', 'talk'] },
  { id: 'page:brain', kind: 'page', label: 'Brain', href: '#brain', keywords: ['notes', 'memory', 'vault', 'mind map', 'remember'] },
  { id: 'page:bots', kind: 'page', label: 'Bots', href: '#bots', keywords: ['agents', 'helpers', 'swarm', 'team'] },
  { id: 'page:profile', kind: 'page', label: 'Profile', href: '#profile', keywords: ['me', 'account', 'name', 'photo'] },
  { id: 'page:legal', kind: 'page', label: 'Legal', href: '#legal', keywords: ['resume', 'papers', 'documents', 'contracts'] },
];
type SettingsKey = keyof typeof settingsPages;
const settingsWords: Partial<Record<SettingsKey, string[]>> = {
  look: ['appearance', 'theme', 'dark mode', 'light mode', 'colours', 'colors', 'palette', 'background', 'wallpaper', 'voice', 'look'],
  connections: ['apps', 'integrations', 'accounts', 'sign in', 'connectors'],
  ai: ['model', 'provider', 'claude', 'chatgpt', 'openai', 'gemini', 'ollama'],
  skills: ['mcp', 'plugins', 'tools'],
  schedule: ['schedule', 'tasks', 'automation', 'routine'],
  scans: ['feed', 'messages', 'watch'],
  actions: ['approvals', 'permissions', 'grants'],
  phone: ['ringing', 'calls', 'twilio', 'pair', 'mobile'],
  notch: ['menu bar', 'desktop'],
};
const settingsItems: Item[] = (Object.keys(settingsPages) as SettingsKey[]).map(key => ({
  id: `settings:${key}`, kind: 'settings', label: settingsPages[key], hint: 'Settings', href: `#${key}`, keywords: ['settings', ...(settingsWords[key] ?? [])],
}));
const allPages = [...pages, ...settingsItems];

const words = (...list: unknown[]) => list.filter((w): w is string => typeof w === 'string' && w.length > 0);
const botItem = (b: Bot): Item => ({ id: `bot:${b.id}`, kind: 'bot', label: String(b.name), hint: b.live && b.state !== 'idle' ? stateNames[b.state] : b.role, href: `#bots/${encodeURIComponent(b.id)}`, keywords: words('bot', b.role) });
const connectionItem = (c: ConnectorInfo): Item => ({
  id: `connection:${c.id}`, kind: 'connection', label: c.name, href: `#connections/${c.id}`,
  hint: c.connected ? (c.lastError ? 'Connected, needs attention' : 'Connected') : 'Not connected', keywords: words(c.group),
});
const noteItem = (h: BrainHit): Item => ({ id: `note:${h.title}`, kind: 'note', label: h.title, hint: h.snippet?.trim() || h.up || undefined, href: `#brain/${encodeURIComponent(h.title)}` });
const askItem = (text: string): Item => ({ id: `ask:${text}`, kind: 'ask', label: `Ask Taurus: ${text}`, ask: text });

// Connections load once, in the background, the first time the bar opens; a minute later the next open checks again,
// so "Connected" stays true after you sign in somewhere.
let connectorCache: { at: number; list: ConnectorInfo[] } | null = null;
let connectorLoad: Promise<ConnectorInfo[]> | null = null;
function loadConnectors(): Promise<ConnectorInfo[]> {
  connectorLoad ??= api.connectors()
    .then(r => { const list = Array.isArray(r.connectors) ? r.connectors.filter(c => c && typeof c.id === 'string' && typeof c.name === 'string') : []; connectorCache = { at: Date.now(), list }; return list; })
    .finally(() => { connectorLoad = null; });
  return connectorLoad;
}

// The desktop app's summon shortcut (apps/desktop preload). Plain browsers and phones don't have it.
interface SummonChoice { accelerator: string; label: string }
interface SummonState { accelerator: string; label: string; on: boolean; registered: boolean; choices: SummonChoice[] }
interface SummonBridge { get(): Promise<SummonState>; set(accelerator: string): Promise<SummonState> }
function summonBridge(): SummonBridge | null {
  try {
    const s = (window as { taurusDesktop?: { summon?: Partial<SummonBridge> } }).taurusDesktop?.summon;
    return s && typeof s.get === 'function' && typeof s.set === 'function' ? s as SummonBridge : null;
  } catch { return null; }
}
function cleanSummon(s: unknown): SummonState | null {
  if (!s || typeof s !== 'object') return null;
  const v = s as Partial<SummonState>;
  const choices = Array.isArray(v.choices) ? v.choices.filter((c): c is SummonChoice => !!c && typeof c.accelerator === 'string' && !!c.accelerator && typeof c.label === 'string').slice(0, 12) : [];
  return { accelerator: typeof v.accelerator === 'string' ? v.accelerator : '', label: typeof v.label === 'string' ? v.label : '', on: v.on === true, registered: v.registered === true, choices };
}
function summonItems(s: SummonState): Item[] {
  const out: Item[] = s.choices.map(c => {
    const current = s.on && c.accelerator === s.accelerator;
    return { id: `summon:${c.accelerator}`, kind: 'summon', label: `Use ${c.label}`, accelerator: c.accelerator, hint: current ? (s.registered ? 'In use' : 'Chosen, another app has it') : undefined, keywords: ['summon', 'shortcut', 'hotkey', 'keyboard'] };
  });
  if (s.on) out.push({ id: 'summon:off', kind: 'summon', label: 'Turn off the summon shortcut', accelerator: '', keywords: ['summon', 'shortcut', 'hotkey', 'off', 'disable'] });
  return out;
}

// ---------- Recent ----------
// Only where you went is kept, never what you asked Taurus.
const RECENT_KEY = 'taurus-command-recent', RECENT_MAX = 6;
interface Recent { id: string; kind: Kind; label: string; href: string }
const keptKinds: Kind[] = ['page', 'settings', 'bot', 'connection', 'note'];
function readRecent(): Recent[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter((r): r is Recent => !!r && typeof r.id === 'string' && typeof r.label === 'string' && r.label.length <= 200
      && keptKinds.includes(r.kind) && typeof r.href === 'string' && r.href.length <= 400 && /^#[^\s]*$/.test(r.href)).slice(0, RECENT_MAX);
  } catch { return []; }
}
function remember(item: Item) {
  if (!keptKinds.includes(item.kind) || !item.href) return;
  try {
    const next = [{ id: item.id, kind: item.kind, label: item.label, href: item.href }, ...readRecent().filter(r => r.id !== item.id)].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch { /* storage blocked: nothing is remembered this time */ }
}

const isMac = () => { try { return /mac|iphone|ipad|ipod/i.test((navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || navigator.userAgent); } catch { return false; } };
function isToggle(e: KeyboardEvent, mac: boolean) {
  if (e.repeat || e.isComposing || e.altKey || e.shiftKey) return false;
  const k = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() === 'k' : e.code === 'KeyK';
  return k && (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
}

// ---------- The bar ----------
export function CommandBar({ onAsk }: { onAsk: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  const show = useCallback(() => {
    const d = dialog.current;
    if (!d || d.open) return;
    returnTo.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    // Rendered and shown inside this key press, so it is on screen in the next frame.
    flushSync(() => setOpen(true));
    try { d.showModal(); } catch { d.setAttribute('open', ''); }
    d.querySelector<HTMLInputElement>('.command-input')?.focus({ preventScroll: true });
  }, []);
  const hide = useCallback((restore = true) => {
    const d = dialog.current;
    if (d?.open) d.close();
    setOpen(false);
    const back = returnTo.current;
    returnTo.current = null;
    if (restore && back?.isConnected) back.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const mac = isMac();
    const key = (e: KeyboardEvent) => {
      if (!isToggle(e, mac)) return;
      e.preventDefault(); e.stopPropagation();
      if (dialog.current?.open) hide(); else show();
    };
    // Capture, so a field that handles its own keys can't swallow it.
    window.addEventListener('keydown', key, true);
    // Going to another page some other way (Back, a link) closes it.
    const away = () => { if (dialog.current?.open) hide(false); };
    window.addEventListener('hashchange', away);
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('hashchange', away); };
  }, [show, hide]);

  const run = useCallback((item: Item) => {
    remember(item);
    if (item.href) {
      // Already there: nothing to move to, so focus goes back where it was. Otherwise the new page takes focus.
      const here = location.hash === item.href || (item.href === '#hud' && !location.hash);
      hide(here);
      if (!here) location.hash = item.href;
    } else if (item.kind === 'ask' && item.ask) {
      hide();
      onAsk(item.ask);
    } else if (item.kind === 'summon' && item.accelerator !== undefined) {
      hide();
      const bridge = summonBridge();
      if (bridge) Promise.resolve().then(() => bridge.set(item.accelerator ?? '')).catch(() => undefined);
    }
  }, [hide, onAsk]);

  return <dialog ref={dialog} className="command" aria-label="Jump or ask"
    onCancel={e => { e.preventDefault(); hide(); }}
    onClose={() => setOpen(false)}
    // Keeps the typing in the field: a press anywhere in the bar never moves focus out of it.
    onMouseDown={e => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); }}
    onClick={e => { if (e.target === e.currentTarget) hide(); }}>
    {open && <Palette onRun={run} onClose={hide} />}
  </dialog>;
}

function Palette({ onRun, onClose }: { onRun: (item: Item) => void; onClose: () => void }) {
  const uid = useId();
  const listId = `${uid}-list`;
  const optionId = (i: number) => `${uid}-o${i}`;
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [recent] = useState(readRecent);
  const [connectors, setConnectors] = useState<ConnectorInfo[] | null>(() => connectorCache?.list ?? null);
  const [notes, setNotes] = useState<{ q: string; hits: BrainHit[] } | null>(null);
  const [summon, setSummon] = useState<SummonState | null>(null);
  const [phone] = useState(() => { try { return matchMedia('(max-width: 700px)').matches; } catch { return false; } });
  const bots = useBots();
  const list = useRef<HTMLDivElement>(null);
  const search = useRef(0);
  // Keys and typing scroll the chosen row into view; the pointer never scrolls the list under itself.
  const byKey = useRef(true);

  // Connections and the summon shortcut arrive after the bar is already open.
  useEffect(() => {
    let live = true;
    if (!connectorCache || Date.now() - connectorCache.at > 60_000) loadConnectors().then(l => { if (live) setConnectors(l); }).catch(() => undefined);
    const bridge = summonBridge();
    if (bridge) Promise.resolve().then(() => bridge.get()).then(s => { if (live) setSummon(cleanSummon(s)); }).catch(() => undefined);
    return () => { live = false; };
  }, []);

  // Brain notes as you type: 120 ms after the last key, and only the newest answer counts.
  const q = query.trim();
  useEffect(() => {
    const id = ++search.current;
    if (q.length < 2) return;
    const timer = window.setTimeout(() => {
      api.brainSearch(q).then(r => { if (search.current === id) setNotes({ q, hits: Array.isArray(r.results) ? r.results.filter(h => h && typeof h.title === 'string').slice(0, 6) : [] }); })
        .catch(() => { if (search.current === id) setNotes({ q, hits: [] }); });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [q]);

  const groups = useMemo<Group[]>(() => {
    const botList = bots.map(botItem);
    const connList = (connectors ?? []).map(connectionItem);
    const summonList = summon ? summonItems(summon) : [];
    if (!q) {
      // Nothing typed: where you went last, then everything you can reach.
      const live = new Map([...allPages, ...botList, ...connList].map(i => [i.id, i]));
      const recentItems: Item[] = recent.map(r => {
        const now = live.get(r.id);
        return { id: `recent:${r.id}`, kind: r.kind, label: now?.label ?? r.label, hint: kindNames[r.kind], href: now?.href ?? r.href };
      });
      const out: Group[] = [];
      if (recentItems.length) out.push({ id: 'recent', label: groupNames.recent, items: recentItems });
      out.push({ id: 'pages', label: groupNames.pages, items: allPages });
      if (botList.length) out.push({ id: 'bots', label: groupNames.bots, items: botList });
      const connected = connList.filter((_, i) => connectors?.[i]?.connected);
      if (connected.length) out.push({ id: 'connections', label: groupNames.connections, items: connected });
      if (summonList.length) out.push({ id: 'summon', label: groupNames.summon, items: summonList });
      return out;
    }
    const tokens = tokensOf(q);
    const rank = (items: Item[], limit: number) => items.map((item, i) => ({ item, i, s: scoreItem(item, tokens) })).filter(r => r.s >= SHOW)
      .sort((a, b) => b.s - a.s || a.i - b.i).slice(0, limit);
    const found = ([['pages', rank(allPages, 15)], ['bots', rank(botList, 8)], ['connections', rank(connList, 8)], ['summon', rank(summonList, 8)]] as const)
      .filter(([, rows]) => rows.length).map(([id, rows]) => ({ id, rows, best: rows[0].s }));
    found.sort((a, b) => b.best - a.best);
    const best = found[0]?.best ?? 0;
    const out: Group[] = found.map(g => ({ id: g.id, label: groupNames[g.id], items: g.rows.map(r => r.item) }));
    // Brain notes come from the server a moment later, so they go under what is already showing and nothing above moves.
    const hits = notes && q.length >= 2 && (q.toLowerCase().startsWith(notes.q.toLowerCase()) || notes.q.toLowerCase().startsWith(q.toLowerCase())) ? notes.hits : [];
    const titles = new Set<string>();
    const noteItems = hits.filter(h => !titles.has(h.title) && titles.add(h.title)).map(noteItem);
    if (noteItems.length) out.push({ id: 'notes', label: groupNames.notes, items: noteItems });
    // Asking reads like a sentence ("set a 10 minute timer"), or is all that's left when nothing else fits.
    const ask: Group = { id: 'ask', label: groupNames.ask, items: [askItem(q)] };
    if (tokens.length >= 3 || best < GOOD) out.unshift(ask); else out.push(ask);
    return out;
  }, [q, bots, connectors, notes, summon, recent]);

  const numbered = useMemo(() => { let i = 0; return groups.map(g => ({ ...g, rows: g.items.map(item => ({ item, i: i++ })) })); }, [groups]);
  const flat = useMemo(() => groups.flatMap(g => g.items), [groups]);
  const at = activeId ? flat.findIndex(i => i.id === activeId) : -1;
  const active = at >= 0 ? at : 0;
  const current = flat[active];
  const activeOption = optionId(active);

  // The chosen row stays in view; a new search starts from the top, group heading included.
  useLayoutEffect(() => {
    const box = list.current;
    if (!box || !byKey.current) return;
    if (active === 0) box.scrollTop = 0;
    else document.getElementById(activeOption)?.scrollIntoView({ block: 'nearest' });
  }, [active, activeOption, q]);

  const move = (to: number) => { byKey.current = true; if (flat.length) setActiveId(flat[(to + flat.length) % flat.length].id); };
  const keys = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const step: Record<string, () => void> = {
      ArrowDown: () => move(active + 1), ArrowUp: () => move(active - 1),
      Tab: () => move(active + (e.shiftKey ? -1 : 1)),
      Home: () => move(0), End: () => move(flat.length - 1),
      Enter: () => { if (current) onRun(current); },
      Escape: () => onClose(),
    };
    const act = step[e.key];
    if (!act || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    // Escape stops here, so the chat panel or a menu underneath stays as it was.
    e.stopPropagation();
    act();
  };

  const count = flat.length;
  const verb = current?.kind === 'ask' ? 'ask' : current?.kind === 'summon' ? 'choose' : 'open';
  return <>
    <div className="command-field">
      <input className="command-input" type="text" role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={count ? optionId(active) : undefined} aria-label="Jump to or ask"
        placeholder={phone ? 'Jump to a page or ask Taurus' : 'Jump to a page, a note or a connection, or ask Taurus'}
        value={query} onChange={e => { byKey.current = true; setQuery(e.target.value); setActiveId(null); }} onKeyDown={keys}
        autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="go" maxLength={500} />
    </div>
    <div className="command-list" id={listId} role="listbox" aria-label="Results" ref={list}>
      {numbered.map(g => {
        const labelId = `${uid}-g-${g.id}`;
        const shown = g.id !== 'ask';
        return <div key={g.id} className="command-group" role="group" aria-labelledby={shown ? labelId : undefined} aria-label={shown ? undefined : g.label}>
          {shown && <div className="command-group-label" id={labelId} aria-hidden="true">{g.label}</div>}
          {g.rows.map(({ item, i }) => {
            const on = i === active;
            return <div key={item.id} id={optionId(i)} role="option" aria-selected={on} className="command-option" data-kind={item.kind}
              onPointerMove={() => { if (!on) { byKey.current = false; setActiveId(item.id); } }} onClick={() => onRun(item)}>
              {item.kind === 'ask'
                ? <span className="command-label"><span className="command-ask">Ask Taurus: </span>{item.ask}</span>
                : <span className="command-label">{item.label}</span>}
              {item.hint && <span className="command-hint">{item.hint}</span>}
            </div>;
          })}
        </div>;
      })}
    </div>
    <p className="sr-only" role="status">{count === 1 ? '1 result' : `${count} results`}</p>
    <footer className="command-foot" aria-hidden="true">
      <span><kbd>↑</kbd><kbd>↓</kbd> to move</span>
      <span><kbd>↵</kbd> to {verb}</span>
      <span><kbd>esc</kbd> to close</span>
    </footer>
  </>;
}
