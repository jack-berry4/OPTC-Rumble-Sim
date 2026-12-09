/**
 * Reading the game's screens (docs/PLAN_MODES.md section 4). The game draws a 2:3 frame (640 x 960 at its own scale)
 * scaled to the screen's width on phones (taller phones add space above and below) or to its height on wider screens,
 * so every layout below is in that 640 x 960 frame, whatever the phone. Which screen a screenshot is comes from its
 * title banner (src/import/screenRefs.json, scripts/portraits/screen_refs.py).
 */
import refs from "./screenRefs.json";
import { matchTile, quickRank, rank, regionFeatures, type Match, type PortraitIndex } from "./portraits";

export type ScreenKind = "attackEdit" | "vs" | "vsAssault" | "gpTeam" | "gpOpponent" | "box" | "details" | "rumbleDetails";
export const SCREEN_NAMES: Record<ScreenKind, string> = {
  attackEdit: "Team edit (Attack / Defense / Assault Edit)",
  vs: "Confirm Opponent (VS)",
  vsAssault: "Confirm Assault Rumble Battle (VS)",
  gpTeam: "GP Team (your 3 teams)",
  gpOpponent: "GP Opponent Info (their 3 teams)",
  box: "Select Character (your box)",
  details: "Character Details (general status)",
  rumbleDetails: "Character Details (Rumble status)",
};
/** Grand Party screens: read only when that mode is released (src/features.ts); until then they count as unknown. */
export const GP_KINDS: ScreenKind[] = ["gpTeam", "gpOpponent"];
/** Screens with whole teams (fixed unit places). */
export const TEAM_KINDS: ScreenKind[] = ["attackEdit", "vs", "vsAssault", "gpTeam", "gpOpponent"];
/** Unit places that belong to the opponent (no cotton candy, LLB circle or key shown there). */
export const theirs = (kind: ScreenKind | "unknown", group: string) => group === "opponent" || kind === "gpOpponent";

export const GAME_W = 640, GAME_H = 960;

/** The game's frame inside a screenshot of w x h. */
export function gameRect(w: number, h: number) {
  if (w / h < 2 / 3) { const gh = w * 1.5; return { x: 0, y: (h - gh) / 2, w, h: gh }; }
  const gw = h * (2 / 3);
  return { x: (w - gw) / 2, y: 0, w: gw, h };
}

/** A screenshot (or video frame) redrawn as the game's 640 x 960 frame (`r`: where the frame is, if known). */
export function toGameCanvas(src: CanvasImageSource, w: number, h: number, r = gameRect(w, h)): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = GAME_W; c.height = GAME_H;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, GAME_W, GAME_H);
  return c;
}

type Ref = { box: number[]; w: number; h: number; fp: number[] };
const fpCanvases = new Map<number, HTMLCanvasElement>();
const SCREEN_REFS = (refs as { screens: Record<ScreenKind, Ref[]> }).screens;

/** Grayscale fingerprint of a box (moved down by `oy`), normalized (as screen_refs.py fp()). */
function fingerprint(c: HTMLCanvasElement, box: number[], w: number, h: number, oy = 0): Float32Array {
  // one small canvas per size (resizing one clears and reallocates it: slow when the frame is searched for)
  let t = fpCanvases.get(w * 1000 + h);
  if (!t) { t = document.createElement("canvas"); t.width = w; t.height = h; fpCanvases.set(w * 1000 + h, t); }
  const ctx = t.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(c, box[0]!, box[1]! + oy, box[2]! - box[0]!, box[3]! - box[1]!, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = 0.299 * px[i * 4]! + 0.587 * px[i * 4 + 1]! + 0.114 * px[i * 4 + 2]!;
  let m = 0;
  for (const v of a) m += v;
  m /= a.length;
  let sd = 0;
  for (const v of a) sd += (v - m) ** 2;
  sd = Math.sqrt(sd / a.length) + 1e-6;
  for (let i = 0; i < a.length; i++) a[i] = (a[i]! - m) / sd;
  return a;
}

/**
 * Which screen this is, from its title banner (best match and its score; under ~0.7 it is probably none of them).
 * `oy`: where the game frame starts in `c` (a taller picture searched for the frame, src/import/frame.ts).
 */
export function classify(c: HTMLCanvasElement, oy = 0): { kind: ScreenKind; score: number; scores: Record<ScreenKind, number> } {
  const scores = {} as Record<ScreenKind, number>;
  // most screens' titles sit in the same box: its fingerprint is taken once
  const fps = new Map<string, Float32Array>();
  for (const [kind, parts] of Object.entries(SCREEN_REFS) as [ScreenKind, Ref[]][]) {
    let s = 0;
    for (const p of parts) {
      const key = `${p.box.join()}/${p.w}x${p.h}`;
      let f = fps.get(key);
      if (!f) fps.set(key, f = fingerprint(c, p.box, p.w, p.h, oy));
      let d = 0;
      for (let i = 0; i < f.length; i++) d += f[i]! * p.fp[i]!;
      s += d / f.length;
    }
    scores[kind] = s / parts.length;
  }
  const kind = (Object.keys(scores) as ScreenKind[]).reduce((a, b) => (scores[b] > scores[a] ? b : a));
  return { kind, score: scores[kind], scores };
}

/**
 * `classify` for searching a tall picture for its frame (src/import/frame.ts): the picture's gray levels are summed
 * once (an integral image), then each title box's fingerprint is box averages of it, at any offset, without drawing.
 * Close to classify's (the browser's resize) but not the same: the offset it finds is checked with classify.
 */
export function titleScorer(c: HTMLCanvasElement): (oy: number) => { kind: ScreenKind; score: number } {
  const w = c.width, h = c.height, W = w + 1;
  const px = c.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const sum = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      row += 0.299 * px[o]! + 0.587 * px[o + 1]! + 0.114 * px[o + 2]!;
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1]! + row;
    }
  }
  const clampX = (x: number) => Math.max(0, Math.min(w, Math.round(x))), clampY = (y: number) => Math.max(0, Math.min(h, Math.round(y)));
  /** The mean gray of a box (outside the picture: black, as a drawing would give). */
  const mean = (x0: number, y0: number, x1: number, y1: number) => {
    const a = clampX(x0), b = clampY(y0), cx = clampX(x1), d = clampY(y1);
    const area = Math.max(1, Math.round(x1) - Math.round(x0)) * Math.max(1, Math.round(y1) - Math.round(y0));
    return cx > a && d > b ? (sum[d * W + cx]! - sum[b * W + cx]! - sum[d * W + a]! + sum[b * W + a]!) / area : 0;
  };
  const fpAt = (box: number[], fw: number, fh: number, oy: number) => {
    const [x0, y0, x1, y1] = box as [number, number, number, number];
    const cw = (x1 - x0) / fw, ch = (y1 - y0) / fh;
    const a = new Float32Array(fw * fh);
    for (let j = 0; j < fh; j++) for (let i = 0; i < fw; i++) a[j * fw + i] = mean(x0 + i * cw, y0 + oy + j * ch, x0 + (i + 1) * cw, y0 + oy + (j + 1) * ch);
    let m = 0;
    for (const v of a) m += v;
    m /= a.length;
    let sd = 0;
    for (const v of a) sd += (v - m) ** 2;
    sd = Math.sqrt(sd / a.length) + 1e-6;
    for (let k = 0; k < a.length; k++) a[k] = (a[k]! - m) / sd;
    return a;
  };
  return (oy) => {
    const fps = new Map<string, Float32Array>();
    let best = { kind: "attackEdit" as ScreenKind, score: -Infinity };
    for (const [kind, parts] of Object.entries(SCREEN_REFS) as [ScreenKind, Ref[]][]) {
      let s = 0;
      for (const p of parts) {
        const key = `${p.box.join()}/${p.w}x${p.h}`;
        let f = fps.get(key);
        if (!f) fps.set(key, f = fpAt(p.box, p.w, p.h, oy));
        let d = 0;
        for (let k = 0; k < f.length; k++) d += f[k]! * p.fp[k]!;
        s += d / f.length;
      }
      s /= parts.length;
      if (s > best.score) best = { kind, score: s };
    }
    return best;
  };
}

/** A unit place on a screen: where its portrait is, and what it is (team / position). */
export interface Place { x: number; y: number; size: number; group: string; index: number }

const ROW8 = [26, 98, 170, 242, 314, 402, 474, 546];
/** Unit places of the fixed-layout screens (measured on 1080 x 2400 and 900 x 2000 screenshots, 2026-11-22 / 23). */
export function places(kind: ScreenKind): Place[] {
  switch (kind) {
    case "attackEdit": return [
      ...[28, 146, 264, 382, 500].map((x, i) => ({ x, y: 345, size: 112, group: "team", index: i })),
      ...[28, 146, 264].map((x, i) => ({ x, y: 619, size: 112, group: "team", index: 5 + i })),
    ];
    case "vs": return [
      ...ROW8.map((x, i) => ({ x, y: 353, size: 68, group: "opponent", index: i })),
      ...ROW8.map((x, i) => ({ x, y: 705, size: 68, group: "team", index: i })),
    ];
    // Assault Rumble: 4 boss places (right of the boss picture), your 8 below
    case "vsAssault": return [
      ...[316, 404, 476, 548].map((x, i) => ({ x, y: 350, size: 70, group: "opponent", index: i })),
      ...ROW8.map((x, i) => ({ x, y: 720, size: 68, group: "team", index: i })),
    ];
    case "gpTeam": return [452, 613, 773].flatMap((y, t) => ROW8.map((x, i) => ({ x, y, size: 68, group: `team${t + 1}`, index: i })));
    case "gpOpponent": return [414, 574, 734].flatMap((y, t) => ROW8.map((x, i) => ({ x, y, size: 68, group: `team${t + 1}`, index: i })));
    case "details": return [{ x: 12, y: 662, size: 88, group: "unit", index: 0 }];
    default: return [];
  }
}

/**
 * How well a layout's places fit, from each place's best portrait score: the best 4 places' mean (teams can have empty
 * places), averaged with the rows' fit (each row's best `per` places' mean, averaged over the rows). The rows matter:
 * the layouts differ mostly in how far apart their rows are (Confirm Opponent and the Assault VS screen: only the lower
 * row's 15 px), and a frame a whole row off fits one row well (user 2026-12-09: a VS screen a few px low was taken for
 * the Assault one).
 */
export function placesFit(scored: { y: number; s: number }[], per = 2): number {
  const all = scored.map((x) => x.s).sort((a, b) => b - a).slice(0, 4);
  const top4 = all.reduce((a, b) => a + b, 0) / Math.max(1, all.length);
  const by = new Map<number, number[]>();
  for (const x of scored) { const l = by.get(x.y) ?? []; l.push(x.s); by.set(x.y, l); }
  let rows = 0;
  for (const l of by.values()) { l.sort((a, b) => b - a); const top = l.slice(0, per); rows += top.reduce((a, b) => a + b, 0) / top.length; }
  return by.size ? (top4 + rows / by.size) / 2 : 0;
}

/**
 * How well a team layout fits at `oy` (where the game frame starts in `c`): placesFit of its places' best matches.
 * Places outside `c` don't count (a cut-out of some rows); it doesn't fit with fewer than 3 inside, or fewer than
 * `minRows` rows (a single row of 8 units fits every layout's row of 8).
 */
export function layoutScore(idx: PortraitIndex, c: HTMLCanvasElement, kind: ScreenKind, oy = 0, minRows = 2): number {
  const all = places(kind), ps = all.filter((p) => p.y + oy >= -4 && p.y + oy + p.size <= c.height + 4);
  if (ps.length < 3 || new Set(ps.map((p) => p.y)).size < Math.min(minRows, new Set(all.map((p) => p.y)).size)) return 0;
  return placesFit(ps.map((p) => ({ y: p.y, s: quickRank(idx, regionFeatures(c, p.x, p.y + oy, p.size, p.size, idx), 1)[0]![1] })));
}

/**
 * Screens whose title isn't one of the known banners (Defense / Assault Edit, Opponent Info, the Assault VS marquee,
 * and every screen of a game in another language): the team layout whose places hold the best-matching portraits.
 */
export function classifyByLayout(idx: PortraitIndex, c: HTMLCanvasElement, oy = 0): { kind: ScreenKind; score: number } | undefined {
  let best: { kind: ScreenKind; score: number } | undefined;
  for (const kind of TEAM_KINDS) {
    const score = layoutScore(idx, c, kind, oy);
    if (!best || score > best.score) best = { kind, score };
  }
  return best && best.score >= 0.7 ? best : undefined;
}

/** Box screen: the grid's columns (5, always) and rows; the rows scroll, so their offset is found per screenshot. */
const BOX = { x0: 24, pitch: 112, size: 112, top: 186, bottom: 812 };

/**
 * The box grid's row offset in this frame: the separators between tiles are darker than the tiles, so the offset
 * whose separator lines are darkest is the grid's.
 */
export function boxRows(c: HTMLCanvasElement): number[] {
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const x0 = BOX.x0, x1 = BOX.x0 + 5 * BOX.pitch;
  const img = ctx.getImageData(x0, 0, x1 - x0, GAME_H).data;
  const lum = new Float32Array(GAME_H);
  const w = x1 - x0;
  for (let y = 0; y < GAME_H; y++) {
    let s = 0;
    for (let x = 0; x < w; x += 2) { const o = (y * w + x) * 4; s += img[o]! + img[o + 1]! + img[o + 2]!; }
    lum[y] = s / (w / 2);
  }
  let best = 0, bestV = Infinity;
  for (let p = 0; p < BOX.pitch; p++) {
    let v = 0, n = 0;
    for (let y = p + BOX.top; y < BOX.bottom; y += BOX.pitch) { v += lum[y]! + lum[Math.min(GAME_H - 1, y + 1)]!; n += 2; }
    if (n && v / n < bestV) { bestV = v / n; best = p; }
  }
  // the darkest line is ~5 px above a tile's top (measured on the box video, 2026-11-22)
  const rows: number[] = [];
  for (let y = best + BOX.top + 5; y + BOX.size <= BOX.bottom; y += BOX.pitch) rows.push(y);
  return rows;
}

/**
 * The rows' exact offset: a portrait 4 px off already matches much worse (0.97 -> 0.6), so the row found from the
 * separators is moved by up to +-6 px to where one row's five portraits match best.
 */
export function alignBoxRows(idx: PortraitIndex, c: HTMLCanvasElement, rows: number[]): number[] {
  if (!rows.length) return rows;
  const y0 = rows[Math.floor(rows.length / 2)]!;
  let best = 0, bestS = -Infinity;
  for (let dy = -6; dy <= 6; dy += 2) {
    let s = 0;
    for (let col = 0; col < 5; col++) s += rank(idx, regionFeatures(c, BOX.x0 + col * BOX.pitch, y0 + dy, BOX.size, BOX.size, idx), 1)[0]![1];
    if (s > bestS) { bestS = s; best = dy; }
  }
  return rows.map((y) => y + best).filter((y) => y >= BOX.top && y + BOX.size <= BOX.bottom);
}

export function boxPlaces(c: HTMLCanvasElement, idx?: PortraitIndex): Place[] {
  const rows = idx ? alignBoxRows(idx, c, boxRows(c)) : boxRows(c);
  return rows.flatMap((y, r) => [0, 1, 2, 3, 4].map((col) => ({ x: BOX.x0 + col * BOX.pitch, y, size: BOX.size, group: `row${r}`, index: col })));
}

export interface TileRead extends Place { match: Match }

/** Read every unit place of a screen. */
export function readPlaces(idx: PortraitIndex, c: HTMLCanvasElement, ps: Place[], fast = false): TileRead[] {
  const opts = fast ? { reach: 2, sizes: [0] } : ps[0] && ps[0].size < 80 ? { reach: 4, sizes: [-2, 0, 2, 4] } : {};
  return ps.map((p) => ({ ...p, match: matchTile(idx, c, p.x, p.y, p.size, opts) }));
}

/** A match good enough to take without a look; below it the review shows it as unsure (or empty). */
export const SURE = 0.8;
/** Below this it is most likely not a unit (an empty place, a covered tile). */
export const EMPTY = 0.5;
