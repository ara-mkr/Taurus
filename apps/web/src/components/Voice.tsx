import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { MeterIcon } from './PixelIcon';
import { say, hush, hushedAt, stopSpeaking } from '../speech';
import { useDoubleClap } from '../clap';
import { LocalRecognition, warmEars } from '../hearing';
import { botNames, profileOf, tellBot } from '../bots';

// Talking to Taurus. Authorized by the owner on October 31, 2026 (docs/decision-log.md): the browser's own speech
// recognition, which sends audio to Google in Chrome and to Apple in Safari. Taurus records and stores nothing;
// transcripts live only in memory, like the Ask turns. In the desktop app (November 7, 2026) the words come from
// Moonshine on this Mac instead (../hearing.ts), because the desktop window's Chromium has no speech service.

interface Alternative { transcript: string }
interface Result { isFinal: boolean; length: number; [i: number]: Alternative }
interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<Result> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type RecognitionClass = new () => Recognition;
const engine = (): RecognitionClass | undefined => { if (inDesktop()) return LocalRecognition; const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass }; return w.SpeechRecognition ?? w.webkitSpeechRecognition; };
export const canListen = () => typeof window !== 'undefined' && Boolean(engine());

export interface VoiceSettings { wake: boolean; speak: boolean; clap?: boolean }
const key = 'taurus-voice';
export function readVoice(): VoiceSettings {
  // In the desktop app "Hey Taurus", the double clap and spoken answers start on (owner, November 23, 2026: "it should
  // reply and be listening for this and reply back with a voice"); hearing there stays on this Mac (../hearing.ts).
  // Anything switched off in Settings stays off. In a browser or on the phone they still start off.
  const on = inDesktop();
  try { const v = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<VoiceSettings>; return { wake: v.wake ?? on, speak: v.speak ?? on, clap: v.clap ?? on }; } catch { return { wake: on, speak: on, clap: on }; }
}
export function saveVoice(v: VoiceSettings) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage blocked: the setting lasts this visit */ } }

// "Hey Taurus", "Yo Taurus", "Hi Taurus", "Hello Taurus", "Okay Taurus", "Taurus", "Taurus" and the usual mishearings, only at the start of
// a phrase (owner, November 6, 2026: "say like yo taurus, hi taurus, TAURUS, taurus, anything like that not just hey taurus").
// Returns what was said after the wake word, or null when the phrase did not start with one.
// Run-together forms from Moonshine on the Mac (November 7, 2026) too: "Yoox", "I taurus", "Iox", "Yo-Taurus". The name always
// has "taurus" in it (owner, November 19, 2026: "only come when ... i call his name which is anything with taurus in it"), so
// sound-alikes such as "box", "ax" and "Ochs", which noise and other talk turn into, no longer wake him.
// Renamed to Taurus (November 19, 2026). Speech engines also write it as torus, tauris, taurous, tarus, toros or
// torres; those count only at the very start of a phrase, like the name itself.
// Moonshine on the Mac also runs them together ("Heytaurus", "Yotaurus"), so those count too.
const wakeWord = /^(?:(?:hey|hi|hiya|hello|yo|ayo|ay|aye|oi|okay|ok|sup|what'?s up|i)[\s,]+(?:there[\s,]+)?|(?:hey|hi|yo|i)(?=t(?:au|o|a)r))?(?:taurus|torus|tauris|taurous|tarus|toros|torres)(?:'s)?(?:\s*bot)?(?![a-z])[\s,.!?]*/;
const hellos = ['Hey.', 'Yo.', 'Talk to me.', 'What’s up?', 'Here. Go.'];
const words = (t: string) => t.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
const sameWords = (a: string, b: string) => { const x = words(a), y = words(b); return Boolean(x) && (x === y || y.includes(x)); };

export function afterWake(phrase: string): string | null {
  const said = phrase.trim().toLowerCase().replace(/[“”"]/g, '').replace(/-/g, ' ').replace(/^[^a-z]+/, '');
  const m = said.match(wakeWord);
  return m ? said.slice(m[0].length).trim() : soundsLikeWake(said);
}

// Your bots answer to their names too (owner, November 24, 2026: "if i say like hey jade and jade is an actual bot i have
// ... it should also listen for hey "botname" yo "botname" any address to the botname"). "Hey Jade", "Yo Jade, …" or
// "Jade, …" wakes Jade instead of Taurus: a greeting before the name, or a comma or stop after it, or the name alone, so
// a name that is also a word ("jade is green") said mid-talk doesn't. Names are matched as whole words, any case.
const botGreeting = '(?:hey|hi|hiya|hello|yo|ayo|ay|aye|oi|okay|ok|sup|what\'?s up)';
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export interface Wake { rest: string; bot: string | null }
export function wakeFor(phrase: string): Wake | null {
  const said = phrase.trim().toLowerCase().replace(/[“”"]/g, '').replace(/-/g, ' ').replace(/^[^a-z0-9]+/, '');
  // Longest names first, so "Jade Two" wins over "Jade".
  for (const b of botNames().sort((x, y) => y.name.length - x.name.length)) {
    const name = b.name.trim().toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ');
    if (!name || /^(?:taurus|hey|yo|hi|ok|okay)$/.test(name)) continue;
    const m = said.match(new RegExp(`^(${botGreeting}[\\s,]+(?:there[\\s,]+)?)?${escape(name).replace(/ /g, '\\s+')}(?:'s)?(?![a-z0-9])([\\s,.!?]*)`));
    if (!m) continue;
    const rest = said.slice(m[0].length).trim();
    if (m[1] || /[,.!?]/.test(m[2]) || !rest) return { rest, bot: b.id };
  }
  const rest = afterWake(phrase);
  return rest === null ? null : { rest, bot: null };
}

// Moonshine on the Mac often spells the name by ear (November 23, 2026: "Hey Taurus" came back as "Aetoras"). A first word
// that sounds like it counts when its consonants are t-r-s (taurus, toras, tarus, toros) after an optional run-together
// greeting ("ae", "hey", "yo"), and only when it is clearly a call: a greeting before it, a greeting run into it, a comma
// or stop after it, or nothing else said. So "Tours are great" or "Tears" mid-talk don't wake him.
const greeting = /^(?:hey|hay|hi|hiya|hello|yo|ayo|ay|aye|ae|a|e|eh|oi|oh|okay|ok|hate|eight|i)$/;
const notTheName = new Set(['tours', 'tears', 'tires', 'tries', 'trees', 'terse', 'tiers', 'tarts', 'trays', 'tress', 'traits', 'treats', 'trots', 'turns', 'tortes']);
const skeleton = (w: string) => w.replace(/[aeiouyhw]/g, '');
function nameLike(word: string): { joined: boolean } | null {
  const m = word.match(/^(hey|hay|hi|yo|ayo|ay|ae|ao|a|e|eh|i|oi)?(t[a-z]{3,6})$/);
  if (!m || notTheName.has(m[2]) || skeleton(m[2]) !== 'trs') return null;
  return { joined: Boolean(m[1]) };
}
function soundsLikeWake(said: string): string | null {
  const tokens = [...said.matchAll(/[a-z']+|[,.!?;:]/g)].map(t => ({ text: t[0], end: t.index! + t[0].length }));
  const wordsOnly = tokens.filter(t => /[a-z]/.test(t.text));
  if (!wordsOnly.length) return null;
  let at = 0, called = false;
  if (wordsOnly.length > 1 && greeting.test(wordsOnly[0].text) && nameLike(wordsOnly[1].text)) { at = 1; called = true; }
  const name = nameLike(wordsOnly[at].text);
  if (!name) return null;
  // A guessed spelling on its own ("Tars.") is what noise turns into, so it needs a greeting before it or run into it
  // (November 24, 2026: "any time it hears any noise"). The real spellings still wake him alone, above.
  if (!(called || name.joined)) return null;
  return said.slice(wordsOnly[at].end).replace(/^[\s,.!?;:]+/, '').trim();
}

const problems: Record<string, string> = {
  'not-allowed': 'I can’t hear you: the microphone is blocked for this page. Allow it in the browser’s site settings, then tap Talk.',
  'service-not-allowed': 'This browser won’t let me use its speech service here. Try Chrome or Safari.',
  'audio-capture': 'I can’t find a microphone.',
  'no-speech': 'I didn’t hear anything. Tap Talk and try again.',
  network: 'Speech recognition needs the internet and couldn’t reach it.',
};
const unsupported = 'This browser can’t listen. Voice works in Chrome and Safari.';
// The desktop app's Chromium has no speech service key, so there the words come from this Mac (../hearing.ts).
export function inDesktop() { return typeof window !== 'undefined' && Boolean((window as { taurusDesktop?: unknown }).taurusDesktop); }
// Speech recognition needs a secure page: this Mac (localhost) or HTTPS. A phone on plain Wi-Fi http has neither.
const insecure = 'I can’t listen on this connection. Your phone reaches the Mac over plain Wi-Fi, and browsers only allow the microphone on secure pages. Talk to me on the Mac instead.';

export type VoicePhase = 'idle' | 'listening' | 'thinking' | 'answer' | 'error';
// What Taurus shows in his bubble.
// bot: the id of the bot you called by name ("hey Jade"), while it listens, works and answers; null for Taurus himself.
export interface VoiceView { phase: VoicePhase; text: string; woke: boolean; answered: boolean; browser: boolean; bot: string | null; dismiss: () => void }

export function useVoice(settings: VoiceSettings, onAsk: (question: string) => Promise<string>) {
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [text, setText] = useState('');
  const [woke, setWoke] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [browser, setBrowser] = useState(false);
  const [waking, setWaking] = useState(false);
  const [bot, setBot] = useState<string | null>(null);
  const botRef = useRef<string | null>(null);
  const callBot = useCallback((id: string | null) => { botRef.current = id; setBot(id); }, []);
  const [visible, setVisible] = useState(() => !document.hidden);
  const talking = useRef<Recognition | null>(null);
  const heardRef = useRef('');
  const armed = useRef<{ from: number; timer: number } | null>(null);
  // While the wake word is on, "Talk" arms the recognizer that is already listening instead of starting a second one.
  const wakeArm = useRef<(() => void) | null>(null);
  const phaseRef = useRef(phase);
  const askRef = useRef(onAsk);
  const speakRef = useRef(settings.speak);
  useEffect(() => { phaseRef.current = phase; askRef.current = onAsk; speakRef.current = settings.speak; }, [phase, onAsk, settings.speak]);
  useEffect(() => { const v = () => setVisible(!document.hidden); document.addEventListener('visibilitychange', v); return () => document.removeEventListener('visibilitychange', v); }, []);

  // In the desktop app, with "Hey Taurus" or the double clap on, the window keeps hearing while it is hidden or behind other
  // apps, and Taurus comes to the app in front (November 16, 2026; docs/21-taurus-anywhere.md). Moonshine on this Mac, as before.
  const listensAnywhere = inDesktop() && (settings.wake || settings.clap === true);
  useEffect(() => { (window as { taurusDesktop?: { keepHearing?: (on: boolean) => void } }).taurusDesktop?.keepHearing?.(listensAnywhere); }, [listensAnywhere]);

  // Back to idle, the bot you called hands the stage back to Taurus.
  const show = useCallback((next: VoicePhase, words: string) => { phaseRef.current = next; setPhase(next); setText(words); if (next === 'idle') callBot(null); }, [callBot]);
  // Taurus in the Mac's notch (November 6, 2026) shows him listening while the microphone is open here. Only that it is
  // open or closed goes to the server; the words go only with the question, as before. The server reports thinking
  // and the answer itself.
  // A bot you called by name goes too (its name, colour and face, nothing you said), so the pill wears it.
  const told = useRef('idle');
  useEffect(() => {
    const now = phase === 'listening' ? 'listening' : phase === 'idle' || phase === 'error' ? 'idle' : null;
    const p = now === 'listening' && bot ? profileOf(bot) : undefined;
    const key = `${now}:${p?.id ?? ''}`;
    if (!now || key === told.current) return;
    told.current = key;
    const called = p && { name: p.name, colour: p.colour, horn: p.face.horn, eyes: p.face.eyes };
    void fetch('/api/voice/presence', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'x-taurus': '1' }, body: JSON.stringify({ phase: now, ...(called ? { bot: called } : {}) }) }).catch(() => undefined);
  }, [phase, bot]);
  const fail = useCallback((message: string) => { show('error', message); setAnswered(false); setBrowser(false); }, [show]);
  // The desktop app's own recognizer reports problems in words already.
  const failHere = useCallback((error: string) => {
    if (inDesktop() && error === 'not-allowed') { fail('I can’t hear you: macOS is blocking the microphone. Allow it for Taurus in System Settings, Privacy & Security, Microphone.'); return; }
    fail(problems[error] ?? (inDesktop() ? error : `Listening stopped: ${error}.`));
  }, [fail]);
  const submit = useCallback(async (question: string) => {
    if (!question.trim()) { fail(problems['no-speech']); return; }
    show('thinking', question.trim());
    const asked = Date.now();
    const to = botRef.current;
    try {
      // Called by name, the bot answers instead of Taurus (bots.ts), in its own chat.
      const answer = to ? await tellBot(to, question.trim(), true) ?? 'Still on the last thing. Ask me again when I’m done.' : await askRef.current(question.trim());
      // Closed with the pill's × while he worked: the answer stays on the board but isn't said out loud.
      if (hushedAt() >= asked) { show('idle', ''); return; }
      show('answer', answer); setAnswered(true);
      // Taurus's own voice (November 5, 2026): Kokoro on this Mac, or the browser's best voice when it's off.
      if (speakRef.current) void say(answer);
    } catch (e) { fail((e as Error).message); }
  }, [fail, show]);

  const disarm = useCallback(() => { if (armed.current) { window.clearTimeout(armed.current.timer); armed.current = null; } }, []);
  const dismiss = useCallback(() => {
    const rec = talking.current; talking.current = null; rec?.abort();
    disarm();
    stopSpeaking();
    show('idle', ''); setWoke(false);
  }, [disarm, show]);
  // The × on Taurus's pill under the notch (desktop app): stop listening and talking at once.
  useEffect(() => (window as { taurusDesktop?: { onHush?: (cb: () => void) => () => void } }).taurusDesktop?.onHush?.(() => { hush(); dismiss(); }), [dismiss]);

  // Push-to-talk: one phrase, sent to Ask when it ends.
  const start = useCallback(() => {
    // Talking over Taurus cuts him off.
    stopSpeaking();
    if (wakeArm.current) { wakeArm.current(); return; }
    const Engine = engine();
    if (!window.isSecureContext) { fail(insecure); return; }
    if (!Engine) { fail(unsupported); return; }
    talking.current?.abort();
    const rec = new Engine();
    rec.lang = navigator.language || 'en-US'; rec.continuous = false; rec.interimResults = true;
    let heard = '', failed = false;
    rec.onresult = e => {
      heard = Array.from(e.results).map(r => r[0].transcript).join(' ').trim(); heardRef.current = heard; setText(heard);
      // Send the moment the browser settles on the words, not when it gets round to closing the microphone, which
      // can take a few hundred milliseconds more (November 6, 2026: "open up my notes app ... in like half a second").
      if (e.results[e.results.length - 1]?.isFinal && heard && talking.current === rec && phaseRef.current === 'listening') {
        talking.current = null; rec.stop(); void submit(heard);
      }
    };
    rec.onerror = e => { failed = true; if (e.error !== 'aborted') failHere(e.error); };
    rec.onend = () => { if (talking.current !== rec) return; talking.current = null; if (!failed && phaseRef.current === 'listening') void submit(heard); };
    talking.current = rec; heardRef.current = '';
    show('listening', ''); setWoke(false); setAnswered(false); setBrowser(false); callBot(null);
    try { rec.start(); } catch (e) { talking.current = null; fail((e as Error).message); }
  }, [fail, failHere, show, submit, callBot]);
  const stop = useCallback(() => { if (talking.current) talking.current.stop(); else dismiss(); }, [dismiss]);

  // Two claps or snaps start Talk, like tapping it (November 6, 2026). Same rules as the wake word: switched on in
  // Settings and only while this tab or window is showing.
  // A second double clap disengages (owner, November 24, 2026: "double clapping makes it listen but also disengages it"):
  // while he listens, thinks or talks it stops him, drops what he heard, and the pill under the notch tucks away.
  useDoubleClap(settings.clap === true && visible && Boolean(engine()), useCallback(() => {
    if (phaseRef.current === 'listening' || phaseRef.current === 'thinking' || phaseRef.current === 'answer') {
      hush(); dismiss();
      (window as { taurusDesktop?: { stopped?: () => void } }).taurusDesktop?.stopped?.();
      return;
    }
    start();
  }, [start, dismiss]));

  // Tap to talk (it stops by itself when you pause), or hold it while you speak and let go when you're done.
  const pressed = useRef(0);
  const talkButton = {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      if (phaseRef.current === 'listening') { pressed.current = 0; stop(); } else { pressed.current = Date.now(); start(); }
    },
    onPointerUp: () => { if (pressed.current && Date.now() - pressed.current > 450 && heardRef.current && talking.current) stop(); pressed.current = 0; },
    onClick: (e: { detail: number }) => { if (e.detail === 0) { if (phaseRef.current === 'listening') stop(); else start(); } },
  };

  // The wake word: one continuous recognizer while the setting is on and this tab is visible.
  useEffect(() => {
    const Engine = engine();
    if (!settings.wake || !visible || !Engine || !window.isSecureContext) return;
    if (inDesktop()) warmEars();
    let alive = true, rec: Recognition | null = null, restarts = 0, since = Date.now(), seen = 0;
    const arm = (byWord: boolean, from: number, to: string | null = null) => {
      disarm();
      // 12 s to start talking after "hey Taurus" (was 8; November 24, 2026), since the Mac only hears a phrase once it ends.
      armed.current = { from, timer: window.setTimeout(() => { armed.current = null; if (phaseRef.current === 'listening') dismiss(); }, 12_000) };
      show('listening', ''); setWoke(byWord); setAnswered(false); callBot(to);
    };
    wakeArm.current = () => arm(false, seen);
    // "Hey Taurus" on its own: a hello back at once, out loud when Taurus's voice is on (November 7, 2026: "I say hey taurus it
    // says hey back within a second"). The lines are ones the server has ready in Taurus's voice.
    let greeted = -1;
    const echo = { text: '', until: 0 };
    const hello = (i: number) => {
      if (greeted === i) return;
      greeted = i;
      const line = hellos[Math.floor(Math.random() * hellos.length)];
      setText(line);
      if (speakRef.current) { echo.text = line; echo.until = Date.now() + 3_000; void say(line); }
    };
    const run = () => {
      if (!alive) return;
      const r = new Engine();
      rec = r;
      r.lang = navigator.language || 'en-US'; r.continuous = true; r.interimResults = true;
      r.onresult = e => {
        if (phaseRef.current === 'thinking') return;
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const result = e.results[i], said = result[0].transcript;
          if (result.isFinal) seen = i + 1;
          if (!armed.current) {
            const woken = wakeFor(said);
            if (woken === null) continue;
            const rest = woken.rest;
            arm(true, i, woken.bot);
            if (rest) setText(rest);
            else if (result.isFinal) hello(i);
            if (result.isFinal && rest) { disarm(); void submit(rest); }
            continue;
          }
          if (i < armed.current.from) continue;
          const asked = i === armed.current.from ? wakeFor(said)?.rest ?? said.trim() : said.trim();
          if (!asked) { if (result.isFinal && i === armed.current.from) hello(i); continue; }
          // Taurus's own "Hey." coming back through the microphone isn't a question.
          if (Date.now() < echo.until && sameWords(asked, echo.text)) continue;
          setText(asked);
          if (result.isFinal && asked) { disarm(); void submit(asked); }
        }
      };
      r.onerror = e => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') { alive = false; setWaking(false); fail(problems[e.error]); }
      };
      r.onend = () => {
        if (!alive) return;
        // Browsers end long sessions on their own: start again, but give up if it keeps failing.
        if (Date.now() - since > 10_000) { since = Date.now(); restarts = 0; }
        // It keeps stopping (the microphone was taken, the Mac slept): wait longer each time and keep trying, instead of
        // giving up until a reload as before.
        seen = 0;
        window.setTimeout(run, restarts > 6 ? Math.min(30_000, 2_000 * (restarts - 6)) : 300);
      };
      try { r.start(); setWaking(true); } catch (e) { alive = false; setWaking(false); fail((e as Error).message); }
    };
    run();
    return () => { alive = false; disarm(); wakeArm.current = null; rec?.abort(); setWaking(false); };
  }, [settings.wake, visible, disarm, dismiss, fail, show, submit, callBot]);

  useEffect(() => () => { talking.current?.abort(); stopSpeaking(); }, []);

  const view: VoiceView = { phase, text, woke, answered, browser, bot, dismiss };
  return { view, waking, talkButton };
}
export type Voice = ReturnType<typeof useVoice>;

// The small glass bar of quick functions. "Talk" first, with room for more later.
// In the header it is a group; floating above the phone tab bar it is its own landmark.
export function FunctionBar({ voice, floating = false }: { voice: Voice; floating?: boolean }) {
  const on = voice.view.phase === 'listening';
  const items = <>
    <button type="button" className={`fn-talk ${on ? 'on' : ''}`} aria-pressed={on} {...voice.talkButton}><MeterIcon /><span className="sr-only">Talk</span></button>
    {voice.waking && <span className="fn-note">Listening for “Hey Taurus”</span>}
  </>;
  return floating ? <aside className="fnbar fnbar-float" aria-label="Quick functions">{items}</aside> : <div className="fnbar" role="group" aria-label="Quick functions">{items}</div>;
}

// What Taurus heard and says, on pages other than Home: a square strip above the chat bar, never a little Taurus.
export function VoiceStrip({ voice }: { voice: VoiceView }) {
  const lead = voice.phase === 'listening' ? (voice.text || 'Listening.') : voice.phase === 'thinking' ? (voice.text || 'Thinking.') : voice.text;
  return <div className="voice-strip" id="taurus-says" role="status" data-voice={voice.phase}>
    {lead.split(/\n{2,}/).map((para, i) => <p key={i}>{para}</p>)}
    {(voice.phase === 'answer' || voice.phase === 'error') && <p className="voice-strip-actions">
      {voice.answered && <a href="#ask" onClick={voice.dismiss}>Open in Ask</a>}
      {voice.browser && <a href={location.origin} target="_blank" rel="noreferrer" onClick={voice.dismiss}>Open in browser</a>}
      <button type="button" className="text-button" onClick={voice.dismiss}>Close</button>
    </p>}
  </div>;
}
