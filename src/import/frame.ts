/**
 * Finding the game in a screenshot (user 2026-12-09: screenshots from some phones didn't read). The game draws its
 * 640 x 960 frame centered in the space the phone gives it, scaled to its width (taller phones show more background
 * above and below) or, on wider screens, to its height. What differs from phone to phone:
 * - black status / navigation bars around the game (with the clock and icons on them), or a white gesture bar: they
 *   are not the game, so they are cut off first (`edgeBars`);
 * - a screenshot cut by hand (part of the top or bottom gone): the frame is searched for;
 * - a game in another language (or an older title): the title banner doesn't match, so the screen is told by where its
 *   unit portraits sit.
 */
import { classify, classifyByLayout, GAME_H, GAME_W, layoutScore, places, placesFit, TEAM_KINDS, titleScorer, type Place, type ScreenKind } from "./screens";
import { quickRank, rank, regionFeatures, type PortraitIndex } from "./portraits";

export interface Rect { x: number; y: number; w: number; h: number }
export interface Edges { top: number; bottom: number; left: number; right: number }

/** A pixel of a bar: black (dark mode bars, cut-outs) or white (light mode). */
const isBlack = (r: number, g: number, b: number) => Math.max(r, g, b) <= 28;
const isWhite = (r: number, g: number, b: number) => Math.min(r, g, b) >= 225;
/** The share of a line that must be the bar's color (the rest: the clock, icons, the gesture handle). */
const BAR_SHARE = 0.72;

/**
 * Black or white bars at a picture's edges (RGBA pixels, w x h): how many lines from each edge. A bar is a run of lines
 * of one of those colors starting at the edge; a run longer than a bar can be (20% of the height, 45% of the width:
 * pillarboxing) is the picture itself, not a bar.
 */
export function edgeBars(px: ArrayLike<number>, w: number, h: number): Edges {
  const color = (n: number, at: (i: number) => number): "black" | "white" | undefined => {
    let black = 0, white = 0;
    for (let i = 0; i < n; i++) {
      const o = at(i);
      const r = px[o]!, g = px[o + 1]!, b = px[o + 2]!;
      if (isBlack(r, g, b)) black++; else if (isWhite(r, g, b)) white++;
    }
    return black >= n * BAR_SHARE ? "black" : white >= n * BAR_SHARE ? "white" : undefined;
  };
  const row = (y: number) => color(w, (i) => (y * w + i) * 4);
  const col = (x: number) => color(h, (i) => (i * w + x) * 4);
  const run = (lines: number, line: (k: number) => "black" | "white" | undefined, min: number, cap: number) => {
    const first = line(0);
    if (!first) return 0;
    let k = 1;
    while (k < lines && line(k) === first) k++;
    return k > cap || k < min ? 0 : k;
  };
  const top = run(h, (k) => row(k), 1, h * 0.2);
  const bottom = run(h - top, (k) => row(h - 1 - k), 1, h * 0.2);
  // side bars only as pillarboxing (a few dark columns at a phone screenshot's edge are the game's: cutting them
  // changes the scale enough to miss the title, measured 2026-12-09)
  const left = run(w, (k) => col(k), w * 0.03, w * 0.45);
  const right = run(w - left, (k) => col(w - 1 - k), w * 0.03, w * 0.45);
  return { top, bottom, left, right };
}

/** The picture without its bars. */
export function gameArea(w: number, h: number, e: Edges): Rect {
  const r = { x: e.left, y: e.top, w: w - e.left - e.right, h: h - e.top - e.bottom };
  // whatever the bars, keep a sensible picture
  // (the sides can take a lot: a game pillarboxed on a wide screen keeps a quarter of it)
  return r.w >= w * 0.1 && r.h >= h * 0.5 ? r : { x: 0, y: 0, w, h };
}

/** The game's frame centered in an area (as the game draws it). */
export function centeredFrame(a: Rect): Rect {
  if (a.w / a.h < GAME_W / GAME_H) { const gh = a.w * 1.5; return { x: a.x, y: a.y + (a.h - gh) / 2, w: a.w, h: gh }; }
  const gw = a.h * (GAME_W / GAME_H);
  return { x: a.x + (a.w - gw) / 2, y: a.y, w: gw, h: a.h };
}

/**
 * Where the frame's top may be in a strip (the area drawn 640 px wide, `stripH` tall), in the strip's pixels: near the
 * middle for a whole screenshot; anywhere that leaves most of the frame in the picture for one cut by hand.
 */
export function frameOffsets(stripH: number): { center: number; near: [number, number]; wide: [number, number] } {
  const center = Math.round((stripH - GAME_H) / 2);
  return { center, near: [center - 48, center + 48], wide: [Math.round(-0.4 * GAME_H), Math.round(stripH - 0.6 * GAME_H)] };
}

/** How a screenshot was taken apart: for telling the user what went wrong when it didn't read. */
export interface FrameInfo {
  /** The screenshot's size. */
  w: number; h: number;
  /** Bars cut off. */
  bars: Edges;
  /** The frame wasn't where a whole screenshot has it (cut by hand). */
  cropped: boolean;
  /** How the screen was told: its title banner, or its unit places (a game in another language). */
  via: "title" | "units" | "none";
  /** Found where it always was (the whole picture's centered frame, by its title): read exactly as before. */
  asBefore?: boolean;
  /** The nearest screen by its title (for an unrecognized one). */
  nearest?: { kind: ScreenKind; score: number };
}

export interface Found { canvas: HTMLCanvasElement; kind: ScreenKind | "unknown"; score: number; info: FrameInfo }

/**
 * Thresholds as before (src/import/read.ts screenFound): a title from ~0.7, a layout from 0.7; in a picture that isn't
 * a whole screenshot more is asked of either (more places to go wrong).
 */
const TITLE_OK = 0.7, TITLE_WIDE_OK = 0.75, LAYOUT_OK = 0.7, LAYOUT_CUT_OK = 0.88;

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}
const ctx2d = (c: HTMLCanvasElement) => c.getContext("2d", { willReadFrequently: true })!;

/** The bars of a picture, measured on a small copy (fast; a few px off at most, the search below absorbs it). */
function barsOf(src: CanvasImageSource, w: number, h: number): Edges {
  const k = Math.min(1, 300 / w);
  const sw = Math.max(1, Math.round(w * k)), sh = Math.max(1, Math.round(h * k));
  const c = canvas(sw, sh);
  const ctx = ctx2d(c);
  ctx.drawImage(src, 0, 0, sw, sh);
  const e = edgeBars(ctx.getImageData(0, 0, sw, sh).data, sw, sh);
  // back to the picture's pixels, a line further in (the bar's edge is blurred in the small copy)
  const up = (n: number) => (n ? Math.min(Math.round((n + 1) / k), Math.round(n / k) + 2) : 0);
  return { top: up(e.top), bottom: up(e.bottom), left: up(e.left), right: up(e.right) };
}

/** A frame-sized copy of the strip from `oy` (out of the picture: black). */
function cut(strip: HTMLCanvasElement, oy: number): HTMLCanvasElement {
  const c = canvas(GAME_W, GAME_H);
  const ctx = ctx2d(c);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, GAME_W, GAME_H);
  ctx.drawImage(strip, 0, -oy);
  return c;
}

/** The best offset in [a, b] by `score`, tried every `step` px, then to the px around the best. */
function search(a: number, b: number, step: number, score: (oy: number) => number): { oy: number; score: number } {
  let best = { oy: a, score: -Infinity };
  for (let oy = a; oy <= b; oy += step) { const s = score(oy); if (s > best.score) best = { oy, score: s }; }
  const fine = Math.max(1, Math.floor(step / 2));
  for (let oy = best.oy - step + fine; oy < best.oy + step; oy += fine) {
    if (oy === best.oy) continue;
    const s = score(oy);
    if (s > best.score) best = { oy, score: s };
  }
  return best;
}

/** A few places of each team layout (up to 6, spread over its teams), for the search below. */
const probes = (kind: ScreenKind): Place[] => { const ps = places(kind); const k = Math.ceil(ps.length / 6); return ps.filter((_, i) => i % k === 0); };

/**
 * Where the frame's top is (in [a, b]) by the unit places, and which team layout. A portrait 4 px off already matches
 * much worse (0.9 -> 0.6), so: every 8 px each probe place is matched against every portrait (the slow part), keeping
 * its best 40; each layout's best three such offsets are then tried every 2 px around them, only against the portraits
 * kept there and at the offsets next to it. A layout's score: screens.ts placesFit of its probes.
 */
export function alignLayout(idx: PortraitIndex, strip: HTMLCanvasElement, a: number, b: number, kinds: ScreenKind[]): { kind: ScreenKind; oy: number; score: number } {
  return alignCandidates(idx, strip, a, b, kinds)[0] ?? { kind: kinds[0]!, oy: a, score: -Infinity };
}

/**
 * alignLayout's best spots (best first; at most `n`, each a layout's best within 8 px): the probes are only some of the
 * places, and an empty one among them can put the right spot a little behind a wrong one (a single row fitting well).
 */
export function alignCandidates(idx: PortraitIndex, strip: HTMLCanvasElement, a: number, b: number, kinds: ScreenKind[], n = 5, minRows = 2): { kind: ScreenKind; oy: number; score: number }[] {
  const feats = (p: Place, oy: number) => regionFeatures(strip, p.x, p.y + oy, p.size, p.size, idx);
  // a place (nearly) outside the picture doesn't count: a cut-out can hold only some rows. At least 3 must be inside,
  // in `minRows` rows (one row of 8 units fits any layout's row of 8)
  const inside = (p: Place, oy: number) => p.y + oy >= -4 && p.y + oy + p.size <= strip.height + 4;
  const fit = (ps: Place[], ss: (number | undefined)[]) => {
    const scored = ps.flatMap((p, j) => (ss[j] === undefined ? [] : [{ y: p.y, s: ss[j]! }]));
    const rows = new Set(scored.map((x) => x.y)).size, all = new Set(ps.map((p) => p.y)).size;
    return scored.length >= 3 && rows >= Math.min(minRows, all) ? placesFit(scored, 1) : -Infinity;
  };
  const found: { kind: ScreenKind; oy: number; score: number }[] = [];
  for (const kind of kinds) {
    const ps = probes(kind);
    const coarse: { oy: number; score: number; among: number[][] }[] = [];
    for (let oy = a; oy <= b + 7; oy += 8) {
      const at = Math.min(oy, b);
      const ranks = ps.map((p) => (inside(p, at) ? quickRank(idx, feats(p, at), 40) : undefined));
      coarse.push({ oy: at, score: fit(ps, ranks.map((r) => r?.[0]?.[1])), among: ranks.map((r) => r?.map(([i]) => i) ?? []) });
    }
    const order = coarse.map((c, k) => k).filter((k) => coarse[k]!.score > -Infinity).sort((x, y) => coarse[y]!.score - coarse[x]!.score);
    for (const k of order.slice(0, 4)) {
      const c = coarse[k]!;
      let best = { kind, oy: c.oy, score: -Infinity };
      const among = ps.map((_, j) => [...new Set([k - 1, k, k + 1].flatMap((n) => coarse[n]?.among[j] ?? []))]);
      for (let oy = Math.max(a, c.oy - 8); oy <= Math.min(b, c.oy + 8); oy += 2) {
        const score = fit(ps, ps.map((p, j) => {
          if (!inside(p, oy)) return undefined;
          const r = among[j]!.length ? rank(idx, feats(p, oy), 1, among[j]) : quickRank(idx, feats(p, oy), 1);
          return r[0]?.[1];
        }));
        if (score > best.score) best = { kind, oy, score };
      }
      if (best.score > -Infinity) found.push(best);
    }
  }
  found.sort((x, y) => y.score - x.score);
  const out: typeof found = [];
  for (const f of found) if (!out.some((o) => o.kind === f.kind && Math.abs(o.oy - f.oy) <= 8)) out.push(f);
  return out.slice(0, n);
}

/** The picture's game area (bars cut off) drawn 640 px wide: the frame is a 960 px tall window of it. */
function stripOf(src: CanvasImageSource, w: number, h: number) {
  const bars = barsOf(src, w, h);
  const area = gameArea(w, h, bars);
  const stripH = Math.max(1, Math.round(area.h * (GAME_W / area.w)));
  const strip = canvas(GAME_W, stripH);
  const sctx = ctx2d(strip);
  sctx.imageSmoothingEnabled = true; sctx.imageSmoothingQuality = "high";
  sctx.drawImage(src, area.x, area.y, area.w, area.h, 0, 0, GAME_W, stripH);
  return { bars, area, strip, stripH };
}

/**
 * Where a cut-out's frame can be: anywhere that leaves 160 px of it in the picture (a cut-out of one row of units: the
 * user's 2026-12-09 Japanese team edit, its top row only).
 */
const cutRange = (stripH: number, off: { wide: [number, number] }): [number, number] =>
  [Math.min(off.wide[0], 160 - GAME_H), Math.max(off.wide[1], stripH - 160)];

/**
 * A screenshot read as the screen the user picked (one that wasn't recognized): a team screen's frame is looked for by
 * its places anywhere; other screens (and a team screen whose places aren't found) get the centered frame.
 */
export function frameAs(idx: PortraitIndex, src: CanvasImageSource, w: number, h: number, kind: ScreenKind): HTMLCanvasElement | undefined {
  if (!TEAM_KINDS.includes(kind)) return undefined;
  const { strip, stripH } = stripOf(src, w, h);
  const [a, b] = cutRange(stripH, frameOffsets(stripH));
  let best = { oy: 0, score: -Infinity };
  for (const at of alignCandidates(idx, strip, a, b, [kind], 5, 1)) {
    for (const oy of [at.oy, at.oy - 2, at.oy + 2]) {
      const score = layoutScore(idx, strip, kind, oy, 1);
      if (score > best.score) best = { oy, score };
    }
  }
  return best.score >= 0.6 ? cut(strip, best.oy) : undefined;
}

/**
 * The game frame of a screenshot and which screen it shows. The frame is looked for near where a whole screenshot has
 * it, by the title banner, then by the unit places; then anywhere (a screenshot cut by hand). A screen that isn't
 * found gets the centered frame (the user can still pick its kind).
 */
export function findScreen(idx: PortraitIndex, src: CanvasImageSource, w: number, h: number, cutKinds = TEAM_KINDS): Found {
  // the frame as it always was taken (centered in the whole picture): the screens' titles and readings were measured
  // on it, so a screenshot whose title is found there reads exactly as before
  const plain = canvas(GAME_W, GAME_H);
  { const r = centeredFrame({ x: 0, y: 0, w, h }), ctx = ctx2d(plain); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high"; ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, GAME_W, GAME_H); }
  const first = classify(plain);
  const none: Edges = { top: 0, bottom: 0, left: 0, right: 0 };
  if (first.score >= TITLE_OK) return { canvas: plain, kind: first.kind, score: first.score, info: { w, h, bars: none, cropped: false, via: "title", asBefore: true } };

  const { bars, area, strip, stripH } = stripOf(src, w, h);
  const info: FrameInfo = { w, h, bars, cropped: false, via: "none" };

  // a wide picture: a tablet (frame fitted to the height, as the game draws it there) or a cut-out of a phone's; the
  // tablet reading is tried first, the phone's after
  const tall = area.w / area.h < GAME_W / GAME_H + 0.01;
  let tablet: HTMLCanvasElement | undefined;
  // (tablets are 3:4 at the widest; a wider picture is a cut-out)
  if (!tall && area.w / area.h <= 0.8) {
    const r = centeredFrame(area);
    tablet = canvas(GAME_W, GAME_H);
    const ctx = ctx2d(tablet);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, GAME_W, GAME_H);
    const t = classify(tablet);
    if (t.score >= TITLE_OK) return { canvas: tablet, kind: t.kind, score: t.score, info: { ...info, via: "title" } };
  }

  const off = frameOffsets(stripH);
  const whole = tall && stripH >= GAME_H - 8;
  const done = (oy: number, kind: ScreenKind, score: number, via: "title" | "units"): Found => {
    // the Assault VS screen's title looks like Confirm Opponent's: its places tell them apart
    if (via === "title" && (kind === "vs" || kind === "vsAssault")) {
      const other = kind === "vs" ? "vsAssault" : "vs";
      if (layoutScore(idx, strip, other, oy) > layoutScore(idx, strip, kind, oy) + 0.05) kind = other;
    }
    if (kind === "vsAssault") {
      const d = bossOrUnits(idx, strip, oy);
      if (d !== undefined) { kind = "vs"; oy += d; }
    } else if (kind === "vs" && via === "units" && bossOrUnits(idx, strip, oy) === undefined) {
      // no units where Confirm Opponent has its first 4 opponents: the Assault screen's boss picture
      const a = alignLayout(idx, strip, oy - 24, oy + 24, ["vsAssault"]);
      if (layoutScore(idx, strip, "vsAssault", a.oy) >= LAYOUT_OK) { kind = "vsAssault"; oy = a.oy; }
    }
    return { canvas: cut(strip, oy), kind, score, info: { ...info, via, cropped: !whole || Math.abs(oy - off.center) > 48 } };
  };

  // 1. the title, near the middle; then anywhere (cut by hand). Searched every px with the quick scorer, then the best
  // spot (and the px around it) checked with classify, whose scores the thresholds are for
  const quick = titleScorer(strip);
  const check = (oy: number) => {
    let best = { oy, ...classify(strip, oy) };
    for (const d of [-2, -1, 1, 2]) { const c = classify(strip, oy + d); if (c.score > best.score) best = { oy: oy + d, ...c }; }
    return best;
  };
  if (whole) {
    const t = check(search(off.near[0], off.near[1], 1, (oy) => quick(oy).score).oy);
    if (t.score >= TITLE_OK) return done(t.oy, t.kind, t.score, "title");
  }
  const tw = check(search(off.wide[0], off.wide[1], 1, (oy) => quick(oy).score).oy);
  if (tw.score >= (whole ? TITLE_WIDE_OK : TITLE_OK)) return done(tw.oy, tw.kind, tw.score, "title");

  // 2. the unit places (another language): near the middle; anywhere only for a cut-out (slow)
  // the best few spots by the probes, each checked with all the layout's places (and 2 px either side)
  const tryLayout = (a: number, b: number, ok: number, kinds: ScreenKind[]) => {
    let best: { oy: number; kind: ScreenKind; score: number } | undefined;
    for (const at of alignCandidates(idx, strip, a, b, kinds)) {
      for (const oy of [at.oy, at.oy - 2, at.oy + 2]) {
        const lay = classifyByLayout(idx, strip, oy);
        if (lay && lay.score >= ok && (!best || lay.score > best.score)) best = { oy, ...lay };
      }
    }
    return best;
  };
  // a whole screenshot's frame is nearly always where it's drawn (bars cut off): a clear fit there needs no search. The
  // frame as it always was taken (bars and all) is kept when its places fit as well (Assault / Defense Edit: read exactly
  // as before); with bars it can fit the wrong layout (the 2026-12-09 report: Confirm Opponent taken for Assault VS)
  const was = whole ? classifyByLayout(idx, plain) : undefined;
  const at = whole ? classifyByLayout(idx, strip, off.center) : undefined;
  const vsCheck = (c: HTMLCanvasElement, k: ScreenKind): ScreenKind => (k === "vsAssault" && bossOrUnits(idx, c, 0) !== undefined ? "vs" : k);
  if (was && was.score >= 0.8 && (!at || was.score >= at.score - 0.01)) return { canvas: plain, kind: vsCheck(plain, was.kind), score: was.score, info: { ...info, via: "units" } };
  if (at && at.score >= 0.8) return done(off.center, at.kind, at.score, "units");
  // near the middle: a clear fit ends the search; a fair one (0.7) is kept, unless one further away fits better
  const near = whole ? tryLayout(off.near[0] + 8, off.near[1] - 8, LAYOUT_OK, TEAM_KINDS) : undefined;
  if (near && near.score >= 0.85) return done(near.oy, near.kind, near.score, "units");
  if (tablet) {
    const lay = classifyByLayout(idx, tablet);
    if (lay && lay.score >= LAYOUT_OK) return { canvas: tablet, kind: vsCheck(tablet, lay.kind), score: lay.score, info: { ...info, via: "units" } };
  }
  // anywhere: a cut-out, or a whole-looking picture cut by hand (a phone with a tall screen, its top gone; then within
  // 220 px: further, a frame a whole row of units off can fit as well)
  const far = whole
    ? tryLayout(Math.max(off.wide[0], off.center - 220), Math.min(off.wide[1], off.center + 220), LAYOUT_CUT_OK, cutKinds)
    : tryLayout(...cutRange(stripH, off), LAYOUT_CUT_OK, cutKinds);
  const lay = far && (!near || far.score > near.score) ? far : near;
  if (lay) return done(lay.oy, lay.kind, lay.score, "units");

  // 3. not found: the centered frame, with the nearest title for the user (a weak title still counts, as before)
  const c = tablet ?? cut(strip, off.center);
  const cl = classify(c);
  const nearest = { kind: cl.kind, score: Math.max(cl.score, tw.score) };
  return { canvas: c, kind: cl.score >= 0.55 ? cl.kind : "unknown", score: cl.score, info: { ...info, cropped: !whole, nearest } };
}

/**
 * Where the Assault VS screen has its boss picture, Confirm Opponent has 4 more opponent units: if units fit there
 * (within 24 px: a frame a little off can fit the Assault layout better), it's Confirm Opponent. Gives how far off
 * (Confirm Opponent's frame: `oy` + it), or undefined (the boss picture: real Assault screens score 0.64 at most).
 */
function bossOrUnits(idx: PortraitIndex, c: HTMLCanvasElement, oy: number): number | undefined {
  const left = places("vs").filter((p) => p.group === "opponent" && p.index < 4);
  let best = { d: 0, s: -Infinity };
  for (let d = -24; d <= 24; d += 2) {
    const ss = left.map((p) => quickRank(idx, regionFeatures(c, p.x, p.y + oy + d, p.size, p.size, idx), 1)[0]![1]).sort((a, b) => b - a);
    const s = (ss[0]! + ss[1]! + ss[2]!) / 3;
    if (s > best.s) best = { d, s };
  }
  return best.s >= 0.8 ? best.d : undefined;
}

/**
 * The frame of a video (a box recording): its bars cut off, then the centered frame (a recording is never cut by hand).
 * Side bars are measured again at full size: the box's columns are at fixed places, so a frame a few px too narrow
 * (an emulator's pillarbox, 2026-12-12) moves the right-hand tiles off their portraits.
 */
export function videoFrame(src: CanvasImageSource, w: number, h: number): Rect {
  return centeredFrame(gameArea(w, h, exactSides(src, w, h, barsOf(src, w, h))));
}

/**
 * Side bars to the px: on rows spread over the picture, the first and last columns near the measured edges with
 * anything that isn't black. Unchanged where there's no side bar.
 */
function exactSides(src: CanvasImageSource, w: number, h: number, e: Edges): Edges {
  if (!e.left && !e.right) return e;
  const rows = 48, reach = Math.ceil(w / 300) + 4;
  const c = canvas(w, rows);
  const ctx = ctx2d(c);
  const top = e.top, span = Math.max(1, h - e.top - e.bottom);
  for (let i = 0; i < rows; i++) ctx.drawImage(src, 0, Math.floor(top + ((i + 0.5) * span) / rows), w, 1, 0, i, w, 1);
  const d = ctx.getImageData(0, 0, w, rows).data;
  const lit = (x: number) => { for (let r = 0; r < rows; r++) { const o = (r * w + x) * 4; if (Math.max(d[o]!, d[o + 1]!, d[o + 2]!) > 24) return true; } return false; };
  const out = { ...e };
  if (e.left) { for (let x = Math.max(0, e.left - reach); x <= Math.min(w - 1, e.left + reach); x++) if (lit(x)) { out.left = x; break; } }
  if (e.right) { const r0 = w - 1 - e.right; for (let x = Math.min(w - 1, r0 + reach); x >= Math.max(0, r0 - reach); x--) if (lit(x)) { out.right = w - 1 - x; break; } }
  return out;
}
