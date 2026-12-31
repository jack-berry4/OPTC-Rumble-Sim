/**
 * The team generator's marks on units (user 2026-12-30: first-time visitors rarely load a box, so leaving units out,
 * keeping units in and picking each unit's build have to be quick without one): "don't have", "must use" and a build
 * per unit. Two layers (user 2026-12-30: "a bulk edit of who to include vs leave out, and you can add/remove individual
 * units on your own"): bulk edits (batches switched out, and the filters), then changes to single units, which always
 * win. Screen: src/ui/UnitMarks.tsx.
 */
import type { KeyGroup, UnitRecord } from "../data/schema";
import { releasedOf } from "./defaultTeams";
import { clashReason, TEAM_COST_LIMIT, teamCost } from "./team";
import type { MemberConfig, TeamConfig } from "./types";

type Db = { byId: Map<number, UnitRecord> };

/** Where units come from, for the Tier List's filter and "I don't have any". */
export const ORIGINS: { g: KeyGroup; short: string; full: string }[] = [
  { g: "super", short: "Super Sugo", full: "Super Sugo-Fest exclusives" },
  { g: "anni", short: "Anniversary", full: "Anniversary legends" },
  { g: "rumbleLegend", short: "Rumble Legend", full: "Rumble Legends: legends from the Rumble Sugo-Fests" },
  { g: "legend", short: "EOM Legend", full: "End-of-month (EOM) legends" },
  { g: "tmKizuna", short: "TM / Kizuna", full: "Treasure Map (TM) and Kizuna Clash units" },
  { g: "rumbleRR", short: "Rumble RR", full: "Rumble rare recruits (RR)" },
  { g: "rr", short: "RR / F2P", full: "Rare recruits (RR) and free-to-play (F2P) units" },
];

/**
 * A unit's origin group. A 5★ form of a 6★ unit (OPTC-DB evolutions) is its 6★ form's group (user 2026-12-23: the 5★
 * forms of Rumble Legends came out as Rumble RR; they're legends, and get no key or Limit Break until evolved).
 */
export function originOf(db: Db, r: UnitRecord): KeyGroup {
  const six = r.sixStarForm != null ? db.byId.get(r.sixStarForm) : undefined;
  return six?.keyGroup ?? r.keyGroup;
}

export interface UnitMarks {
  /** Single units left out: never used. */
  exclude: number[];
  /** Single units added: used whatever the bulk edits and the search's pool say. */
  add?: number[];
  /** Bulk edit: the units of the batches switched out (src/engine/batches.ts). */
  bulkOut?: number[];
  /** On every team tried. */
  must: number[];
  /** The quick build (its label) a unit is used at, instead of the usual one. */
  builds: Record<string, string>;
  /** Bulk edit: origin groups left out. */
  without: KeyGroup[];
  /** Bulk edit: the other filters' choices to leave out: "type:STR", "style:DEF", "class:Slasher" (any of its classes). */
  skip?: string[];
  /** Bulk edit: only units released in the last so many months. */
  months?: number;
}
export const STYLES = ["ATK", "DEF", "SPT", "DBF", "RCV", "BAL"] as const;
export const TYPES = ["STR", "DEX", "QCK", "PSY", "INT"] as const;
export const CLASSES = ["Fighter", "Slasher", "Striker", "Shooter", "Free Spirit", "Driven", "Cerebral", "Powerhouse"] as const;

/** A bulk edit leaves this unit out. */
function bulkSaysNo(db: Db, m: UnitMarks, r: UnitRecord): boolean {
  if (m.bulkOut?.includes(r.id)) return true;
  if (m.without.length && m.without.includes(originOf(db, r))) return true;
  if (m.skip?.length && [`type:${(r.color ?? "").replace(/[[\]]/g, "")}`, `style:${r.style}`, ...r.classes.map((c) => `class:${c}`)].some((k) => m.skip!.includes(k))) return true;
  if (!m.months) return false;
  // no date: a preview (newer than everything) stays
  const at = releasedOf(r);
  if (!at) return !r.preview;
  const from = new Date();
  from.setMonth(from.getMonth() - m.months);
  return at < from.toISOString().slice(0, 10);
}
/** What a tap on a unit does. */
export type Brush = { kind: "no" } | { kind: "must" } | { kind: "build"; label: string };

export const MUST_MAX = 8;

/** One mark on a unit, or off again. "Don't have" and "must use" replace each other; a build is kept either way. */
export function applyBrush(m: UnitMarks, id: number, b: Brush): UnitMarks {
  if (b.kind === "build") {
    const builds = { ...m.builds };
    if (builds[id] === b.label) delete builds[id]; else builds[id] = b.label;
    return { ...m, builds };
  }
  if (b.kind === "no") {
    if (m.exclude.includes(id)) return { ...m, exclude: m.exclude.filter((x) => x !== id) };
    return { ...m, exclude: [...m.exclude, id], must: m.must.filter((x) => x !== id), add: m.add?.filter((x) => x !== id) };
  }
  return { ...m, exclude: m.exclude.filter((x) => x !== id), must: m.must.includes(id) ? m.must.filter((x) => x !== id) : m.must.length < MUST_MAX ? [...m.must, id] : m.must };
}

/** The base list the changes start from: every unit, or the box's (user 2026-12-30). */
export type InBase = (id: number) => boolean;
const everyUnit: InBase = () => true;

/** Whether the search may use a unit. */
export function mayUse(db: Db, m: UnitMarks, id: number, inBase: InBase = everyUnit): boolean {
  if (m.exclude.includes(id)) return false;
  if (m.add?.includes(id) || m.must.includes(id)) return true;
  if (!inBase(id)) return false;
  const r = db.byId.get(id);
  return !r || !bulkSaysNo(db, m, r);
}

/** Takes every in / out / must-use change off these units: what the base list and the bulk edits say holds again. */
export function clearOwn(m: UnitMarks, ids: number[]): UnitMarks {
  const keep = (id: number) => !ids.includes(id);
  return { ...m, exclude: m.exclude.filter(keep), add: (m.add ?? []).filter(keep), must: m.must.filter(keep) };
}

/** Your own say on a unit (all its ids): in or out. Kept as a change only where the base list or the bulk edits differ. */
export function setSingle(db: Db, m: UnitMarks, ids: number[], use: boolean, inBase: InBase = everyUnit): UnitMarks {
  if (!use) {
    const c = clearOwn(m, ids);
    // already out: nothing of its own to remember
    return ids.some((id) => mayUse(db, c, id, inBase)) ? { ...c, exclude: [...c.exclude, ...ids] } : c;
  }
  const c = { ...m, exclude: m.exclude.filter((id) => !ids.includes(id)) };
  // one of its forms is enough (a box with the 6★ only stays that way)
  return ids.some((id) => mayUse(db, c, id, inBase)) ? c : { ...c, add: [...(c.add ?? []), ...ids] };
}

/** The units with an in / out / must-use change of their own. */
export const marked = (m: UnitMarks): number[] => [...new Set([...m.must, ...m.exclude, ...(m.add ?? [])])];

/** Why the "must use" units can't all be on one team, if they can't. */
export function mustProblem(db: Db, members: MemberConfig[], maxCc?: TeamConfig["maxCc"]): string | undefined {
  const name = (m: MemberConfig) => db.byId.get(m.unitId)?.name.split(" - ")[0] ?? `#${m.unitId}`;
  if (members.length > MUST_MAX) return `A team has ${MUST_MAX} units.`;
  for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) {
    if (clashReason(db, members[i]!, members[j]!)) return `${name(members[i]!)} and ${name(members[j]!)} can't be on the same team.`;
  }
  const cost = teamCost(db, { members, maxCc });
  return cost > TEAM_COST_LIMIT ? `Together they cost ${cost}, over the ${TEAM_COST_LIMIT} limit.` : undefined;
}
