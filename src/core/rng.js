// ---------------------------------------------------------------------------
//  Deterministic randomness + noise.  Everything in the world derives from one
//  32-bit seed, so the same seed string always rebuilds the same Bikini Bottom.
// ---------------------------------------------------------------------------

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Fast, well-distributed 32-bit PRNG (mulberry32). */
export class RNG {
  constructor(seed) {
    this.s = (typeof seed === 'string' ? hashString(seed) : seed >>> 0) || 1;
  }
  next() {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** float in [a,b) — or [0,a) with one arg, [0,1) with none */
  range(a, b) {
    if (a === undefined) return this.next();
    if (b === undefined) { b = a; a = 0; }
    return a + this.next() * (b - a);
  }
  /** integer in [a,b] inclusive */
  int(a, b) { return Math.floor(this.range(a, b + 1 - 1e-9)); }
  bool(p = 0.5) { return this.next() < p; }
  pick(arr) { return arr[Math.floor(this.next() * arr.length) % arr.length]; }
  /** pick with weights: pickW([[v,w],[v,w]…]) */
  pickW(pairs) {
    let total = 0;
    for (const p of pairs) total += p[1];
    let r = this.next() * total;
    for (const p of pairs) { r -= p[1]; if (r <= 0) return p[0]; }
    return pairs[pairs.length - 1][0];
  }
  /** normal-ish distribution centred on 0, roughly [-1,1] */
  gauss() { return (this.next() + this.next() + this.next() - 1.5) / 1.5; }
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  fork(salt = 0) { return new RNG((this.s ^ Math.imul(salt + 1, 0x9e3779b9)) >>> 0); }
}

// --------------------------- value noise / fbm -----------------------------

function h2(x, y, seed) {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2246822519);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
const smooth = (t) => t * t * (3 - 2 * t);

/** 2D value noise in [0,1] */
export function noise2(x, y, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = smooth(xf), v = smooth(yf);
  const a = h2(xi, yi, seed), b = h2(xi + 1, yi, seed);
  const c = h2(xi, yi + 1, seed), d = h2(xi + 1, yi + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** fractal brownian motion, returns ~[0,1] */
export function fbm2(x, y, octaves = 4, lacunarity = 2.0, gain = 0.5, seed = 0) {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x * freq, y * freq, seed + i * 71);
    norm += amp;
    amp *= gain; freq *= lacunarity;
  }
  return sum / norm;
}

/** ridged noise — good for rocky spines */
export function ridge2(x, y, octaves = 4, seed = 0) {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise2(x * freq, y * freq, seed + i * 131) * 2 - 1);
    sum += amp * n * n;
    norm += amp;
    amp *= 0.5; freq *= 2.03;
  }
  return sum / norm;
}

// ------------------------------ small helpers ------------------------------

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const TAU = Math.PI * 2;
