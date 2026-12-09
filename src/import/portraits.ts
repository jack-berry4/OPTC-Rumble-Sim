/**
 * Portrait matching for the screenshot import: a crop of a unit's portrait against the precomputed features of every
 * OPTC-DB thumbnail (public/import/portraits.bin, built by scripts/portraits/thumbs.py --features). The features are the
 * portrait's middle (BOX), averaged down to GRID x GRID, RGB, each channel normalized; compared by correlation.
 */

import { fetchData, fetchJson } from "../data/fetchData";
import { withinOr } from "./timeLimit";

export interface PortraitIndex {
  n: number;
  grid: number;
  box: [number, number, number, number];
  ids: Float64Array;
  feats: Int8Array;
  norms: Float32Array;
}

let cached: Promise<PortraitIndex> | undefined;

/** The portrait data's download limit (user 2026-12-06: the import must not hang); a failed load isn't kept. */
const LOAD_MS = 90_000;

export function loadPortraits(base = ""): Promise<PortraitIndex> {
  if (cached) return cached;
  const p = cached = (async () => {
    const [meta, bin] = await withinOr(Promise.all([
      fetchJson<{ count: number; grid: number; box: [number, number, number, number] }>(`${base}import/portraits.json`),
      fetchData(`${base}import/portraits.bin`).then((r) => r.arrayBuffer()),
    ]), LOAD_MS, "The portrait data didn't load. Check the connection and try again.");
    const head = new DataView(bin, 0, 12);
    const n = head.getUint32(0, true), grid = head.getUint32(4, true), ch = head.getUint32(8, true);
    // stored as float32: 4529.1 comes back as 4529.1000977, so round to the one decimal VS forms use
    const ids = Float64Array.from(new Float32Array(bin.slice(12, 12 + 4 * n)), (v) => Math.round(v * 10) / 10);
    const dim = grid * grid * ch;
    const feats = new Int8Array(bin, 12 + 4 * n, n * dim);
    const norms = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = i * dim, e = k + dim; k < e; k++) s += feats[k]! * feats[k]!;
      norms[i] = Math.sqrt(s) || 1;
    }
    return { n, grid, box: meta.box, ids, feats, norms };
  })();
  p.catch(() => { if (cached === p) cached = undefined; });
  return p;
}

const scratch = typeof document !== "undefined" ? document.createElement("canvas") : undefined;

/**
 * Features of a square region (x, y, size) of a source image, like scripts/portraits/thumbs.py features(): the BOX part
 * of the square, resized to 4*GRID by the browser, then averaged in 4 x 4 blocks; per-channel normalized.
 */
export function regionFeatures(src: CanvasImageSource, x: number, y: number, w: number, h: number, idx: Pick<PortraitIndex, "grid" | "box">): Float32Array {
  const g = idx.grid, S = g * 4;
  const c = scratch!;
  c.width = S; c.height = S;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "medium";
  const [l, t, r, b] = idx.box;
  ctx.drawImage(src, x + w * l, y + h * t, w * (r - l), h * (b - t), 0, 0, S, S);
  const px = ctx.getImageData(0, 0, S, S).data;
  const out = new Float32Array(g * g * 3);
  for (let gy = 0; gy < g; gy++) for (let gx = 0; gx < g; gx++) {
    let rr = 0, gg = 0, bb = 0;
    for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
      const o = ((gy * 4 + dy) * S + gx * 4 + dx) * 4;
      rr += px[o]!; gg += px[o + 1]!; bb += px[o + 2]!;
    }
    const k = (gy * g + gx) * 3;
    out[k] = rr / 16; out[k + 1] = gg / 16; out[k + 2] = bb / 16;
  }
  for (let ch = 0; ch < 3; ch++) {
    let m = 0;
    for (let k = ch; k < out.length; k += 3) m += out[k]!;
    m /= g * g;
    let v = 0;
    for (let k = ch; k < out.length; k += 3) v += (out[k]! - m) ** 2;
    const sd = Math.sqrt(v / (g * g)) + 1e-6;
    for (let k = ch; k < out.length; k += 3) out[k] = (out[k]! - m) / sd;
  }
  return out;
}

const normOf = (f: Float32Array) => { let s = 0; for (let i = 0; i < f.length; i++) s += f[i]! * f[i]!; return Math.sqrt(s) || 1; };

/** Dot product of row `i`'s features with `f` (its own function: one shape of call, so the engine keeps it fast). */
function dot(feats: Int8Array, i: number, f: Float32Array, dim: number): number {
  let s = 0;
  for (let d = 0, o = i * dim; d < dim; d++) s += feats[o + d]! * f[d]!;
  return s;
}

/** Correlation of features with every unit (or only `among`, by row index); top `k` as [row, score]. */
export function rank(idx: PortraitIndex, f: Float32Array, k: number, among?: number[]): [number, number][] {
  const dim = f.length, fn = normOf(f), feats = idx.feats, norms = idx.norms;
  // kept best first; a new score goes after the ones it doesn't beat (as a stable sort would put it)
  const top: [number, number][] = [];
  let floor = -Infinity;
  const keep = (i: number, s: number) => {
    let at = top.length;
    while (at > 0 && top[at - 1]![1] < s) at--;
    top.splice(at, 0, [i, s]);
    if (top.length > k) top.pop();
    floor = top.length >= k ? top[top.length - 1]![1] : -Infinity;
  };
  if (among) {
    for (let j = 0; j < among.length; j++) { const i = among[j]!, s = dot(feats, i, f, dim) / (norms[i]! * fn); if (top.length < k || s > floor) keep(i, s); }
  } else {
    for (let i = 0; i < idx.n; i++) { const s = dot(feats, i, f, dim) / (norms[i]! * fn); if (top.length < k || s > floor) keep(i, s); }
  }
  return top;
}

/**
 * Quick ranking for searches (where the frame is, src/import/frame.ts): every portrait's features shrunk to 4 x 4
 * (3 x 3 blocks of the 12 x 12 grid averaged, each channel normalized again) are compared first (9x fewer numbers, and
 * a few px off matters less), then the best `wide` of those fully (rank among them).
 */
export function quickRank(idx: PortraitIndex, f: Float32Array, k: number, wide = 60): [number, number][] {
  const c = coarseOf(idx);
  const q = shrink(f, idx.grid);
  const dim = q.length, qn = normOf(q);
  const top: [number, number][] = [];
  let floor = -Infinity;
  for (let i = 0; i < idx.n; i++) {
    let s = 0;
    for (let d = 0, o = i * dim; d < dim; d++) s += c.feats[o + d]! * q[d]!;
    s /= c.norms[i]! * qn;
    if (top.length >= wide && !(s > floor)) continue;
    let at = top.length;
    while (at > 0 && top[at - 1]![1] < s) at--;
    top.splice(at, 0, [i, s]);
    if (top.length > wide) top.pop();
    floor = top.length >= wide ? top[top.length - 1]![1] : -Infinity;
  }
  return rank(idx, f, k, top.map(([i]) => i));
}

/** Features (grid x grid x 3) shrunk to 4 x 4 x 3, each channel normalized. */
function shrink(f: ArrayLike<number>, grid: number, at = 0): Float32Array {
  const b = grid / 4, out = new Float32Array(48);
  for (let y = 0; y < grid; y++) for (let x = 0; x < grid; x++) {
    const o = at + (y * grid + x) * 3, k = (Math.floor(y / b) * 4 + Math.floor(x / b)) * 3;
    out[k] = out[k]! + f[o]!; out[k + 1] = out[k + 1]! + f[o + 1]!; out[k + 2] = out[k + 2]! + f[o + 2]!;
  }
  for (let ch = 0; ch < 3; ch++) {
    let m = 0;
    for (let k = ch; k < 48; k += 3) m += out[k]!;
    m /= 16;
    let v = 0;
    for (let k = ch; k < 48; k += 3) v += (out[k]! - m) ** 2;
    const sd = Math.sqrt(v / 16) + 1e-6;
    for (let k = ch; k < 48; k += 3) out[k] = (out[k]! - m) / sd;
  }
  return out;
}

const COARSE = new WeakMap<PortraitIndex, { feats: Float32Array; norms: Float32Array }>();
function coarseOf(idx: PortraitIndex) {
  let c = COARSE.get(idx);
  if (c) return c;
  const dim = idx.grid * idx.grid * 3;
  const feats = new Float32Array(idx.n * 48), norms = new Float32Array(idx.n);
  for (let i = 0; i < idx.n; i++) {
    const q = shrink(idx.feats, idx.grid, i * dim);
    feats.set(q, i * 48);
    norms[i] = normOf(q);
  }
  COARSE.set(idx, c = { feats, norms });
  return c;
}

export interface Match {
  /** Best unit id and its score (correlation, 1 = identical). */
  id: number;
  score: number;
  /** The next best, for a pick list. */
  alternatives: { id: number; score: number }[];
  /** Where the portrait was found (after the small search around the expected place). */
  x: number; y: number; size: number;
}

/**
 * Match a portrait expected at (x, y, size): rank everything at that spot, then search a little around it (position
 * and size; screenshots are a few pixels off) among the best few, and keep the best spot.
 */
export function matchTile(idx: PortraitIndex, src: CanvasImageSource, x: number, y: number, size: number, opts: { reach?: number; step?: number; sizes?: number[]; shortlist?: number } = {}): Match {
  const first = rank(idx, regionFeatures(src, x, y, size, size, idx), opts.shortlist ?? 30);
  const among = first.map(([i]) => i);
  let best = { scores: first, x, y, size };
  const reach = opts.reach ?? 6, step = opts.step ?? 2;
  for (const ds of opts.sizes ?? [-4, 0, 4]) {
    for (let dy = -reach; dy <= reach; dy += step) for (let dx = -reach; dx <= reach; dx += step) {
      if (!dx && !dy && !ds) continue;
      const s = size + ds;
      const r = rank(idx, regionFeatures(src, x + dx - ds / 2, y + dy - ds / 2, s, s, idx), 6, among);
      if (r[0]![1] > best.scores[0]![1]) best = { scores: r, x: x + dx - ds / 2, y: y + dy - ds / 2, size: s };
    }
  }
  const sc = best.scores;
  // a unit drawn with several arts has a row per art: list each unit once
  const seen = new Set<number>([idx.ids[sc[0]![0]]!]);
  const alternatives = sc.slice(1).filter(([i]) => !seen.has(idx.ids[i]!) && (seen.add(idx.ids[i]!), true)).slice(0, 5);
  return {
    id: idx.ids[sc[0]![0]]!, score: sc[0]![1],
    alternatives: alternatives.map(([i, s]) => ({ id: idx.ids[i]!, score: s })),
    x: best.x, y: best.y, size: best.size,
  };
}
