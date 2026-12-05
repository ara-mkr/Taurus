import { CHARGE_OUT_MS, taurusFace, taurusMarkup, type Expression } from '../../web/src/taurus-face';
import { faceMarks } from '../../web/src/faces';

// Taurus anywhere (November 16, 2026; docs/21-taurus-anywhere.md): draws Taurus over whatever app is in front. His face is the
// same driver as the web app's <Taurus> (apps/web/src/taurus-face.ts). Draw only: this page reaches nothing; the main process
// tells it when to come and go, what he heard and answered, and where the mouse is.

type Message = { kind: 'summon' } | { kind: 'dismiss' } | { kind: 'warn' } | { kind: 'inset'; top: number } | { kind: 'look'; x: number; y: number }
  | { kind: 'phase'; phase: 'listening' | 'thinking' | 'answer' | 'error'; said: string; text: string; bot?: Bot | null };
type Bot = { name: string; colour: string; horn: number; eyes: number };

const bridge = (window as unknown as { taurusAnywhere: { on(cb: (m: Message) => void): void; hover(on: boolean): void; close(): void } }).taurusAnywhere;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
// Since November 24, 2026 he is small, inside a pill under the notch (taurus-anywhere.html), not a mascot in the corner.
const pill = document.getElementById('pill')!;
const mark = document.getElementById('mark')!;
const line = document.getElementById('line')!;
const bubble = document.getElementById('bubble')!;
const close = document.getElementById('close')!;
// The ×: the window lets clicks through everywhere else, so it says when the pointer is over it.
close.addEventListener('mouseenter', () => bridge.hover(true));
close.addEventListener('mouseleave', () => bridge.hover(false));
close.addEventListener('click', () => bridge.close());
let warnTimer: ReturnType<typeof setTimeout> | undefined, beforeWarn = '';
function warn() {
  clearTimeout(warnTimer);
  if (!document.body.dataset.warn) beforeWarn = line.textContent ?? '';
  document.body.dataset.warn = 'true';
  line.textContent = 'Still working on it · tap × again to stop';
  void face.play('nod');
  warnTimer = setTimeout(() => { delete document.body.dataset.warn; line.textContent = beforeWarn; }, 5_000);
}
mark.innerHTML = taurusMarkup();
const svg = mark.querySelector('svg')!;
// Asleep while the window waits hidden: a listening Taurus moved his horns 60 times a second in a window nobody could see
// (owner, November 18, 2026). Summoning wakes him.
const face = taurusFace(svg, { expression: 'sleep', reduce });
// Put away, he doesn't even breathe (taurus-face.ts rests a calm face on <html data-resting>).
const rest = (on: boolean) => { if (on) document.documentElement.dataset.resting = 'true'; else delete document.documentElement.dataset.resting; };
rest(true);

// A bot you called by name (November 24, 2026: "make the little notch logo become jades"): its own face in its colour takes
// Taurus's place in the pill, and the pill's edge and level meter turn its colour, until Taurus is back.
const botMark = document.getElementById('botmark')!;
let botName = '';
function wear(bot: Bot | null | undefined) {
  if (!bot) { if (botName) { botName = ''; delete document.body.dataset.bot; botMark.replaceChildren(); document.documentElement.style.removeProperty('--bot'); } return; }
  const key = `${bot.name}${bot.colour}${bot.horn}.${bot.eyes}`;
  if (botName === key) return;
  botName = key;
  const ns = 'http://www.w3.org/2000/svg';
  const svgEl = document.createElementNS(ns, 'svg');
  svgEl.setAttribute('viewBox', '0 0 32 32'); svgEl.setAttribute('width', '26'); svgEl.setAttribute('height', '26'); svgEl.setAttribute('aria-hidden', 'true');
  faceMarks({ horn: bot.horn, eyes: bot.eyes }).forEach((m, i) => {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', m.d);
    if (m.width) { p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', String(m.width)); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round'); }
    else p.setAttribute('fill', 'currentColor');
    if (i === 0 && !reduce) p.classList.add('horn');
    svgEl.append(p);
  });
  botMark.replaceChildren(svgEl);
  document.documentElement.style.setProperty('--bot', bot.colour);
  document.body.dataset.bot = bot.name;
}

let phase = '';
let travel: Animation | null = null;
let shownText = '';

function expression(next: Expression) { face.set(next); document.body.dataset.expression = next; }

// The words, quickly: each fades in a few milliseconds after the last, the whole answer within half a second.
function say(text: string, muted = false) {
  if (text === shownText && bubble.dataset.muted === String(muted)) return;
  shownText = text;
  bubble.dataset.muted = String(muted);
  bubble.replaceChildren();
  const parts = text.split(/(\s+)/).filter(Boolean);
  const step = Math.min(18, 500 / Math.max(1, parts.length / 2));
  let n = 0;
  for (const w of parts) {
    if (/^\s+$/.test(w)) { bubble.append(w); continue; }
    const span = document.createElement('span');
    span.textContent = w;
    if (!reduce) span.style.animationDelay = `${Math.round(n++ * step)}ms`;
    bubble.append(span);
  }
  bubble.classList.toggle('in', Boolean(text));
}

// The notch (owner, November 24, 2026: "make a simple quick clean animation where it merges into the notch becomes the
// notch and then dissapears"): the pill comes out of it and goes back into it. `top` is how far below the screen's top
// edge the pill sits (the menu bar's height and a small gap), so the notch shape is drawn at the very top.
let top = 6;
const notch = () => ({ width: '180px', height: '30px', borderRadius: '0 0 14px 14px', transform: `translate(-50%, ${-top}px)` });
const pillShape = (width: number) => ({ width: `${width}px`, height: '36px', borderRadius: '18px', transform: 'translate(-50%, 0)' });

function summon() {
  document.body.dataset.state = 'in';
  rest(false);
  shownText = ''; bubble.classList.remove('in'); bubble.replaceChildren();
  line.textContent = 'Listening…';
  expression('listening');
  travel?.cancel();
  if (reduce) {
    travel = pill.animate([{ opacity: 0, transform: 'translate(-50%, 0)' }, { opacity: 1, transform: 'translate(-50%, 0)' }], { duration: 180, easing: 'ease-out', fill: 'both' });
    return;
  }
  // Out of the notch: a notch-shaped black at the top that drops and rounds into the pill, then what's in it fades in.
  pill.style.width = ''; const width = Math.max(150, pill.getBoundingClientRect().width);
  document.body.dataset.morph = 'true';
  travel = pill.animate([{ ...notch(), opacity: 0 }, { ...notch(), opacity: 1, offset: .12 }, { ...pillShape(width), opacity: 1 }],
    { duration: 420, easing: 'cubic-bezier(.32, 1.25, .5, 1)', fill: 'both' });
  travel.finished.then(() => { delete document.body.dataset.morph; travel?.cancel(); pill.style.opacity = '1'; pill.style.transform = 'translate(-50%, 0)'; }).catch(() => undefined);
  void face.play('hop');
}

function dismiss() {
  document.body.dataset.state = 'out';
  bubble.classList.remove('in');
  travel?.cancel();
  if (reduce) {
    travel = pill.animate([{ opacity: 1, transform: 'translate(-50%, 0)' }, { opacity: 0, transform: 'translate(-50%, 0)' }], { duration: 150, easing: 'ease-out', fill: 'both' });
  } else {
    // Into the notch: what's in it fades, the pill narrows and flattens into the notch's shape as it rises, and is gone.
    const width = pill.getBoundingClientRect().width || 200;
    document.body.dataset.morph = 'true';
    travel = pill.animate([{ ...pillShape(width), opacity: 1 }, { ...notch(), opacity: 1, offset: .78 }, { ...notch(), opacity: 0 }],
      { duration: Math.max(CHARGE_OUT_MS, 440), easing: 'cubic-bezier(.65, 0, .35, 1)', fill: 'both' });
  }
  pill.style.opacity = ''; pill.style.transform = '';
  setTimeout(() => { if (document.body.dataset.state === 'out') { delete document.body.dataset.morph; expression('sleep'); rest(true); } }, Math.max(CHARGE_OUT_MS, 440));
  phase = '';
  delete document.body.dataset.phase;
  setTimeout(() => { if (document.body.dataset.state === 'out') wear(null); }, Math.max(CHARGE_OUT_MS, 440));
}

bridge.on(m => {
  if (m.kind === 'inset') { top = Math.max(0, Math.round(m.top)); document.documentElement.style.setProperty('--top', `${top}px`); }
  else if (m.kind === 'summon') summon();
  else if (m.kind === 'dismiss') { clearTimeout(warnTimer); delete document.body.dataset.warn; dismiss(); }
  else if (m.kind === 'warn') warn();
  else if (m.kind === 'look') {
    const r = svg.getBoundingClientRect();
    face.look(m.x - (r.left + r.width / 2), m.y - (r.top + r.height * 0.75));
  } else if (m.kind === 'phase') {
    const was = phase;
    phase = m.phase;
    wear(m.bot);
    const who = m.bot?.name ?? 'Taurus';
    document.body.dataset.phase = phase;
    if (phase === 'listening') { expression('listening'); line.textContent = m.said || (m.bot ? `${who} is listening…` : 'Listening…'); }
    else if (phase === 'thinking') {
      line.textContent = m.said ? `“${m.said}”` : 'Thinking…';
      // Understood: a quick nod, then he works on it.
      if (was !== 'thinking') void face.play('nod').then(() => { if (phase === 'thinking') expression('thinking'); });
    } else if (phase === 'answer') { expression('happy'); line.textContent = who; say(m.text); setTimeout(() => { if (phase === 'answer') expression('idle'); }, 900); }
    else if (phase === 'error') { expression('confused'); line.textContent = 'Couldn’t do that'; say(m.text || 'That didn’t work.'); }
  }
});
