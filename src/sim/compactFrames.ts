import type { Frame, UnitSnapshot } from "../engine/types";

/** Deep equality of plain JSON-like values (numbers, strings, arrays, plain objects). */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  return true;
}

type Parts = Pick<UnitSnapshot, "buffs" | "buffEnds" | "buffSources" | "stats" | "statuses">;
const EMPTY_LIST = Object.freeze([]) as unknown as never[];
const EMPTY_OBJ = Object.freeze({});
const isEmptyObj = (o: object | undefined) => !!o && !Array.isArray(o) && Object.keys(o).length === 0;

/**
 * A shown battle's frames take a lot of memory: about 36 KB a frame at 10 frames a second, 20-60 MB a battle
 * (measured 2026-12-01). Most of it is the same small objects again in every frame (a unit's buffs, stats, statuses
 * and buff sources) and the same strings (the sources' labels). This shares them between frames: a part equal to the
 * same unit's part in the frame before becomes that object (parts without timers: an equal one from any earlier
 * frame), equal strings become one string. Measured on Nydato's default battle (54 s, 536 frames, node heap after GC):
 * 19.4 MB -> 5.6 MB, about 85 ms. The frames read exactly the same afterwards; the replay only reads them, never
 * changes them (the shared empty list / object are frozen, so a change would show up at once). Run once on a battle's
 * result, before it is kept.
 */
export function compactFrames(frames: Frame[]): Frame[] {
  const strs = new Map<string, string>();
  const str = <T extends string | undefined>(s: T): T => {
    if (s === undefined) return s;
    const got = strs.get(s);
    if (got !== undefined) return got as T;
    strs.set(s, s);
    return s;
  };
  const last = new Map<string, Parts>();
  const objs = new Map<string, unknown>();
  /** The previous frame's part when equal (or, `anywhere`, an earlier equal one), else this one; empty: one shared. */
  const keep = <T>(prev: T | undefined, cur: T, anywhere = false): T => {
    if (cur === undefined) return cur;
    if (Array.isArray(cur) && cur.length === 0) return EMPTY_LIST as T;
    if (isEmptyObj(cur as object)) return EMPTY_OBJ as T;
    if (prev !== undefined && same(prev, cur)) return prev;
    if (!anywhere) return cur;
    // not as in the frame before: an equal one from anywhere earlier
    const key = JSON.stringify(cur);
    const got = objs.get(key);
    if (got !== undefined) return got as T;
    objs.set(key, cur);
    return cur;
  };
  let lastQueue: string[] | undefined;
  for (const f of frames) {
    f.queue = lastQueue && same(lastQueue, f.queue) ? lastQueue : f.queue.map(str);
    lastQueue = f.queue;
    for (const u of f.units) {
      u.uid = str(u.uid);
      u.activity = str(u.activity);
      u.targetUid = str(u.targetUid);
      const p = last.get(u.uid);
      u.buffs = keep(p?.buffs, u.buffs, true);
      u.buffEnds = keep(p?.buffEnds, u.buffEnds);
      u.stats = keep(p?.stats, u.stats, true);
      u.statuses = keep(p?.statuses, u.statuses);
      if (u.buffSources) {
        const src: Record<string, NonNullable<UnitSnapshot["buffSources"]>[string]> = {};
        for (const [k, list] of Object.entries(u.buffSources)) {
          const prev = p?.buffSources?.[k];
          src[k] = keep(prev, list.map((s, i) => { s.label = str(s.label); return keep(prev?.[i], s, s.remaining === undefined); }));
        }
        u.buffSources = keep(p?.buffSources, src);
      }
      last.set(u.uid, { buffs: u.buffs, buffEnds: u.buffEnds, buffSources: u.buffSources, stats: u.stats, statuses: u.statuses });
    }
  }
  return frames;
}
