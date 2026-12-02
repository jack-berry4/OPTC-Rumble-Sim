/**
 * Telling copies of one unit apart in a box video (user, 2026-11-30: people keep extra low-level copies of the same
 * unit, and each is its own box entry). Frames of a scrolling box show the same tile on many frames and different
 * copies at different places, so every tile is given an instance key from where it sits in the whole scrolled box:
 * the scroll between two frames is the shift most of the repeated units agree on, and a tile's row in the scrolled
 * box is found from it (snapped to the grid, so the small errors of one shift never add up).
 */
export const BOX_PITCH = 112;

export interface TrackTile {
  /** The unit the tile matched. */
  id: number;
  /** Column 0-4. */
  col: number;
  /** The tile's top in the frame, px. */
  y: number;
}

export class BoxTracker {
  /** Counts up when a frame can't be tied to the one before (a jump): instances of different segments are never merged. */
  segment = 0;
  private prev?: { tiles: TrackTile[]; origin: number };
  private ref = 0;

  /** The instance key of each tile of the next frame, in order. */
  next(tiles: TrackTile[]): string[] {
    if (!tiles.length) return [];
    const shift = this.prev ? this.shiftFrom(this.prev.tiles, tiles) : undefined;
    let est: number;
    if (!this.prev) { this.ref = tiles[0]!.y % BOX_PITCH; est = 0; }
    else if (shift == null) { this.segment++; this.ref = tiles[0]!.y % BOX_PITCH; est = 0; }
    else est = this.prev.origin + shift;
    const rows = tiles.map((t) => Math.round((t.y + est - this.ref) / BOX_PITCH));
    // snap the origin to the grid: the mean of what each tile says it should be
    const origin = rows.reduce((a, r, i) => a + r * BOX_PITCH + this.ref - tiles[i]!.y, 0) / rows.length;
    this.prev = { tiles, origin };
    return tiles.map((t, i) => `${this.segment}|${t.id}|${t.col}|${rows[i]}`);
  }

  /** How far the content moved up since the last frame (px): the shift the most same-unit pairs agree on. */
  private shiftFrom(prev: TrackTile[], cur: TrackTile[]): number | undefined {
    const byKey = new Map<string, TrackTile[]>();
    for (const p of prev) { const k = `${p.id}|${p.col}`; byKey.set(k, [...(byKey.get(k) ?? []), p]); }
    const bins = new Map<number, number[]>();
    for (const c of cur) {
      for (const p of byKey.get(`${c.id}|${c.col}`) ?? []) {
        const s = p.y - c.y;
        if (Math.abs(s) > 700) continue;
        const b = Math.round(s / 6);
        bins.set(b, [...(bins.get(b) ?? []), s]);
      }
    }
    let best: { b: number; vals: number[] } | undefined;
    for (const b of bins.keys()) {
      // neighbors count too (a shift on a bin's edge); a tie goes to the smaller shift
      const vals = [b - 1, b, b + 1].flatMap((k) => bins.get(k) ?? []);
      if (!best || vals.length > best.vals.length || (vals.length === best.vals.length && Math.abs(b) < Math.abs(best.b))) best = { b, vals };
    }
    if (!best || best.vals.length < Math.min(2, prev.length, cur.length)) return undefined;
    return best.vals.reduce((x, y) => x + y, 0) / best.vals.length;
  }
}

/** One scanned instance of a unit (a box tile, followed over the frames it was on). */
export interface Instance { key: string; segment: number; id: number; score: number; frames: number }

/**
 * Which instances are real copies. The best one of a unit is always kept; further ones only when they were matched
 * surely (a misread tile mid-scroll isn't a copy) on several frames, all from the same stretch of the video.
 */
export function realCopies<T extends Instance>(list: T[], sure = 0.8, minFrames = 3): T[] {
  const byId = new Map<number, T[]>();
  for (const x of list) byId.set(x.id, [...(byId.get(x.id) ?? []), x]);
  const out: T[] = [];
  for (const group of byId.values()) {
    const good = group.filter((x) => x.score >= sure && x.frames >= minFrames);
    if (!good.length) { out.push(group.reduce((a, b) => (b.score > a.score ? b : a))); continue; }
    const bySeg = new Map<number, T[]>();
    for (const x of good) bySeg.set(x.segment, [...(bySeg.get(x.segment) ?? []), x]);
    let pick: T[] = [];
    for (const g of bySeg.values()) if (g.length > pick.length || (g.length === pick.length && g.reduce((a, b) => a + b.score, 0) > pick.reduce((a, b) => a + b.score, 0))) pick = g;
    out.push(...pick);
  }
  return out;
}
