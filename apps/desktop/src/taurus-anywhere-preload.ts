import { contextBridge, ipcRenderer } from 'electron';

// Taurus anywhere (November 16, 2026; docs/21-taurus-anywhere.md). The overlay page only listens: it hears what to draw from
// Taurus's main process (summon, the voice phase and its words, where the mouse is, dismiss). It can't send anything,
// open anything or read the screen. Since November 24, 2026 it can also say the pointer is over its × and that the × was
// clicked; the main process decides what that stops.
contextBridge.exposeInMainWorld('taurusAnywhere', Object.freeze({
  on(cb: (message: Record<string, unknown>) => void) { ipcRenderer.on('taurus-anywhere', (_event, message) => cb(message)); },
  // The pill's × (November 24, 2026): the pointer over it (so that one spot takes clicks), and a click on it.
  hover(on: boolean) { ipcRenderer.send('taurus-anywhere:hover', on === true); },
  close() { ipcRenderer.send('taurus-anywhere:close'); },
}));
