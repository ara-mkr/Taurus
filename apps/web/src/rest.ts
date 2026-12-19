import { useSyncExternalStore } from 'react';

// When nobody is looking (December 18, 2026, the owner: "make sure all the parts of the taurus app is incredibly snappy").
// App.tsx sets <html data-resting> after 20 seconds without the pointer or keys, or when the window loses focus; a hidden
// tab counts too. Loops (ticks, canvases, simulations) read this to stop drawing, and start again on the first touch.

const root = () => document.documentElement;
export const isResting = () => typeof document !== 'undefined' && (document.hidden || root().hasAttribute('data-resting'));
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const listeners = new Set<(resting: boolean) => void>();
let last = false;
let stopWatching: (() => void) | null = null;
function check() {
  const next = isResting();
  if (next === last) return;
  last = next;
  listeners.forEach(l => l(next));
}
function watch() {
  last = isResting();
  const observer = new MutationObserver(check);
  observer.observe(root(), { attributes: true, attributeFilter: ['data-resting'] });
  document.addEventListener('visibilitychange', check);
  stopWatching = () => { observer.disconnect(); document.removeEventListener('visibilitychange', check); stopWatching = null; };
}

// Calls back with true when the page starts resting and false when it wakes. Returns the unsubscribe.
export function onRest(listener: (resting: boolean) => void): () => void {
  if (typeof document === 'undefined') return () => undefined;
  if (!stopWatching) watch();
  listeners.add(listener);
  return () => { listeners.delete(listener); if (!listeners.size) stopWatching?.(); };
}

const subscribe = (cb: () => void) => onRest(cb);
// True while the page rests (or the tab is hidden): pass it to a tick as `on && !resting`.
export const useResting = () => useSyncExternalStore(subscribe, isResting, () => false);
