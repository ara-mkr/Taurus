// Each bot's own little Taurus: the shapes. Plain TypeScript (no React) since November 24, 2026, so the desktop pill
// under the notch can draw a bot's face too (apps/desktop/src/taurus-anywhere-view.ts). Mascot.tsx draws them in the app.
// November 24, 2026: redrawn from the owner's two face sheets
// (design/bot-face-images: 15 horn variants and 6 eye types): small monochrome glyphs, horns or antlers over two small eye
// marks, no animal face. Any horn goes with any eyes, so a bot's face is two picks. A bot without a chosen face gets one
// from its id, so it keeps it. Drawn as strokes on a 32 grid with one weight, so every face has the same optical size.

export const HORNS: { name: string; d: string }[] = [
  { name: 'Broad U', d: 'M6 4 A10 10 0 0 0 26 4' },
  { name: 'Narrow U', d: 'M11 3 V9 A5 5.5 0 0 0 21 9 V3' },
  { name: 'Crescent', d: 'M5 8 Q16 19 27 8' },
  { name: 'Vee', d: 'M6 4 L16 15 L26 4' },
  { name: 'Square U', d: 'M5 4 L9.5 13 H22.5 L27 4' },
  { name: 'Ram curls', d: 'M12.5 15 A5 5 0 1 1 11 8.5 M19.5 15 A5 5 0 1 0 21 8.5' },
  { name: 'Longhorn', d: 'M3 6 Q4 12 9 12 H23 Q28 12 29 6' },
  { name: 'Lyre', d: 'M7 4 Q12 4.5 10.5 9 Q9 13.5 13 16 M25 4 Q20 4.5 21.5 9 Q23 13.5 19 16' },
  { name: 'Antlers', d: 'M12.5 17 L9 11 V3.5 M9 11 L5 8 M19.5 17 L23 11 V3.5 M23 11 L27 8' },
  { name: 'Branching antlers', d: 'M12.5 17 L8.5 10 L8 3 M8.5 10 L4 8.5 M8.2 6.5 L5 4.5 M19.5 17 L23.5 10 L24 3 M23.5 10 L28 8.5 M23.8 6.5 L27 4.5' },
  { name: 'Moose', d: 'M12.5 16 L5 14 V6 M8.5 15 V8 M19.5 16 L27 14 V6 M23.5 15 V8' },
  { name: 'Tapered', d: 'M6 4 Q11 5 11 10 Q11 14 13.5 16.5 M26 4 Q21 5 21 10 Q21 14 18.5 16.5' },
  { name: 'Wavy', d: 'M3 9 Q6 5 9 8 Q12.5 15 16 15 Q19.5 15 23 8 Q26 5 29 9' },
  { name: 'Hooks', d: 'M11 16 Q5 13.5 6.5 8 Q9 3.5 13 6.5 M21 16 Q27 13.5 25.5 8 Q23 3.5 19 6.5' },
  { name: 'Swept', d: 'M13 16.5 Q9.5 11.5 4 7 M8.6 11 L3.5 12 M10.5 13.6 L12 9.5 M19 16.5 Q22.5 11.5 28 7 M23.4 11 L28.5 12 M21.5 13.6 L20 9.5' },
];

// x is the eye's centre; side -1 is the left eye, 1 the right, for the shapes that mirror. Each eye is a path, filled, or
// stroked when it has a width, so the particle orb (ParticleOrb.tsx) can trace the same face the boxes show.
type Mark = { d: string; width?: number };
const dot = (x: number): Mark => ({ d: `M${x - 1.9} 24 A1.9 1.9 0 1 0 ${x + 1.9} 24 A1.9 1.9 0 1 0 ${x - 1.9} 24 Z` });
const box = (x: number, y: number, w: number, h: number): Mark => ({ d: `M${x} ${y} H${x + w} V${y + h} H${x} Z` });
const dash = (x: number) => box(x - 2.6, 23.2, 5.2, 1.7);
type Eye = { name: string; mark: (x: number, side: -1 | 1) => Mark };
export const EYES: Eye[] = [
  { name: 'Dots', mark: dot },
  { name: 'Dashes', mark: dash },
  { name: 'Squares', mark: x => box(x - 1.7, 22.3, 3.4, 3.4) },
  { name: 'Wedges', mark: (x, side) => ({ d: side < 0 ? `M${x - 2.8} 22 L${x + 2.6} 24.8 V26 H${x - 1.6} Z` : `M${x + 2.8} 22 L${x - 2.6} 24.8 V26 H${x + 1.6} Z` }) },
  { name: 'Happy', mark: x => ({ d: `M${x - 2.3} 25.6 A2.3 2.3 0 0 1 ${x + 2.3} 25.6`, width: 1.6 }) },
  { name: 'Wink', mark: (x, side) => side < 0 ? dot(x) : dash(x) },
];

export interface Face { horn: number; eyes: number }
export const hashOf = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
export const faceFor = (id: string): Face => { const h = hashOf(id); return { horn: h % HORNS.length, eyes: (h >>> 4) % EYES.length }; };
const wrap = (i: number, n: number) => ((Math.round(i) % n) + n) % n;
// A face as marks on the 32 grid: the horns (stroked 2.6 wide), then the two eyes.
export function faceMarks(f: Face): Mark[] {
  const eye = EYES[wrap(f.eyes, EYES.length)];
  return [{ d: HORNS[wrap(f.horn, HORNS.length)].d, width: 2.6 }, eye.mark(12.5, -1), eye.mark(19.5, 1)];
}

