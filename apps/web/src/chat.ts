import { useSyncExternalStore } from 'react';
import type { ChatTurn } from './components/Ask';

// The conversation with Taurus (Ask, the panel above the chat bar, and questions asked out loud), kept outside React
// (December 18, 2026, the owner: "make sure all the parts of the taurus app is incredibly snappy"). An answer streams in
// word by word; only what shows the words (the chat bar and Ask, through App's connectors) re-renders for them, not the
// whole app. It lives in this window's memory only and is gone on reload, as before.

let turns: ChatTurn[] = [];
const listeners = new Set<() => void>();

export const chatTurns = () => turns;
export function setChatTurns(next: ChatTurn[]) {
  if (next === turns) return;
  turns = next;
  listeners.forEach(l => l());
}
export function subscribeChat(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const useChatTurns = () => useSyncExternalStore(subscribeChat, chatTurns);

// The actions the conversation proposed, by id. It stays the same array until the ids themselves change, so the app
// (which hides those cards from the tray) doesn't re-render for every streamed word.
let idsFor: ChatTurn[] | null = null;
let ids: string[] = [];
export function chatProposalIds() {
  if (idsFor !== turns) {
    idsFor = turns;
    const next = turns.flatMap(t => t.proposals ?? []);
    if (next.length !== ids.length || next.some((id, i) => id !== ids[i])) ids = next;
  }
  return ids;
}
export const useChatProposalIds = () => useSyncExternalStore(subscribeChat, chatProposalIds);

// Runs `paint` at most once per animation frame, however often `soon` is called: a streamed answer brings a word every
// few milliseconds, and the screen only shows a new picture every 16. A hidden tab runs no frames, so whatever must land
// regardless (the final answer, a reset, an error) goes through `cancel` or `flush` instead of waiting.
export function oncePerFrame(paint: () => void) {
  let frame = 0;
  const run = () => { frame = 0; paint(); };
  return {
    soon() { if (!frame) frame = requestAnimationFrame(run); },
    // What comes next replaces the waiting paint (the final answer, a reset), so drop it.
    cancel() { if (frame) { cancelAnimationFrame(frame); frame = 0; } },
    // Paint now if one is waiting (an error, or a step that must land after the words before it).
    flush() { if (frame) { cancelAnimationFrame(frame); run(); } },
  };
}
