// Lens colour maths (December 18, 2026). Pure functions, no DOM, so they can be tested with synthetic patches.
// OKLab coefficients: Björn Ottosson, "A perceptual color space for image processing" (public domain / MIT).
export type Lin = { r: number; g: number; b: number };
export type Lab = { L: number; a: number; b: number };

export const LUT = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
export const encode = (v: number) => { const c = Math.min(1, Math.max(0, v)); return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)); };

export function oklab({ r, g, b }: Lin): Lab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return { L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s };
}
export const deltaE = (p: Lab, q: Lab) => Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);

const median = (a: number[]) => { const v = [...a].sort((x, y) => x - y); return v[v.length >> 1]; };

/** Robust colour of an RGBA patch: drops clipped pixels, the brightest 20% (speculars) and darkest 10% (shadows), then takes per-channel medians in linear light. */
export function robustColour(d: Uint8ClampedArray | Uint8Array): { colour: Lin; clipped: number; spread: number } | null {
  const R: number[] = [], G: number[] = [], B: number[] = [], Y: number[] = [];
  let clipped = 0, total = 0;
  for (let i = 0; i + 3 < d.length; i += 4) {
    total++;
    if (d[i] > 249 || d[i + 1] > 249 || d[i + 2] > 249) { clipped++; continue; }
    const r = LUT[d[i]], g = LUT[d[i + 1]], b = LUT[d[i + 2]];
    R.push(r); G.push(g); B.push(b); Y.push(0.2126 * r + 0.7152 * g + 0.0722 * b);
  }
  if (!total || R.length < total * 0.5) return null;
  const order = Y.map((_, i) => i).sort((p, q) => Y[p] - Y[q]);
  const keep = order.slice(Math.floor(order.length * 0.1), Math.max(Math.floor(order.length * 0.1) + 1, Math.ceil(order.length * 0.8)));
  const colour = { r: median(keep.map(i => R[i])), g: median(keep.map(i => G[i])), b: median(keep.map(i => B[i])) };
  const ref = oklab(colour), spread: number[] = [];
  for (let k = 0; k < keep.length; k += 5) spread.push(deltaE(oklab({ r: R[keep[k]], g: G[keep[k]], b: B[keep[k]] }), ref));
  return { colour, clipped: clipped / total, spread: spread.length ? median(spread) : 0 };
}

/** Median of recent readings per channel; steady when every reading is within 0.01 ΔE_OK of the result. */
export function settle(recent: Lin[]): { colour: Lin; steady: boolean } | null {
  if (!recent.length) return null;
  const colour = { r: median(recent.map(c => c.r)), g: median(recent.map(c => c.g)), b: median(recent.map(c => c.b)) };
  const ref = oklab(colour);
  return { colour, steady: recent.length >= 8 && recent.every(c => deltaE(oklab(c), ref) < 0.01) };
}

export interface Described { hex: string; rgb: [number, number, number]; hsl: [number, number, number]; oklch: [number, number, number]; css: { rgb: string; hsl: string; oklch: string } }
export function describe(c: Lin): Described {
  const R = encode(c.r), G = encode(c.g), B = encode(c.b);
  const hex = '#' + [R, G, B].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  const r = R / 255, g = G / 255, b = B / 255, max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) { h = 60 * (max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4); if (h < 0) h += 360; }
  const lab = oklab(c), C = Math.hypot(lab.a, lab.b);
  let H = (Math.atan2(lab.b, lab.a) * 180) / Math.PI; if (H < 0) H += 360;
  const hsl: [number, number, number] = [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
  return { hex, rgb: [R, G, B], hsl, oklch: [lab.L, C, H], css: { rgb: `rgb(${R} ${G} ${B})`, hsl: `hsl(${hsl[0]} ${hsl[1]}% ${hsl[2]}%)`, oklch: `oklch(${(lab.L * 100).toFixed(1)}% ${C.toFixed(3)} ${C < 0.002 ? 0 : H.toFixed(1)})` } };
}

export const hexToLin = (hex: string): Lin => { const n = parseInt(hex.replace('#', ''), 16); return { r: LUT[(n >> 16) & 255], g: LUT[(n >> 8) & 255], b: LUT[n & 255] }; };

// CSS Color 4 keywords (W3C spec; keywords are not copyrightable), plus a few plain names.
const NAMES: [string, string][] = [
  ['#000000', 'black'], ['#FFFFFF', 'white'], ['#808080', 'grey'], ['#C0C0C0', 'silver'], ['#D3D3D3', 'light grey'], ['#A9A9A9', 'dark grey'], ['#2F4F4F', 'dark slate grey'], ['#708090', 'slate grey'],
  ['#FF0000', 'red'], ['#8B0000', 'dark red'], ['#B22222', 'firebrick'], ['#DC143C', 'crimson'], ['#800000', 'maroon'], ['#FA8072', 'salmon'], ['#F08080', 'light coral'], ['#FF7F50', 'coral'], ['#FF6347', 'tomato'],
  ['#FFA500', 'orange'], ['#FF8C00', 'dark orange'], ['#FFD700', 'gold'], ['#FFFF00', 'yellow'], ['#F0E68C', 'khaki'], ['#BDB76B', 'dark khaki'], ['#FFFACD', 'lemon chiffon'], ['#F5DEB3', 'wheat'], ['#DEB887', 'burlywood'], ['#D2B48C', 'tan'],
  ['#A0522D', 'sienna'], ['#8B4513', 'saddle brown'], ['#D2691E', 'chocolate'], ['#CD853F', 'peru'], ['#A52A2A', 'brown'], ['#BC8F8F', 'rosy brown'], ['#F5F5DC', 'beige'], ['#FFF8DC', 'cornsilk'], ['#FFFFF0', 'ivory'],
  ['#008000', 'green'], ['#006400', 'dark green'], ['#228B22', 'forest green'], ['#32CD32', 'lime green'], ['#00FF00', 'lime'], ['#90EE90', 'light green'], ['#98FB98', 'pale green'], ['#2E8B57', 'sea green'], ['#3CB371', 'medium sea green'], ['#6B8E23', 'olive drab'], ['#808000', 'olive'], ['#556B2F', 'dark olive green'], ['#9ACD32', 'yellow green'], ['#7FFF00', 'chartreuse'],
  ['#008080', 'teal'], ['#20B2AA', 'light sea green'], ['#40E0D0', 'turquoise'], ['#00CED1', 'dark turquoise'], ['#00FFFF', 'cyan'], ['#E0FFFF', 'light cyan'], ['#7FFFD4', 'aquamarine'], ['#5F9EA0', 'cadet blue'],
  ['#0000FF', 'blue'], ['#00008B', 'dark blue'], ['#000080', 'navy'], ['#191970', 'midnight blue'], ['#4169E1', 'royal blue'], ['#1E90FF', 'dodger blue'], ['#00BFFF', 'deep sky blue'], ['#87CEEB', 'sky blue'], ['#ADD8E6', 'light blue'], ['#B0C4DE', 'light steel blue'], ['#4682B4', 'steel blue'], ['#6495ED', 'cornflower blue'], ['#B0E0E6', 'powder blue'],
  ['#800080', 'purple'], ['#4B0082', 'indigo'], ['#8A2BE2', 'blue violet'], ['#9400D3', 'dark violet'], ['#9932CC', 'dark orchid'], ['#BA55D3', 'medium orchid'], ['#DA70D6', 'orchid'], ['#EE82EE', 'violet'], ['#DDA0DD', 'plum'], ['#E6E6FA', 'lavender'], ['#6A5ACD', 'slate blue'], ['#483D8B', 'dark slate blue'],
  ['#FF00FF', 'magenta'], ['#C71585', 'medium violet red'], ['#FF1493', 'deep pink'], ['#FF69B4', 'hot pink'], ['#FFC0CB', 'pink'], ['#FFB6C1', 'light pink'], ['#DB7093', 'pale violet red'], ['#FFE4E1', 'misty rose'],
];
const INDEX = NAMES.map(([hex, name]) => ({ hex, name, lab: oklab(hexToLin(hex)) }));
export function nearestName(c: Lin) {
  const p = oklab(c);
  let best = INDEX[0], bd = Infinity;
  for (const n of INDEX) { const x = deltaE(p, n.lab); if (x < bd) { bd = x; best = n; } }
  return { name: best.name, hex: best.hex, dE: bd, close: bd < 0.03 };
}
