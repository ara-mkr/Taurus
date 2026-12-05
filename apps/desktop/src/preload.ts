import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

declare const __TAURUS_VERSION__: string;

// The page learns only that it runs inside the desktop app. Nothing here can touch files or the shell.
// Since November 5, 2026 it also hears which way your other screens lie when "Helpers on every screen" is on, so the
// swarm's cursors leave the dashboard towards them. Directions only; nothing about what is on those screens.
type Away = { dx: number; dy: number }[];
contextBridge.exposeInMainWorld('taurusDesktop', Object.freeze({
  platform: process.platform, version: __TAURUS_VERSION__,
  onSwarmScreens(cb: (away: Away) => void) {
    const listener = (_event: IpcRendererEvent, away: Away) => cb(away);
    ipcRenderer.on('swarm-screens', listener);
    void ipcRenderer.invoke('swarm-screens').then(cb).catch(() => undefined);
    return () => { ipcRenderer.removeListener('swarm-screens', listener); };
  },
  // Taurus anywhere (November 16, 2026): with "Hey Taurus" or the double clap switched on, keep hearing while this window is
  // hidden or behind other apps, so Taurus can come to the app in front. Only on or off; no sound or words go this way.
  keepHearing(on: boolean) { ipcRenderer.send('taurus-anywhere:hearing', on === true); },
  // The × on Taurus's pill (November 24, 2026): the main process says "hush"; the page stops listening and talking.
  // A double clap that stops Taurus (November 24, 2026): the pill under the notch goes too.
  stopped() { ipcRenderer.send('taurus-anywhere:stopped'); },
  // Whole seconds since the last key or mouse anywhere on this Mac (November 24, 2026: "everytime i just type it starts
  // listening"): two keystrokes sound like a double clap, so a "clap" while you type doesn't count. A number only.
  idleSeconds: () => ipcRenderer.invoke('taurus:idle') as Promise<number>,
  onHush(cb: () => void) {
    const listener = () => cb();
    ipcRenderer.on('taurus:hush', listener);
    return () => { ipcRenderer.removeListener('taurus:hush', listener); };
  },
  // Settings > Notch (November 17, 2026): read and change Taurus's notch settings, nothing else.
  notch: Object.freeze({
    get: () => ipcRenderer.invoke('notch:settings'),
    set: (partial: unknown) => ipcRenderer.invoke('notch:settings', partial),
  }),
}));
