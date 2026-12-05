import { BrowserWindow, globalShortcut, ipcMain, screen, type Rectangle } from 'electron';
import { join } from 'node:path';
import { CHARGE_OUT_MS } from '../../web/src/taurus-face';

// Taurus anywhere (owner, November 16, 2026: "when u say taurus on a random app open on screen the taurus mascot should appear and
// look like its looking at what ur looking at and nods when understood, it should reply fast"; docs/21-taurus-anywhere.md).
//
// When "Hey Taurus" or a double clap opens the microphone while another app is in front, Taurus charges in beside the mouse on
// the screen you're using (since November 24, 2026: a small pill under the notch instead), in a window clicks fall through. His eyes
// follow the mouse. When Taurus accepts the question he nods, thinks, and his answer appears beside him the moment the
// local server has it. He leaves by himself a few seconds after, or on Esc.
//
// It only draws. Everything comes from Taurus's local stream, which the main process already follows: the voice
// events the notch uses ("listening", "thinking", the answer). The page can't send anything or reach the network.
// The mouse position is read here with Electron's screen API and handed over as a point; nothing on screen is read.

const testing = process.env.TAURUS_ANYWHERE_TEST === '1';
// November 24, 2026, the owner: "instead of his big ass taurus mascot showing up in the corner, a lil taurus pill floats
// right under the notch ... and its just sitting there and looks at ur shit answers". The window is a strip hanging from
// the top centre of the screen you're on, just below the menu bar (and the notch); the pill sits at its top and the
// answer opens in a card under it. Clicks still fall through all of it.
// The window starts at the very top of the screen, over the menu bar, so the pill can grow out of the notch and shrink back
// into it; the pill itself sits just under the menu bar (its top is sent to the page as `inset`).
const SIZE = { width: 520, height: 340 };
const GAP = 6;
// Where the pill is drawn inside the window (taurus-anywhere.html): centred, GAP from the top, about this big.
const PILL = { width: 240, height: 36 };
type Phase = 'listening' | 'thinking' | 'answer' | 'error' | 'idle';
interface Options {
  here: string; main: () => BrowserWindow | null;
  // The pill's × (November 24, 2026): whether Taurus is still doing something (helpers or a swarm out), stopping all of
  // that, and telling the dashboard's page to stop listening and talking.
  busy?: () => Promise<boolean>; stop?: () => void; hush?: () => void;
}

export function taurusAnywhere(o: Options) {
  let win: BrowserWindow | null = null;
  let ready: Promise<void> = Promise.resolve();
  let shown = false, leaving: NodeJS.Timeout | undefined, idle: NodeJS.Timeout | undefined, gaze: NodeJS.Timeout | undefined;
  let phase: Phase = 'idle';
  let ownEscape = false;
  let lastPoint = { x: NaN, y: NaN };

  const send = (message: Record<string, unknown>) => { if (win && !win.isDestroyed()) void ready.then(() => win?.webContents.send('taurus-anywhere', message)); };

  function make() {
    const w = new BrowserWindow({
      ...SIZE, transparent: true, frame: false, hasShadow: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      focusable: false, skipTaskbar: true, show: false, backgroundColor: '#00000000', title: 'Taurus', roundedCorners: false,
      // A panel floats over full-screen apps without bringing Taurus's own window forward.
      ...(process.platform === 'darwin' ? { type: 'panel' as const } : {}),
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: false, preload: join(o.here, 'taurus-anywhere-preload.cjs') },
    });
    // Clicks fall through everywhere; the pointer's moves are still passed in so the page can tell when it is over the ×.
    w.setIgnoreMouseEvents(true, { forward: true });
    w.setAlwaysOnTop(true, 'screen-saver');
    w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    // Tests draw him but keep him off the screen of whoever runs them; Electron still captures the page.
    if (testing) w.setOpacity(0);
    ready = new Promise(resolve => w.webContents.once('did-finish-load', () => resolve()));
    void w.loadFile(join(o.here, 'taurus-anywhere.html'));
    w.on('closed', () => { if (win === w) { win = null; shown = false; } });
    win = w;
    return w;
  }

  // The dashboard on screen means its Taurus is already the one listening (owner, November 23, 2026: "why does the
  // little taurus come from the bottom corner i lit had the dashboard up"). Only "focused" counted before, so a dashboard
  // open beside the app you were typing in still brought him in. Closed to the menu bar, minimised, hidden or on
  // another Space, he comes.
  function taurusInFront() {
    const m = o.main();
    // Only while you're using it (owner, November 24, 2026: with the dashboard open behind other apps "the little pill dont
    // show up"). Behind other apps, hidden or minimised, the pill comes.
    return Boolean(m && !m.isDestroyed() && m.isVisible() && !m.isMinimized() && m.isFocused());
  }

  // The pill comes down from under the notch of the screen the mouse is on, and stays there.
  let displayId = -1, inset = GAP;
  function place(w: BrowserWindow) {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    displayId = display.id;
    const b = display.bounds;
    inset = Math.max(0, display.workArea.y - b.y) + GAP;
    w.setBounds({ x: Math.round(b.x + (b.width - SIZE.width) / 2), y: b.y, ...SIZE });
    send({ kind: 'inset', top: inset });
  }

  function follow() {
    clearInterval(gaze);
    gaze = setInterval(() => {
      if (!win || win.isDestroyed()) return;
      const p = screen.getCursorScreenPoint();
      if (p.x === lastPoint.x && p.y === lastPoint.y) return;
      lastPoint = p;
      const b = win.getBounds();
      send({ kind: 'look', x: p.x - b.x, y: p.y - b.y });
    }, 33);
  }

  function escape(on: boolean) {
    if (testing) return;
    // Helpers in other apps own Esc while one has the mouse; never take it from them.
    if (on && !ownEscape && !globalShortcut.isRegistered('Escape')) ownEscape = globalShortcut.register('Escape', () => dismiss());
    if (!on && ownEscape) { globalShortcut.unregister('Escape'); ownEscape = false; }
  }

  function summon() {
    clearTimeout(leaving);
    const w = win && !win.isDestroyed() ? win : make();
    // Already here: he only moves if you've gone to another screen.
    if (shown) { if (screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id !== displayId) place(w); return; }
    shown = true;
    place(w);
    lastPoint = { x: NaN, y: NaN };
    send({ kind: 'summon' });
    // Placed again once showing: macOS can put a hidden window back on the screen it was made on.
    void ready.then(() => { if (shown && !w.isDestroyed()) { const b = w.getBounds(); w.showInactive(); w.setBounds(b); } });
    follow();
    escape(true);
  }

  function dismiss() {
    clearTimeout(idle);
    if (!shown) return;
    shown = false; phase = 'idle';
    clearInterval(gaze);
    escape(false);
    send({ kind: 'dismiss' });
    clearTimeout(leaving);
    leaving = setTimeout(() => {
      if (shown || !win || win.isDestroyed()) return;
      win.hide();
      // Gone for two minutes: his window is closed, so its renderer's memory goes back to the Mac.
      const w = win;
      leaving = setTimeout(() => { if (!shown && win === w && !w.isDestroyed()) { w.destroy(); win = null; } }, 120_000);
    }, CHARGE_OUT_MS + 260);
  }

  // He goes once nothing more is coming: soon after an empty "Hey Taurus", later after an answer, by its length.
  const leaveIn = (ms: number) => { clearTimeout(idle); idle = setTimeout(dismiss, ms); };

  // Only the desktop window's own page may ask to keep hearing while Taurus is hidden or behind other apps, and only
  // while "Hey Taurus" or the double clap is switched on there. Electron keeps a page "visible" (its timers, the clap's
  // loudness checks, the wake word) while background throttling is off.
  ipcMain.on('taurus-anywhere:hearing', (e, on: unknown) => {
    const m = o.main();
    if (!m || m.isDestroyed() || e.sender.id !== m.webContents.id) return;
    m.webContents.setBackgroundThrottling(on !== true);
  });

  // The dashboard's page stopped him (a double clap while he listened, thought or talked): the pill goes at once.
  ipcMain.on('taurus-anywhere:stopped', e => {
    const m = o.main();
    if (!m || m.isDestroyed() || e.sender.id !== m.webContents.id) return;
    dismiss();
  });
  // The ×: only it takes clicks, and only while the pointer is over it.
  ipcMain.on('taurus-anywhere:hover', (e, on: unknown) => {
    if (!win || win.isDestroyed() || e.sender.id !== win.webContents.id) return;
    win.setIgnoreMouseEvents(on !== true, { forward: true });
  });
  // Doing nothing (listening, answering, talking): it closes at once and he goes quiet. Still working on something
  // (thinking, helpers in your apps, a swarm out): a heads-up first, and a second tap within five seconds stops it all.
  let warned = 0;
  ipcMain.on('taurus-anywhere:close', e => {
    if (!win || win.isDestroyed() || e.sender.id !== win.webContents.id || !shown) return;
    void (async () => {
      const working = phase === 'thinking' || (await o.busy?.().catch(() => false)) === true;
      if (working && Date.now() - warned > 5_000) {
        warned = Date.now();
        send({ kind: 'warn' });
        leaveIn(90_000);
        return;
      }
      warned = 0;
      if (working) o.stop?.();
      o.hush?.();
      win?.setIgnoreMouseEvents(true, { forward: true });
      dismiss();
    })();
  });

  const api = {
    get shown() { return shown; },
    get phase() { return phase; },
    // Where the pill is on screen while it shows, so the cursors of helpers at work come out from under it.
    rect(): Rectangle | undefined {
      if (!shown || !win || win.isDestroyed()) return undefined;
      const b = win.getBounds();
      return { x: Math.round(b.x + (b.width - PILL.width) / 2), y: b.y + inset, width: PILL.width, height: PILL.height };
    },
    event(name: string, data: unknown) {
      if (name !== 'voice') return;
      const d = (data ?? {}) as { phase?: string; said?: unknown; text?: unknown; bot?: { name?: unknown; colour?: unknown; horn?: unknown; eyes?: unknown } };
      const next = d.phase as Phase;
      if (!['listening', 'thinking', 'answer', 'error', 'idle'].includes(next)) return;
      const said = typeof d.said === 'string' ? d.said.slice(0, 200) : '';
      const text = typeof d.text === 'string' ? d.text.slice(0, 600) : '';
      // One of the owner's bots called by name ("hey Jade", November 24, 2026): the pill wears its face and colour.
      const b = d.bot;
      const bot = b && typeof b.name === 'string' && typeof b.colour === 'string' && /^#[\da-f]{6}$/i.test(b.colour)
        ? { name: b.name.slice(0, 40), colour: b.colour, horn: Number(b.horn) || 0, eyes: Number(b.eyes) || 0 } : null;
      if (next === 'listening') {
        if (!shown && taurusInFront()) return;
        summon();
        phase = 'listening';
        send({ kind: 'phase', phase, said, text, bot });
        // An open microphone closes on its own after 12 s; he stays a little past that, counted from when he's on screen.
        void ready.then(() => { if (shown && phase === 'listening') leaveIn(16_000); });
        return;
      }
      // Questions typed into the notch or the dashboard don't summon him; they only move him on once he's here.
      if (!shown) return;
      if (next === 'idle') {
        // The microphone closing after a question leaves him thinking or answering.
        if (phase === 'listening') leaveIn(1_400);
        return;
      }
      phase = next;
      send({ kind: 'phase', phase, said, text, bot });
      if (next === 'thinking') leaveIn(90_000);
      else leaveIn(Math.min(18_000, 5_000 + text.length * 45));
    },
    dismiss,
    closeAll() { clearInterval(gaze); clearTimeout(idle); clearTimeout(leaving); escape(false); if (win && !win.isDestroyed()) win.destroy(); win = null; shown = false; },
  };
  // Made the first time he is called, not at start: a hidden page held its own renderer (about 90 MB) for nothing.
  if (testing) setTimeout(() => { if (!win) make(); }, 3_000);
  // Main-process only, for tests/taurus-anywhere.spec.ts; the pages can't reach it.
  if (testing) Object.assign(globalThis, { taurusAnywhere: api });
  return api;
}
export type TaurusAnywhere = ReturnType<typeof taurusAnywhere>;
