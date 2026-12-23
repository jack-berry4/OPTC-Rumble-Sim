/**
 * Units that are the same unit under several ids (user 2026-12-12: "treat the motion artwork units (recent 4 emperors
 * and some others) as the same unit"): alternate artwork versions with the same Rumble kit, stats, Limit Break, cost,
 * type, classes, color, families, tags, growth, sockets and max level, e.g. 4559 / 4560 Shanks. Found from the data,
 * so new pairs join by themselves. The generator already keeps one of each with the same build (generator.ts
 * `twinKey`); this module gives each group one id (the lowest) for the tier list.
 */
import type { UnitRecord } from "../data/schema";

type Db = { all: UnitRecord[]; byId: Map<number, UnitRecord> };

const sameKey = (r: UnitRecord) =>
  JSON.stringify([r.kit, r.llbKit ?? null, r.stats, r.minStats, r.lb ?? null, r.cost, r.style, r.classes, r.color, r.families, r.ownFamilies ?? null, r.tags, r.growth, r.sockets, r.maxLevel]);

const cache = new WeakMap<Db, Map<number, number[]>>();

/** Every id in a group of the same unit -> the whole group (lowest id first); ids alone aren't in it. */
export function twinGroups(db: Db): Map<number, number[]> {
  const hit = cache.get(db);
  if (hit) return hit;
  const by = new Map<string, number[]>();
  for (const r of db.all) {
    if (!r.kit || !r.style || !(r.cost > 0)) continue;
    const k = sameKey(r);
    by.set(k, [...(by.get(k) ?? []), r.id]);
  }
  const out = new Map<number, number[]>();
  for (const g of by.values()) if (g.length > 1) { g.sort((a, b) => a - b); for (const id of g) out.set(id, g); }
  cache.set(db, out);
  return out;
}

/**
 * The id a unit is counted under: the lowest of its group (itself when it has no twin). In the browser the unit index
 * carries it (`sameAs`, scripts/db/split.ts); full records (scripts, tests) are compared directly.
 */
export function sameUnit(db: Db): (id: number) => number {
  const g = twinGroups(db);
  return (id) => db.byId.get(id)?.sameAs ?? g.get(id)?.[0] ?? id;
}
