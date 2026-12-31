import type { Vec } from "../engine/grid";
import type { Side } from "../engine/types";

/**
 * The battle field as the game has it (2026-12-30): one grid shared by both teams, 14 columns (i, toward the enemy's
 * side) by 6 rows (j, toward the bottom of the screen). Every distance and range rule of the game is measured here, so
 * the simulator is too; positions are kept in the replay's px (UNIT px per field unit) only for drawing and walking.
 * [C game code + captures 2026-12-20: 50 battle starts, every resting spot]. src/engine/grid.ts is the older grid
 * measured on videos (its enemy tiles were ~44 px too low); the frozen classic engine still uses it.
 */
export interface Cell { i: number; j: number }
export const COLS = 14, ROWS = 6;
/** Replay px per field unit (the battle-start zoom of a 1080x1920 recording). */
export const UNIT = 1.843;
/** Field point drawn at (540, 668), the middle of the replay's field: the middle of the two start formations. */
const MID = { x: 460, y: 158 };

/** Field coordinates (y up). */
const toField = (p: Vec): Vec => ({ x: MID.x + (p.x - 540) / UNIT, y: MID.y - (p.y - 668) / UNIT });
const toPx = (x: number, y: number): Vec => ({ x: 540 + (x - MID.x) * UNIT, y: 668 - (y - MID.y) * UNIT });

/** Way a side faces along the columns. */
export const ahead = (side: Side) => (side === "atk" ? 1 : -1);
const ROW_X = 46.6651;
export const cellPos = (c: Cell): Vec => toPx(Math.trunc(10 + 55 * (c.i - 1) + ROW_X * (c.j - 1)), 150 + 8 * (c.i - 1) - 20 * (c.j - 1));
export const inField = (c: Cell) => c.i >= 1 && c.i <= COLS && c.j >= 1 && c.j <= ROWS;
/** Every tile in the game's order: column by column. */
export const CELLS: readonly Cell[] = Array.from({ length: COLS * ROWS }, (_, k) => ({ i: Math.floor(k / ROWS) + 1, j: (k % ROWS) + 1 }));
const CELL_POS: readonly Vec[] = CELLS.map(cellPos);
export const cellKey = (c: Cell) => (c.i - 1) * ROWS + c.j - 1;
export const sameCell = (a: Cell, b: Cell) => a.i === b.i && a.j === b.j;
/** The tile a point belongs to [C game code 2026-12-31]: the one with the smallest range distance, the first in tile order
 *  on a tie; a tile's place across is a whole number there. */
export function nearestCell(p: Vec): Cell {
  const f = toField(p);
  let best = 0, least = Infinity;
  for (let k = 0; k < CELLS.length; k++) {
    const dx = (f.x - TILE_X[k]!) / 46.665, dy = (f.y - TILE_Y[k]!) / 29.5, d = dx * dx + dy * dy;
    if (d < least - 1e-9) { least = d; best = k; }
  }
  return { i: CELLS[best]!.i, j: CELLS[best]!.j };
}
const TILE_X = CELL_POS.map((p) => Math.trunc(toField(p).x + 1e-6)), TILE_Y = CELL_POS.map((p) => Math.round(toField(p).y));

/** Steps of one straight move: 15 field units a step, to the nearest whole step, at least one [C game code 2026-12-31]. */
export const moveSteps = (a: Vec, b: Vec) => Math.max(1, Math.floor(Math.hypot(a.x - b.x, a.y - b.y) / UNIT / 15 + 0.5));

/** The eight tiles around one, in the order the route search looks at them. */
const AROUND = [[1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1], [0, 1], [0, -1]] as const;
/** For each goal and tile: the tiles around it, the nearest to the goal first (made when first needed). */
const TOWARD: (Int8Array[] | undefined)[] = [];
function toward(goal: number): Int8Array[] {
  const g = CELLS[goal]!, far = (c: Cell) => Math.hypot(c.i - g.i, c.j - g.j);
  return (TOWARD[goal] ??= CELLS.map((c) => Int8Array.from(AROUND.map(([x, y]) => ({ i: c.i + x, j: c.j + y })).filter(inField)
    .map((n, k) => ({ n, k, d: far(n) })).sort((a, b) => a.d - b.d || a.k - b.k).map((x) => cellKey(x.n)))));
}
const seen = new Int16Array(COLS * ROWS), qTile = new Int8Array(4096), qFrom = new Int16Array(4096), qCost = new Int16Array(4096);
/**
 * The tiles a unit walks through, the goal last, its own tile left out [C game code 2026-12-31]: the way with the fewest
 * tiles, looked for tile by tile outward, the free tiles nearest the goal first, then the taken ones (a taken tile counts
 * as 100 more). It doesn't pass the enemy's front column `line` except straight along a column, nor turn back.
 */
export function route(from: Cell, to: Cell, side: Side, line: number, taken: Uint8Array): Cell[] {
  const a = cellKey(from), goal = cellKey(to);
  if (a === goal || taken[goal]) return []; // (a taken goal is never found: straight there, no tile by tile)
  const near = toward(goal);
  seen.fill(0);
  let end = 1, found = -1;
  qTile[0] = a; qFrom[0] = -1; qCost[0] = 0;
  search: for (let q = 0; q < end; q++) {
    const n = qTile[q]!, prev = qFrom[q]! < 0 ? -1 : qTile[qFrom[q]!]!, prevCol = prev < 0 ? -1 : CELLS[prev]!.i, list = near[n]!;
    for (let pass = 0; pass < 2; pass++) for (let k = 0; k < list.length; k++) {
      const m = list[k]!;
      if (taken[m] !== pass) continue;
      if (m === goal) { found = q; break search; }
      const col = CELLS[m]!.i;
      if (col === prevCol ? m === prev : side === "atk" ? col > line : col < line) continue;
      const cost = qCost[q]! + (pass ? 101 : 1);
      if ((seen[m] && seen[m]! <= cost) || end >= qTile.length) continue;
      seen[m] = cost;
      qTile[end] = m; qFrom[end] = q; qCost[end] = cost; end++;
    }
  }
  const way: Cell[] = [to];
  for (let q = found; q > 0; q = qFrom[q]!) way.push(CELLS[qTile[q]!]!);
  return way.reverse();
}
/** Start tiles by slot [C captures]. */
export const START_CELLS: Record<Side, readonly Cell[]> = {
  atk: [{ i: 6, j: 2 }, { i: 6, j: 3 }, { i: 6, j: 4 }, { i: 5, j: 4 }, { i: 5, j: 2 }],
  def: [{ i: 9, j: 2 }, { i: 9, j: 3 }, { i: 9, j: 4 }, { i: 10, j: 4 }, { i: 10, j: 2 }],
};

/** How far along the field a point is (whole field units across): the front-most enemy is the one nearest your side. */
export const front = (side: Side, p: Vec) => Math.trunc(toField(p).x + 1e-6) * ahead(side);

/** Straight distance as the game compares it to find the closest enemy: whole field units, then hundredths. */
export function plainDist(a: Vec, b: Vec): number {
  const p = toField(a), q = toField(b);
  return Math.trunc(Math.hypot(whole(p.x) - whole(q.x), whole(p.y) - whole(q.y)) * 100);
}
/** Whole units, forgiving the float specks of the px round trip. */
const whole = (v: number) => Math.trunc(v + 1e-6);

// ---------------------------------------------------------------------------------------------------------------
// Ranges
// ---------------------------------------------------------------------------------------------------------------
/** Distance in range units: 1 = one tile along a row or a column, 1.8 / 0.8 = the two diagonals (the tiles are slanted). */
export function rangeDist(a: Vec, b: Vec): number {
  return Math.hypot((a.x - b.x) / UNIT / 46.665, (a.y - b.y) / UNIT / 29.5) / 1.208155;
}
export type RangeDir = "radial" | "forward" | "sideways";
export type RangeSize = "small" | "medium" | "large";
/** Range numbers [C battle data], except sideways medium [L: hits up to 2.5, not at 3.3], sideways large and forward small [A]. */
export const RANGE: Record<RangeDir, Record<RangeSize, number>> = {
  radial: { small: 1.2, medium: 2.3, large: 3.6 },
  forward: { small: 2, medium: 4, large: 6 },
  sideways: { small: 1, medium: 3, large: 5 },
};
/** A radial range is never shorter than this. */
export const MIN_RADIAL = 1.6;
/** Damage, healing and Forced Out reach this much further than every other effect. */
export const HIT_REACH = 1.2;

const EPS = 1e-6;
export function inRadius(from: Vec, p: Vec, range: number, f: number): boolean {
  return rangeDist(from, p) <= Math.max(range, MIN_RADIAL) * f + EPS;
}
/** Is `p` inside the range of a unit of `side` standing at `from`? `f`: HIT_REACH or 1. Always from where it stands. */
export function inRange(side: Side, from: Vec, p: Vec, dir: RangeDir, size: RangeSize, f: number): boolean {
  const range = RANGE[dir][size];
  if (dir === "radial") return inRadius(from, p, range, f);
  if (dir === "forward") {
    // a lane straight ahead: the point as far ahead as the target is must be close to the target
    if (rangeDist(from, p) > range * f + EPS) return false;
    return rangeDist(along(from, COL, ahead(side) * plain(from, p)), p) <= 1.5 * f + EPS;
  }
  // a lane along the row direction, one tile ahead
  const c = along(from, COL, ahead(side) * COL.len);
  if (rangeDist(c, p) > range * f + EPS) return false;
  const l = plain(c, p);
  return rangeDist(along(c, ROW, l), p) <= f + EPS || rangeDist(along(c, ROW, -l), p) <= f + EPS;
}
/**
 * How much of a special's damage or healing reaches a target beyond the plain range (they reach HIT_REACH times as far):
 * all of it inside the plain range, then less and less, down to nothing at the far edge [C game code 2026-12-30].
 */
export function edgeShare(side: Side, from: Vec, p: Vec, dir: RangeDir, size: RangeSize): number {
  if (inRange(side, from, p, dir, size, 1)) return 1;
  const r = dir === "radial" ? Math.max(RANGE.radial[size], MIN_RADIAL) : RANGE[dir][size];
  let over: number;
  if (dir === "radial") over = rangeDist(from, p) - r;
  else if (dir === "forward") {
    over = rangeDist(from, p) - r;
    if (over <= EPS) over = rangeDist(along(from, COL, ahead(side) * plain(from, p)), p) - 1.5;
  } else {
    const c = along(from, COL, ahead(side) * COL.len);
    over = rangeDist(c, p) - r;
    if (over <= EPS) { const l = plain(c, p); over = Math.min(rangeDist(along(c, ROW, l), p), rangeDist(along(c, ROW, -l), p)) - 1; }
  }
  return Math.min(1, Math.max(0, 1 - over / ((HIT_REACH - 1) * r)));
}
/** The same for a unit's own heal, whose reach is given in tiles. */
export function healShare(from: Vec, p: Vec, range: number): number {
  const r = Math.max(range, MIN_RADIAL), over = rangeDist(from, p) - r;
  return over <= EPS ? 1 : Math.min(1, Math.max(0, 1 - over / ((HIT_REACH - 1) * r)));
}
const step = (fx: number, fy: number) => {
  const len = Math.hypot(fx, fy);
  return { x: fx / len, y: -fy / len, len: len * UNIT };
};
const COL = step(55, 8), ROW = step(ROW_X, -20);
const plain = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
const along = (p: Vec, u: Vec, l: number): Vec => ({ x: p.x + u.x * l, y: p.y + u.y * l });

// ---------------------------------------------------------------------------------------------------------------
// Where a regular attack stops
// ---------------------------------------------------------------------------------------------------------------
/**
 * How close a unit goes for a regular attack: 0 right up to its target, 1 next to it, 2 from a little away. The game
 * sends it with each battle; it isn't in the game's files. Known from captured battles for the units below and for 88
 * more that are all 2, the value used for everyone else [A]. Luffy 2087, King 3137 (0) and Robin 4375 (1) come from
 * their stop distance on video [M].
 */
const CLOSE: Record<number, 0 | 1> = {
  1812: 0, 1982: 0, 2056: 0, 2087: 0, 3137: 0, 4295: 0, 4629: 0,
  30: 1, 37: 1, 63: 1, 215: 1, 399: 1, 434: 1, 722: 1, 1461: 1, 1768: 1, 1876: 1, 2015: 1, 2429: 1, 2452: 1, 3000: 1,
  3158: 1, 3458: 1, 3459: 1, 3480: 1, 4375: 1, 4443: 1, 4622: 1, 4664: 1, 4687: 1,
};
/** That distance as 0, 1 or 2; at 2 it also picks its tile two columns from its target instead of one [C game code + captures 2026-12-31]. */
export const keepsAway = (id: number) => CLOSE[Math.floor(id)] ?? 2;
/** Width of a unit by its size class [C]. */
const width = (size: number | undefined) => (size === 5 ? 180 : size === 4 ? 120 : 75);
/** Distance kept from the target, px, straight across at the target's height [C; captures: 53, 75, 122]. */
export function stopDistance(id: number, size: number | undefined, targetSize: number | undefined): number {
  const own = width(size), touch = (own + width(targetSize)) / 2, k = keepsAway(id);
  return UNIT * (k === 0 ? touch * 0.7 : k === 1 ? touch : Math.min(touch * 1.8, 160 - own / 2));
}
