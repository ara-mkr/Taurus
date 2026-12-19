import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { api, ApiError, type Dashboard, type History, type Prefs } from './api';
import { Actions } from './pages';
import { ApprovalTray } from './components/Approval';
import { Ask as AskView, type ChatTurn } from './components/Ask';
import { Scans } from './pages';
import { AI } from './pages';
import { ChatBar as ChatBarView, type Extras } from './components/ChatBar';
import { Connections } from './pages';
import { Dock, useActivity, useBrowser, type DockTab } from './components/Live';
import { ONBOARDED_KEY, Onboarding, wasOnboarded } from './components/Onboarding';
import { TaurusWindows as TaurusWindowsView, useOxWindows } from './components/TaurusWindows';
import { Swarm as SwarmView } from './components/Swarm';
import { Phone } from './pages';
import { ProfilePage } from './pages';
import { Schedule, Skills } from './pages';
import { BrainPage } from './pages';
import { LegalPage } from './pages';
import { BotsPage } from './pages';
import { useBotRecorder } from './bots';
import { hudDefaults } from './components/CloudDashboard';
import { Deck as DeckView } from './components/Deck';
import { pickCenter, useTick, type Asked, type Center } from './components/TaurusWidget';
import { armAlarm, RingScreen, Standby, Unreachable, useRing } from './components/Ringing';
import { Look, readPalette, settingsPages, SettingsNav, type Appearance, type Palette, type UiVersion } from './components/Settings';
import { NotchPage } from './pages';
import { Backdrop, daypart, dayLine, nowDoing, Rail as RailView, TopBar as TopBarView } from './components/Shell';
import { readVoice, saveVoice, useVoice, VoiceStrip, type VoiceSettings } from './components/Voice';
import { unlockAudio } from './speech';
import { chatTurns, oncePerFrame, setChatTurns, useChatProposalIds, useChatTurns } from './chat';

// The big pieces of the screen re-render only when what they show changes, not every time the app does (an activity
// line, the 5-second Home tick). App keeps their props stable for that (useCallback, useMemo).
const Deck = memo(DeckView), Rail = memo(RailView), TopBar = memo(TopBarView), TaurusWindows = memo(TaurusWindowsView), Swarm = memo(SwarmView);
// The conversation streams in word by word: these two read it from chat.ts themselves, so only the chat bar and Ask
// re-render for each word, not the whole app.
const ChatBar = memo(function ChatBar(props: Omit<ComponentProps<typeof ChatBarView>, 'turns'>) {
  const turns = useChatTurns();
  return <ChatBarView {...props} turns={turns} />;
});
const Ask = memo(function Ask(props: Omit<ComponentProps<typeof AskView>, 'turns'>) {
  const turns = useChatTurns();
  return <AskView {...props} turns={turns} />;
});
const none: string[] = [];
// The same pick as last time keeps the same object, so the Deck doesn't re-render when nothing changed.
const sameCenter = (a: Center | null, b: Center | null) => a === b || (a !== null && b !== null && a.key === b.key && Object.keys(a).length === Object.keys(b).length
  && Object.entries(a).every(([k, v]) => (b as Record<string, unknown>)[k] === v));

type Page = { kind: 'ask' | 'ring' | 'profile' | 'brain' | 'legal' | 'bots' } | { kind: 'hud' } | { kind: 'settings'; page: keyof typeof settingsPages };
function readPage(): Page {
  const hash = location.hash.slice(1);
  if (hash === 'ask' || hash === 'ring' || hash === 'profile' || hash === 'legal') return { kind: hash };
  // House is out of the UI for now (owner, November 24, 2026: "js remove house for now"); an old #house link lands on Home.
  if (hash === 'house') return { kind: 'hud' };
  // Bots (November 23, 2026): #bots, or #bots/<id> to open one bot's chat.
  if (hash === 'bots' || hash.startsWith('bots/')) return { kind: 'bots' };
  // The Brain (November 16, 2026): #brain, or #brain/<note> to open one note.
  if (hash === 'brain' || hash.startsWith('brain/')) return { kind: 'brain' };
  // #connections/<id> opens one app's sheet; a QR code from the Mac lands the phone there.
  if (hash.startsWith('connections/')) return { kind: 'settings', page: 'connections' };
  if (hash === 'settings') return { kind: 'settings', page: 'look' };
  if (Object.hasOwn(settingsPages, hash)) return { kind: 'settings', page: hash as keyof typeof settingsPages };
  return { kind: 'hud' };
}


const readAppearance = (): Appearance => { try { const v = localStorage.getItem('taurus-appearance'); return v === 'light' || v === 'auto' ? v : 'dark'; } catch { return 'dark'; } };

// Prefs from a server older than the profile and background fields get the defaults.
const filled = (p: Prefs): Prefs => ({ ...p, profile: { ...offline.profile, ...p.profile }, background: { ...offline.background, ...p.background }, hud: p.hud ?? hudDefaults() });

// Used only when the server can't be reached, so the page still shows the day.
const offline: Prefs = { tint: 'graphite', ambient: true, taurus: true, todos: [], people: [], hud: hudDefaults(),
  profile: { name: '', tone: 'witty', greet: true, large: false }, background: { kind: 'field', color: '#14161B', dim: 0, blur: 0, daylight: true }, boards: [{ id: 'home', name: 'Home', widgets: [
  { id: 'brief', type: 'brief', size: 'wide' }, { id: 'focus', type: 'focus', size: 'medium' }, { id: 'needs', type: 'needs', size: 'tall' },
  { id: 'schedule', type: 'schedule', size: 'tall' }, { id: 'health', type: 'health', size: 'medium' }, { id: 'inbox', type: 'inbox', size: 'small' }, { id: 'numbers', type: 'numbers', size: 'wide' },
] }] };

// Use the server's source flags so placeholders never appear as real activity.
function withoutSamples(data: Dashboard): Dashboard {
  const { sections } = data;
  return {
    ...data,
    needs: sections.needs.live ? data.needs : [],
    schedule: sections.schedule.live ? data.schedule : [],
    inbox: sections.inbox.live ? data.inbox : [],
    mail: sections.inbox.live ? data.mail : [],
    body: sections.body.live ? data.body : { sources: [] },
    numbers: sections.numbers.live ? data.numbers : [],
  };
}

export default function App() {
  const [started, setStarted] = useState(wasOnboarded);
  if (!started) return <Onboarding onDone={() => {
    try { localStorage.setItem(ONBOARDED_KEY, '1'); } catch { /* the workspace still opens for this visit */ }
    setStarted(true);
  }} />;
  return <Workspace />;
}

function Workspace() {
  const [page, setPage] = useState<Page>(readPage);
  const [appearance, setAppearance] = useState<Appearance>(readAppearance);
  const uiVersion: UiVersion = 'v2';
  const [railExpanded, setRailExpanded] = useState(() => {
    try { return localStorage.getItem('taurus-rail-expanded') === 'true'; }
    catch { return false; }
  });
  const [palette, setPalette] = useState<Palette>(readPalette);
  const [data, setData] = useState<Dashboard | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const visibleData = useMemo(() => data ? withoutSamples(data) : null, [data]);
  const [prefs, setPrefsState] = useState<Prefs | null>(null);
  const [saveError, setSaveError] = useState('');
  const [error, setError] = useState('');
  // True when the server didn't answer at all, as opposed to answering with an error.
  const [unreachable, setUnreachable] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // The conversation itself lives in chat.ts; the app reads only which action cards it holds.
  const proposalIds = useChatProposalIds();
  const [pending, setPending] = useState(false);
  const [askError, setAskError] = useState('');
  const [provider, setProvider] = useState('');
  const { ring, listening, clear, proposals, waiting, update } = useRing();
  const dirty = useRef(false);
  // Prefs are asked for once at a time: 'asking' while a request is out, 'loaded' once one arrived.
  const prefsAsked = useRef<'no' | 'asking' | 'loaded'>('no');
  const [voiceSettings, setVoiceState] = useState<VoiceSettings>(readVoice);
  const setVoiceSettings = useCallback((v: VoiceSettings) => { setVoiceState(v); saveVoice(v); }, []);
  const [tabsOpen, setTabsOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  // The panel reopens where you left it on a big screen; on a phone it would cover everything, so it starts closed.
  const [dock, setDockState] = useState<DockTab | null>(() => { if (innerWidth <= 700) return null; try { const v = localStorage.getItem('taurus-dock'); return v === 'browser' || v === 'activity' ? v : null; } catch { return null; } });
  const setDock = useCallback((t: DockTab | null) => { setDockState(t); try { if (t) localStorage.setItem('taurus-dock', t); else localStorage.removeItem('taurus-dock'); } catch { /* storage blocked: the panel stays for this visit */ } }, []);
  const activity = useActivity();
  const browser = useBrowser();
  // Taurus windows (November 4, 2026): what Taurus just did, popped up on the board.
  const windows = useOxWindows();
  // What you last asked, typed or out loud, so Taurus's window on Home can turn into the weather, a countdown or your recovery.
  const [asked, setAsked] = useState<Asked | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const onHome = page.kind === 'hud';
  const tick = useTick(5000, onHome);
  const picked = onHome ? pickCenter(windows.wins, asked, visibleData, tick, dismissed) : null;
  const [center, setCenter] = useState(picked);
  if (!sameCenter(center, picked)) setCenter(picked);
  const { drop } = windows;
  const closeWin = useCallback((id: string) => { drop(id); api.closeWindow(id).catch(() => undefined); }, [drop]);
  const music = useCallback((what: string) => { api.musicControl(what).catch(() => undefined); }, []);
  // When Taurus starts browsing, the Browser opens so you watch him do it.
  const shownBrowse = useRef(0);
  useEffect(() => {
    const last = activity.at(-1);
    if (last && last.kind === 'browser' && last.by === 'taurus' && last.state === 'running' && last.id > shownBrowse.current) { shownBrowse.current = last.id; setDock('browser'); }
  }, [activity, setDock]);

  useEffect(() => {
    const change = () => { setPage(readPage()); setTabsOpen(false); requestAnimationFrame(() => { document.getElementById('main')?.focus({ preventScroll: true }); window.scrollTo(0, 0); document.getElementById('root')?.scrollTo(0, 0); }); };
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  useLayoutEffect(() => {
    document.documentElement.dataset.ui = uiVersion;
  }, [uiVersion]);
  useLayoutEffect(() => {
    document.documentElement.dataset.rail = railExpanded ? 'expanded' : 'compact';
    try { localStorage.setItem('taurus-rail-expanded', String(railExpanded)); } catch { /* the choice still applies for this visit */ }
  }, [railExpanded]);
  // The colours (Settings, Personalize, Colours), kept on this device like Light and Dark.
  useEffect(() => {
    if (palette === 'slate') delete document.documentElement.dataset.palette; else document.documentElement.dataset.palette = palette;
    try { localStorage.setItem('taurus-palette', palette); } catch { /* storage blocked: the colours still apply for this visit */ }
  }, [palette]);
  useEffect(() => {
    if (appearance === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = appearance;
    try { localStorage.setItem('taurus-appearance', appearance); } catch { /* storage blocked: appearance still applies for this visit */ }
  }, [appearance]);
  useEffect(() => {
    document.documentElement.dataset.tint = prefs?.tint ?? 'graphite';
    document.documentElement.dataset.ambient = String(prefs?.ambient ?? true);
    document.documentElement.dataset.large = String(prefs?.profile?.large ?? false);
  }, [prefs?.tint, prefs?.ambient, prefs?.profile?.large]);
  // Resting (owner, November 18, 2026: Taurus open in the background made the Mac crawl): 20 seconds without the pointer
  // or keys, or the window out of focus, pauses the slow background motion where it is; any touch brings it back.
  useEffect(() => {
    const root = document.documentElement;
    let timer = 0;
    const rest = () => { root.dataset.resting = 'true'; };
    const wake = () => {
      if (root.dataset.resting) delete root.dataset.resting;
      window.clearTimeout(timer);
      timer = window.setTimeout(rest, 20_000);
    };
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focus'] as const;
    for (const e of events) window.addEventListener(e, wake, { passive: true });
    window.addEventListener('blur', rest);
    wake();
    return () => { window.clearTimeout(timer); for (const e of events) window.removeEventListener(e, wake); window.removeEventListener('blur', rest); };
  }, []);
  // The light follows the time of day: warm at dawn and dusk, cool at night.
  const part = prefs?.background?.daylight === false ? '' : daypart(new Date(now).getHours());
  useEffect(() => { if (part) document.documentElement.dataset.daypart = part; else delete document.documentElement.dataset.daypart; }, [part]);
  // On the phone, a swipe in from the left edge opens the tabs; a swipe back closes them.
  useEffect(() => {
    let start: { x: number; y: number } | null = null;
    const down = (e: TouchEvent) => { const t = e.touches[0]; start = innerWidth <= 700 && (t.clientX < 24 || tabsOpen) ? { x: t.clientX, y: t.clientY } : null; };
    const up = (e: TouchEvent) => {
      if (!start) return;
      const t = e.changedTouches[0], dx = t.clientX - start.x, dy = Math.abs(t.clientY - start.y);
      if (dy < 60 && dx > 60 && !tabsOpen) setTabsOpen(true);
      if (dy < 60 && dx < -60 && tabsOpen) setTabsOpen(false);
      start = null;
    };
    window.addEventListener('touchstart', down, { passive: true });
    window.addEventListener('touchend', up, { passive: true });
    return () => { window.removeEventListener('touchstart', down); window.removeEventListener('touchend', up); };
  }, [tabsOpen]);
  useEffect(() => { if (!tabsOpen) return; const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setTabsOpen(false); }; window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc); }, [tabsOpen]);
  // Browsers only allow sound after a tap, so the first tap anywhere arms the alarm.
  useEffect(() => { const arm = () => { armAlarm(); unlockAudio(); }; window.addEventListener('pointerdown', arm, { once: true }); return () => window.removeEventListener('pointerdown', arm); }, []);

  // At startup, and again after the dashboard answers if the first try failed. Never two requests at once: the
  // dashboard used to answer first sometimes and fetch them a second time. offlineIfFailed: show the defaults meanwhile.
  const loadPrefs = useCallback((offlineIfFailed: boolean) => {
    if (prefsAsked.current !== 'no') return;
    prefsAsked.current = 'asking';
    api.prefs().then(p => { prefsAsked.current = 'loaded'; setPrefsState(filled(p)); })
      .catch(() => { prefsAsked.current = 'no'; if (offlineIfFailed) setPrefsState(offline); });
  }, []);
  const load = useCallback((refresh = false) => api.dashboard(refresh)
    .then(d => { setData(d); setError(''); setUnreachable(false); loadPrefs(false); })
    .catch(e => { setError(e.message); setUnreachable(e instanceof ApiError && e.status === 0); }), [loadPrefs]);
  useEffect(() => { if (!unreachable) return; const retry = window.setInterval(() => void load(), 10_000); return () => window.clearInterval(retry); }, [unreachable, load]);
  useEffect(() => {
    void load();
    loadPrefs(true);
    const loadHistory = () => api.history().then(setHistory).catch(() => undefined);
    void loadHistory();
    const poll = window.setInterval(() => { setNow(Date.now()); void load(); }, 30_000);
    const slow = window.setInterval(loadHistory, 600_000);
    const focus = () => { setNow(Date.now()); void load(); };
    window.addEventListener('focus', focus);
    return () => { window.clearInterval(poll); window.clearInterval(slow); window.removeEventListener('focus', focus); };
  }, [load, loadPrefs]);
  useEffect(() => { if (page.kind === 'ask' || (page.kind === 'settings' && page.page === 'phone')) api.phone().then(p => setProvider(p.ai ?? '')).catch(() => undefined); }, [page]);

  // Every change to tabs, widgets, to-dos or people is saved half a second after the last edit.
  const setPrefs = useCallback((update: (p: Prefs) => Prefs) => { dirty.current = true; setPrefsState(p => p && update(p)); }, []);
  useEffect(() => {
    if (!prefs || !dirty.current) return;
    const timer = window.setTimeout(() => { dirty.current = false; api.savePrefs(prefs).then(() => setSaveError('')).catch(e => setSaveError(`Not saved: ${e.message}`)); }, 500);
    return () => window.clearTimeout(timer);
  }, [prefs]);

  useEffect(() => {
    const title = page.kind === 'ask' ? 'Ask' : page.kind === 'profile' ? 'Profile' : page.kind === 'brain' ? 'Brain' : page.kind === 'legal' ? 'Legal' : page.kind === 'bots' ? 'Bots' : page.kind === 'hud' ? 'Home' : page.kind === 'settings' ? settingsPages[page.page] : '';
    document.title = title ? `${title} · Taurus` : 'Taurus';
  }, [page]);

  // A camera frame goes with this one question only; the conversation keeps just a note that it was there.
  // Asked from the chat bar, a person or a card, the answer opens above the chat bar and you stay where you are.
  // ask stays the same function for the whole visit, so nothing that is handed it re-renders for it; the page it was
  // asked from comes from a ref.
  const pageKind = useRef(page.kind);
  useEffect(() => { pageKind.current = page.kind; }, [page.kind]);
  const ask = useCallback(async (question: string, frame?: string, extras?: Extras) => {
    // On Hud, Taurus answers in his own place; the chat panel opens everywhere else.
    if (pageKind.current !== 'ask') setChatOpen(true);
    setAsked({ text: question, at: Date.now() });
    const next: ChatTurn[] = [...chatTurns(), { role: 'user', text: question, looked: Boolean(frame), attached: extras?.names, screen: extras?.screen, preview: extras?.preview }];
    setChatTurns(next); setPending(true); setAskError('');
    // Streamed (November 16, 2026): Taurus's words show as they are written, at most once a frame.
    let live = '';
    const paint = oncePerFrame(() => setChatTurns([...next, { role: 'assistant', text: live }]));
    try {
      const answer = await api.askStream(next, { image: frame ?? extras?.image, files: extras?.files, via: 'ask' }, {
        text: d => { live += d; paint.soon(); },
        reset: () => { live = ''; paint.cancel(); setChatTurns(next); },
      });
      paint.cancel();
      (answer.proposals ?? []).forEach(update);
      setChatTurns([...next, { role: 'assistant', text: answer.text, proposals: (answer.proposals ?? []).map(p => p.id) }]); if (answer.provider) setProvider(answer.provider);
    }
    catch (e) { paint.flush(); setAskError((e as Error).message); }
    finally { setPending(false); }
  }, [update]);
  const clearChat = useCallback(() => { setChatTurns([]); setAskError(''); }, []);
  // Questions asked out loud join the same conversation as Ask, so "Open in Ask" carries on from there.
  const askAloud = useCallback(async (question: string) => {
    setAsked({ text: question, at: Date.now() });
    const next: ChatTurn[] = [...chatTurns(), { role: 'user', text: question }];
    setChatTurns(next); setAskError('');
    let live = '';
    const paint = oncePerFrame(() => setChatTurns([...next, { role: 'assistant', text: live }]));
    try {
      const answer = await api.askStream(next, { via: 'talk' }, {
        text: d => { live += d; paint.soon(); },
        reset: () => { live = ''; paint.cancel(); setChatTurns(next); },
      });
      paint.cancel();
      (answer.proposals ?? []).forEach(update);
      setChatTurns([...next, { role: 'assistant', text: answer.text, proposals: (answer.proposals ?? []).map(p => p.id) }]); if (answer.provider) setProvider(answer.provider);
      return answer.text;
    } catch (e) { paint.flush(); setAskError((e as Error).message); throw e; }
  }, [update]);
  const voice = useVoice(voiceSettings, askAloud);
  // Every bot's history (Taurus, his browser, each swarm helper), kept while Taurus is open, for the Deck and the Bots page.
  // It reads the conversation and the swarm itself (bots.ts), so the app doesn't re-render for them.
  useBotRecorder(activity, browser, now);

  const setLanguage = useCallback((code: string) => setPrefs(p => ({ ...p, profile: { ...p.profile, language: code === 'en' ? undefined : code } })), [setPrefs]);
  useEffect(() => { document.documentElement.lang = prefs?.profile?.language ?? 'en'; }, [prefs?.profile?.language]);
  const ctx = useMemo(() => ({ data: visibleData, history: history?.sample ? null : history, liveOnly: true, prefs: prefs ?? offline, setPrefs, now, onAsk: ask }), [visibleData, history, prefs, setPrefs, now, ask]);
  // Stable handlers and lists for the memoized pieces above.
  const toggleRail = useCallback(() => setRailExpanded(expanded => !expanded), []);
  const closeTabs = useCallback(() => setTabsOpen(false), []);
  const toggleTabs = useCallback(() => setTabsOpen(o => !o), []);
  const onBack = useCallback((key: string) => setDismissed(d => new Set(d).add(key)), []);
  const doing = useMemo(() => nowDoing({ entries: activity, browser, wins: windows.wins, now, setDock, music }), [activity, browser, windows.wins, now, setDock, music]);
  // No little Taurus walking around inside the app, on any page (owner, November 23, 2026: "the mini taurus should never
  // show up inside the app dashboard, NEVER"). Voice shows as a plain strip above the chat bar instead (VoiceStrip);
  // on Home the Deck shows it in Taurus's own window.
  const showVoice = page.kind !== 'hud' && voice.view.phase !== 'idle';
  const background = (prefs ?? offline).background ?? offline.background;
  const tint = prefs?.tint ?? 'graphite';
  if (unreachable && page.kind !== 'ring') return <>
    <Backdrop background={background} tint={tint} />
    <Unreachable onRetry={() => load()} />
    {ring && <RingScreen ring={ring} onDone={clear} waiting={waiting} onUpdate={update} />}
  </>;
  // Cards already shown in the Ask conversation don't repeat in the tray.
  const inline = page.kind === 'ask' || chatOpen ? proposalIds : none;
  const profile = (prefs ?? offline).profile ?? offline.profile;
  if (page.kind === 'ring') return <>
    <Standby data={visibleData} listening={listening} now={now} waiting={waiting} onUpdate={update} />
    {ring && <RingScreen ring={ring} onDone={clear} waiting={waiting} onUpdate={update} />}
  </>;
  return <>
    {page.kind !== 'hud' && <Backdrop background={background} tint={tint} />}
    <a className="skip-link" href="#main" onClick={e => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
    <div className={`shell ${dock ? 'with-dock' : ''} ${tabsOpen ? 'tabs-open' : ''}`}>
      <Rail expanded={railExpanded} onToggleExpand={toggleRail} page={page.kind} dock={dock} setDock={setDock} open={tabsOpen} onClose={closeTabs}
        doing={doing} />
      <div className="stage">
        <TopBar profile={profile} now={now} line={dayLine(visibleData, now, true)} onTabs={toggleTabs} tabsOpen={tabsOpen} onLanguage={setLanguage} />
        {(error || saveError) && <p className="banner-problem" role="status">{[error, saveError].filter(Boolean).join(' ')}</p>}
        {page.kind === 'brain' && <BrainPage onAsk={ask} />}
        {page.kind === 'legal' && <LegalPage />}
        {page.kind === 'bots' && <BotsPage onAsk={q => void ask(q)} pending={pending} />}
        {page.kind === 'profile' && prefs && <ProfilePage prefs={prefs} setPrefs={setPrefs} />}
        {/* Home (November 22, 2026): the Deck's route stays #hud for saved links. */}
        {page.kind === 'hud' && <Deck uiVersion={uiVersion} ctx={ctx} voice={voice} profile={profile} log={activity} appearance={appearance} setAppearance={setAppearance} onLanguage={setLanguage}
          center={center} closeWin={closeWin} onBack={onBack} />}
        {page.kind === 'ask' && <Ask pending={pending} error={askError} provider={provider} proposals={proposals} onUpdate={update} onAsk={ask} onClear={clearChat} />}
        {page.kind === 'settings' && <div className="settings-layout">
          <SettingsNav page={page.page} />
          <div className="settings-body">
          {page.page === 'look' && prefs && <Look uiVersion={uiVersion} prefs={prefs} setPrefs={setPrefs} appearance={appearance} setAppearance={setAppearance} palette={palette} setPalette={setPalette} voice={voiceSettings} setVoice={setVoiceSettings} />}
          {page.page === 'connections' && <Connections />}
          {page.page === 'ai' && <AI />}
          {page.page === 'skills' && <Skills />}
          {page.page === 'schedule' && <Schedule />}
          {page.page === 'scans' && <Scans />}
          {page.page === 'phone' && <Phone />}
          {page.page === 'notch' && <NotchPage />}
          {page.page === 'actions' && <Actions onChange={update} />}
          </div>
        </div>}
      </div>
      {dock && <Dock tab={dock} setTab={setDock} onClose={() => setDock(null)} entries={activity} browser={browser} />}
    </div>
    <ChatBar uiVersion={uiVersion} pending={pending} error={askError} proposals={proposals} onUpdate={update} onAsk={ask} onClear={clearChat}
      voice={voice} open={chatOpen} setOpen={setChatOpen} onAskPage={page.kind === 'ask'} />
    {!ring && <ApprovalTray waiting={waiting} hide={inline} onChange={update} />}
    {!ring && <TaurusWindows {...windows} liveOnly hide={center && 'win' in center ? center.win : undefined} />}
    {!ring && <Swarm />}
    {ring && <RingScreen ring={ring} onDone={clear} waiting={waiting} onUpdate={update} />}
    {!ring && showVoice && <VoiceStrip voice={voice.view} />}
  </>;
}
