/**
 * Recent batches of recruitable units (user 2026-12-30: "the last ~5-10 or so batches of rare recruits + sugo rares that
 * just came out, and if they didn't summon there they can just have that entire batch crossed off"). A batch is the 5★
 * and 6★ units added to the game on the same day. Checked against the game's own banners over the year to 2026-12-04:
 * every pullable unit is in, and only artwork copies come on top. Supporters are left out (src/data/supportOnly.ts).
 */
import type { KeyGroup, UnitRecord } from "../data/schema";
import { releasedOf } from "./defaultTeams";
import { clearOwn, mayUse, originOf, setSingle, type InBase, type UnitMarks } from "./unitMarks";

type Db = { all: UnitRecord[]; byId: Map<number, UnitRecord> };

export interface BatchUnit {
  /** The id shown. */
  id: number;
  /** Every id that goes with it: artwork copies, VS forms, the 6+ evolution. */
  ids: number[];
}
export interface Batch {
  /** YYYY-MM-DD; undefined: previews that aren't in the game's data yet. */
  date?: string;
  /** What the batch is known for: its rarest units' group. */
  group: KeyGroup;
  units: BatchUnit[];
}

const RANK: KeyGroup[] = ["super", "anni", "legend", "rumbleLegend", "tmKizuna", "rumbleRR", "rr"];
const nameOf = (r: UnitRecord) => r.name.split(" - ")[0]!;

/** A 5★ unit whose 5+ form is the next id: given out and evolved, not recruited. */
function evolvesToPlus(db: Db, r: UnitRecord): boolean {
  const next = r.stars === "5" ? db.byId.get(r.id + 1) : undefined;
  return next?.stars === "5+" && next.families.some((f) => r.families.includes(f));
}

/** The batches, newest first. `previews`: also the announced units without a release date, as one batch on top. */
export function unitBatches(db: Db, previews = false): Batch[] {
  const days = new Map<string, UnitRecord[]>();
  for (const r of db.all) {
    if (r.id >= 5013 || r.name.startsWith("[") || (r.stars !== "5" && r.stars !== "6") || r.farmable || evolvesToPlus(db, r)) continue;
    const date = releasedOf(r) ?? (r.preview && previews ? "" : undefined);
    if (date === undefined) continue;
    const list = days.get(date);
    if (list) list.push(r); else days.set(date, [r]);
  }
  const out: Batch[] = [];
  for (const [date, list] of days) {
    const units: BatchUnit[] = [];
    const seen = new Map<string, BatchUnit>();
    for (const r of list.sort((a, b) => a.id - b.id)) {
      // artwork copies and VS forms of one unit: same name, rarity and cost on the same day
      const key = `${Number.isInteger(r.id) ? nameOf(r) : Math.floor(r.id)}|${r.stars}|${r.cost}`;
      const ids = [r.id, ...(r.plusForm != null ? [r.plusForm] : [])];
      const had = seen.get(key);
      if (had) { had.ids.push(...ids); continue; }
      const u = { id: r.id, ids };
      seen.set(key, u);
      units.push(u);
    }
    // the headline units first
    const rank = (u: BatchUnit) => RANK.indexOf(originOf(db, db.byId.get(u.id)!));
    units.sort((a, b) => rank(a) - rank(b) || a.id - b.id);
    const group = originOf(db, db.byId.get(units[0]!.id)!);
    // a day with only ordinary 5★ units: handed out in an event, not a batch
    if (group !== "rr") out.push({ ...(date ? { date } : {}), group, units });
  }
  return out.sort((a, b) => (b.date ?? "9999").localeCompare(a.date ?? "9999"));
}

/** Whether the search may use a unit of a batch. */
export const isIn = (db: Db, m: UnitMarks, u: BatchUnit, inBase?: InBase): boolean => u.ids.some((id) => mayUse(db, m, id, inBase));

/** Bulk edit: a whole batch in or out. Changes made to its single units before go, so all of it does what was tapped. */
export function setBatch(db: Db, m: UnitMarks, b: Batch, use: boolean, inBase?: InBase): UnitMarks {
  const ids = b.units.flatMap((u) => u.ids);
  const bulkOut = (m.bulkOut ?? []).filter((id) => !ids.includes(id));
  if (!use) return { ...clearOwn(m, ids), bulkOut: [...bulkOut, ...ids] };
  // in: a unit that a filter leaves out, or that isn't in the box, is added by itself
  return b.units.reduce<UnitMarks>((x, u) => setSingle(db, x, u.ids, true, inBase), { ...m, bulkOut });
}
