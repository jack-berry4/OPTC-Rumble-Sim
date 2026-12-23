/**
 * The replay field's background animation, as data and pure functions (the page part is FieldBackdrop.tsx; the files
 * are built by scripts/build_field_art.py and scripts/build_assault_art.py from the game's .ssd layout files).
 *
 * The game's files are baked: each of their frames (45 or 60 a second, each file says) lists every cell already placed, so there is
 * nothing to interpolate between; what the scripts write is the same thing in a small form, played back here by a
 * clock instead of a frame counter.
 */

/** An image and where it sits, in game pixels. */
export interface Placed {
  href: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** [frame, value] points; the value between two is a straight line. */
export type Keys = number[][];

/** A stretch of frames a sprite is shown, with its opacity (`a`, default 1) and scale (`s`, default 1) over it. */
export interface Run {
  f: number;
  n: number;
  a?: Keys;
  s?: Keys;
}

export type Layer =
  /** A still image, or one that slides by (dx, dy) game px over each `period` seconds and starts over. */
  | (Placed & { scroll?: { dx: number; dy: number; period: number }; sprite?: undefined })
  /** A cell that comes and goes or fades / grows over a loop of `loop` frames; `pivot` is what it scales about. */
  | (Placed & { sprite: true; add?: boolean; pivot?: [number, number]; loop: number; runs: Run[] })
  /** Poses in turn, one per game frame (an empty href: nothing that frame), `frameS` seconds each. */
  | { name?: string; frames: Placed[]; frameS: number; phase?: number };

export interface Layout {
  /** The game's frame rate the sprites' frame numbers count in (default 45). */
  fps?: number;
  /** One still image of the whole map, or: */
  image?: Placed;
  /** Layers back to front. */
  layers?: Layer[];
  sprites: { name: string; frames: Placed[]; frameS: number; phase?: number }[];
}

/** The value of a [frame, value] curve at x (held before the first point and after the last). */
export function interp(keys: Keys, x: number): number {
  if (x <= keys[0]![0]!) return keys[0]![1]!;
  for (let i = 1; i < keys.length; i++) {
    const [x1, y1] = keys[i]!;
    if (x <= x1!) {
      const [x0, y0] = keys[i - 1]!;
      return x1 === x0 ? y1! : y0! + ((y1! - y0!) * (x - x0!)) / (x1! - x0!);
    }
  }
  return keys[keys.length - 1]![1]!;
}

/** A sprite's opacity and scale at a frame of its loop, or null while it's not shown. */
export function spriteAt(runs: Run[], frame: number): { a: number; s: number } | null {
  for (const r of runs) {
    if (frame < r.f || frame >= r.f + r.n) continue;
    const t = frame - r.f;
    const a = r.a ? interp(r.a, t) : 1;
    const s = r.s ? interp(r.s, t) : 1;
    return a > 0.003 && s > 0.003 ? { a, s } : null;
  }
  return null;
}

/** Which of a layer of poses is up at `t` seconds: an index into `frames`. */
export function poseAt(count: number, frameS: number, phase: number | undefined, t: number): number {
  return Math.floor(t / frameS + (phase ?? 0) + 1e-6) % count;
}

/**
 * The poses a layer shows over its loop, without repeats: `uniq` holds each picture once (by file), `seq` says which
 * one each game frame shows (-1: nothing that frame). Lets the page keep one image per picture and flip them on and
 * off instead of changing a source.
 */
export function distinctPoses(frames: Placed[]): { uniq: Placed[]; seq: number[] } {
  const uniq: Placed[] = [];
  const byKey = new Map<string, number>();
  const seq = frames.map((f) => {
    if (!f.href) return -1;
    const key = `${f.href}|${f.x}|${f.y}`;
    let i = byKey.get(key);
    if (i === undefined) {
      i = uniq.length;
      byKey.set(key, i);
      uniq.push(f);
    }
    return i;
  });
  return { uniq, seq };
}
