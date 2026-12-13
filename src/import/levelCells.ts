/**
 * A tile's level read spot by spot (user 2026-12-12: rethink the reading where it keeps failing). The game draws the
 * level at fixed spots on the tile, in a font with even spacing, so once the tile is found (its portrait, matched to the
 * px) every digit's spot is known: each spot is compared with pictures of the game's digits drawn there, the way the
 * portraits are matched. Nothing is traced, so a blurry screenshot (a 591 px wide JP one, where the outline the OCR
 * mask follows breaks up) still reads. Measured on 417 three-digit, 48 two-digit and 94 MAX tiles (sample screenshots,
 * box videos, a VS recording; tile fractions of the matched portrait square):
 * - 3 digits ("Lv.120"): centers 0.509 / 0.636 / 0.763 of the width, 0.84-0.96 of the height (sd 0.005-0.01);
 * - 2 digits ("Lv.99"): a bigger font, centers 0.545 / 0.728, 0.77-0.95;
 * - MAX: 0.49-0.78 wide, 0.82-0.95.
 * The digit pictures (src/import/levelCells.json) are averages of each digit's spots on the sharp samples, a few per
 * digit (red at the max, gold below it, white). scripts/levels/cells.py builds them.
 */
import templates from "./levelCells.json";

export type LevelLayout = "d3" | "d2" | "max";
type Rect = readonly [number, number, number, number];
const FW = 8, FH = 12;
const D3W = 0.105, D2W = 0.14;
export const CELLS: Record<LevelLayout, Rect[]> = {
  d3: [0.509, 0.636, 0.763].map((cx) => [cx - D3W / 2, 0.825, cx + D3W / 2, 0.975] as const),
  d2: [0.545, 0.728].map((cx) => [cx - D2W / 2, 0.76, cx + D2W / 2, 0.965] as const),
  max: [[0.475, 0.805, 0.795, 0.965]],
};

type Tpl = { d: string; c: string; v: number[] };
const TPL = templates as unknown as Record<LevelLayout, Tpl[]>;
const PREPARED = new Map<LevelLayout, { d: string; c: string; f: Float32Array }[]>();
const tplOf = (l: LevelLayout) => {
  let p = PREPARED.get(l);
  if (!p) PREPARED.set(l, p = (TPL[l] ?? []).map((t) => ({ d: t.d, c: t.c, f: Float32Array.from(t.v) })));
  return p;
};
/** The pictures' colors: red (at the max), gold (below it), other (white, or not told apart on the samples). */
const COLORS = ["red", "gold", "other"] as const;

const scratch = typeof document !== "undefined" ? document.createElement("canvas") : undefined;

/** A spot (tile fractions, moved by dx / dy px) as its gray levels, FW x FH (MAX: 3 FW wide), normalized. */
export function cellFeatures(c: CanvasImageSource, t: { x: number; y: number; size: number }, r: Rect, wide = false, dx = 0, dy = 0): Float32Array {
  const w = wide ? FW * 3 : FW;
  const s = scratch!;
  s.width = w; s.height = FH;
  const ctx = s.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "medium";
  ctx.drawImage(c, t.x + r[0] * t.size + dx, t.y + r[1] * t.size + dy, (r[2] - r[0]) * t.size, (r[3] - r[1]) * t.size, 0, 0, w, FH);
  const d = ctx.getImageData(0, 0, w, FH).data;
  const f = new Float32Array(w * FH);
  let m = 0;
  for (let i = 0; i < f.length; i++) { f[i] = 0.299 * d[i * 4]! + 0.587 * d[i * 4 + 1]! + 0.114 * d[i * 4 + 2]!; m += f[i]!; }
  m /= f.length;
  let v = 0;
  for (let i = 0; i < f.length; i++) v += (f[i]! - m) ** 2;
  const sd = Math.sqrt(v / f.length) + 1e-6;
  for (let i = 0; i < f.length; i++) f[i] = (f[i]! - m) / sd;
  return f;
}

const corr = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s / a.length; };

/** Each color's digits' best match at a spot (key: color + digit), searched within `reach` px either way. */
function digitScores(c: CanvasImageSource, t: { x: number; y: number; size: number }, l: LevelLayout, r: Rect, reach: number): Map<string, number> {
  const per = new Map<string, number>();
  for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
    const f = cellFeatures(c, t, r, l === "max", dx, dy);
    for (const tp of tplOf(l)) {
      const s = corr(f, tp.f), k = tp.c + tp.d;
      if (s > (per.get(k) ?? -Infinity)) per.set(k, s);
    }
  }
  return per;
}

/**
 * The best of some numbers by their spots' mean match, each color's pictures apart (a number's digits share a color;
 * red ones only `redNumbers`), and its lead over the next best number in any color.
 */
function bestNumber(spots: Map<string, number>[], numbers: number[], redNumbers = numbers): { n: number; s: number; margin: number; color: string } | undefined {
  let best: { n: number; s: number; color: string } | undefined, second = -Infinity;
  for (const color of COLORS) {
    for (const n of color === "red" ? redNumbers : numbers) {
      const ds = String(n);
      if (ds.length !== spots.length) continue;
      let s = 0;
      for (let i = 0; i < ds.length; i++) s += spots[i]!.get(color + ds[i]) ?? -1;
      s = s / ds.length + (COMMON_LEVELS.includes(n) ? COMMON_BONUS : 0);
      if (!best || s > best.s) { if (best && best.n !== n) second = best.s; best = { n, s, color }; } else if (n !== best.n && s > second) second = s;
    }
  }
  return best && { ...best, margin: best.s - second };
}

/**
 * The levels units nearly always sit at (an LLB's max) get a little ahead in a close call: a blurry red 110 came out a
 * gold 119 by 0.022 on a 2026-11-22 sample.
 */
export const COMMON_LEVELS = [105, 110, 120, 130];
const COMMON_BONUS = 0.01;

/** A red number is a level at its LLB's max (user 2026-11-24; at LLB 5 it shows a red MAX). */
const RED_LEVELS = [105, 110, 120, 130];
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

export interface CellLevel { level: number | "max"; layout: LevelLayout; score: number; margin: number; color?: "red" | "gold" | "white" }

/**
 * The letters' color in the layout's spots: red (at the max), gold (below it) or white (Lv.1). Counted over the spots'
 * pixels (letters, their outline and a little of the portrait): red and gold letters each fill a good part of them.
 */
function inkOf(c: CanvasImageSource, t: { x: number; y: number; size: number }, l: LevelLayout): CellLevel["color"] {
  const rs = CELLS[l];
  const x0 = Math.min(...rs.map((r) => r[0])), x1 = Math.max(...rs.map((r) => r[2])), y0 = Math.min(...rs.map((r) => r[1])), y1 = Math.max(...rs.map((r) => r[3]));
  const s = scratch!;
  const w = 24, h = 10;
  s.width = w; s.height = h;
  const ctx = s.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(c, t.x + x0 * t.size, t.y + y0 * t.size, (x1 - x0) * t.size, (y1 - y0) * t.size, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  let red = 0, gold = 0, white = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]!, g = d[i + 1]!, b = d[i + 2]!;
    if (r > 120 && r - g > 60 && r - b > 40) red++;
    else if (r > 170 && g > 130 && b < 140 && r - b > 60) gold++;
    else if (Math.min(r, g, b) > 200) white++;
  }
  if (red >= 6 && red > 1.5 * gold) return "red";
  if (gold >= 6 && gold > 1.5 * red) return "gold";
  if (white >= 12 && red < 6 && gold < 6) return "white";
  return undefined;
}

/** Below this the spots aren't the level (another screen's tile, something over it): read some other way. */
export const CELL_MIN_SCORE = 0.55;
/** A reading taken without the OCR: this far ahead of the next number (mean match of its spots). */
export const CELL_MIN_MARGIN = 0.02;
/** When the OCR reads nothing either: the spots' best is taken from this match (well above any wrong layout's). */
export const CELL_GUESS_SCORE = 0.65;

/**
 * The level by its spots: each layout's digits (3 digits: 100-150, so a 1 then 0-5; 2 digits: 10-99) and MAX, the
 * layout whose spots match best. `score`: the mean match of its spots; `margin`: its weakest spot's lead over that
 * spot's next digit (MAX: over the best number).
 */
export function readLevelCells(c: CanvasImageSource, t: { x: number; y: number; size: number }): CellLevel | undefined {
  if (!tplOf("d3").length) return undefined;
  const reach = t.size < 90 ? 1 : 2;
  const opts: CellLevel[] = [];
  const colorOf = (x: string): CellLevel["color"] => (x === "red" ? "red" : x === "gold" ? "gold" : undefined);
  // whole numbers are scored, not each digit alone: 100-150 (a red one only an LLB max), 10-99 (never red)
  const n3 = bestNumber(CELLS.d3.map((r) => digitScores(c, t, "d3", r, reach)), range(100, 150), RED_LEVELS);
  if (n3) opts.push({ level: n3.n, layout: "d3", score: n3.s, margin: n3.margin, ...(colorOf(n3.color) ? { color: colorOf(n3.color) } : {}) });
  if (tplOf("d2").length) {
    const n2 = bestNumber(CELLS.d2.map((r) => digitScores(c, t, "d2", r, reach)), range(10, 99), []);
    if (n2) opts.push({ level: n2.n, layout: "d2", score: n2.s, margin: n2.margin, ...(colorOf(n2.color) ? { color: colorOf(n2.color) } : {}) });
  }
  if (tplOf("max").length) {
    const m = digitScores(c, t, "max", CELLS.max[0]!, reach);
    const red = m.get("redM") ?? -1, gold = m.get("goldM") ?? -1;
    opts.push({ level: "max", layout: "max", score: Math.max(red, gold), margin: 0, color: red >= gold ? "red" : "gold" });
  }
  opts.sort((a, b) => b.score - a.score);
  const best = opts[0];
  if (!best || best.score < CELL_MIN_SCORE) return undefined;
  // its lead: over the next number of its layout, and over the other layouts' best
  const other = opts[1]?.score ?? -Infinity;
  const out: CellLevel = { ...best, margin: Math.min(best.layout === "max" ? Infinity : best.margin, best.score - other) };
  // white letters (Lv.1) have no pictures of their own: the pixels tell
  if (!out.color && inkOf(c, t, best.layout) === "white") out.color = "white";
  return out;
}
