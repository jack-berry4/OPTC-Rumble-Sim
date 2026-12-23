/**
 * Team types (user 2026-12-12): a search's top teams are mostly one team in different orders or with a unit or two
 * swapped, which hid the other kinds of team that did well. Teams that share most of their units count as one type:
 * each type shows its best team, with the rest as its variants, and the search keeps a few types in its final checks
 * and its bigger changes (src/engine/generator.ts).
 */
import type { TeamConfig } from "./types";

/** A team's units by id (bench fillers left out: they are whatever fits). */
export const unitIds = (t: TeamConfig): Set<number> => new Set(t.members.filter((m) => m && !m.filler).map((m) => m!.unitId));

/** How many units two teams have in common. */
export function sharedUnits(a: TeamConfig, b: TeamConfig): number {
  const x = unitIds(a);
  let n = 0;
  for (const id of unitIds(b)) if (x.has(id)) n++;
  return n;
}

/** Default: teams sharing 6 of 8 units are one type (the same team with two units changed). */
export const SHARE_DEFAULT = 6;
/** The choices in the results (user 2026-12-18: change it on the fly). 8: every team on its own. */
export const SHARES = [3, 4, 5, 6, 7, 8];

/**
 * The same type: at least `minShared` units in common, fewer for teams with fewer units (as many units may differ as
 * in a full team: at 6, all but two of the smaller team's). From 8 on no two teams are, not even the same units in
 * another order.
 */
export function sameType(a: TeamConfig, b: TeamConfig, minShared = SHARE_DEFAULT): boolean {
  return alike(unitIds(a), unitIds(b), minShared);
}

function alike(a: Set<number>, b: Set<number>, minShared: number): boolean {
  if (minShared >= 8) return false;
  let n = 0;
  for (const id of b) if (a.has(id)) n++;
  return n >= Math.max(1, Math.min(a.size, b.size) - (8 - minShared));
}

export interface TeamType<T> {
  /** The type's best team (the first in the list's order). */
  lead: T;
  /** Every team of the type, the lead first. */
  members: T[];
}

/** Teams grouped by type, in the list's order (best first): each team joins the first type whose lead it is like. */
export function groupTeams<T extends { team: TeamConfig }>(list: T[], minShared = SHARE_DEFAULT): TeamType<T>[] {
  const out: (TeamType<T> & { ids: Set<number> })[] = [];
  for (const m of list) {
    const ids = unitIds(m.team);
    const g = out.find((x) => alike(x.ids, ids, minShared));
    if (g) g.members.push(m);
    else out.push({ lead: m, members: [m], ids });
  }
  return out.map(({ lead, members }) => ({ lead, members }));
}

/**
 * The teams to keep from a ranked list (best first) so it can be grouped at any of `SHARES` later: the `top` best, and
 * at each setting the best `each` teams of the `types` best types. In the list's order.
 */
export function keepForTypes<T extends { team: TeamConfig }>(order: T[], top: number, types: number, each: number): T[] {
  const ids = order.map((m) => unitIds(m.team));
  const keep = new Set(order.slice(0, top));
  for (const share of SHARES) {
    if (share >= 8) continue; // every team on its own: the `top` best
    const leads: { ids: Set<number>; n: number }[] = [];
    order.forEach((m, i) => {
      const g = leads.find((x) => alike(x.ids, ids[i]!, share));
      if (g ? g.n++ < each : leads.length < types && leads.push({ ids: ids[i]!, n: 1 })) keep.add(m);
    });
  }
  return order.filter((m) => keep.has(m));
}

/** The units every team of a type has (its core), in the lead's order. */
export function coreUnits(t: TeamType<{ team: TeamConfig }>): number[] {
  const sets = t.members.map((m) => unitIds(m.team));
  return t.lead.team.members.filter((m) => m && !m.filler && sets.every((s) => s.has(m.unitId))).map((m) => m!.unitId);
}

/**
 * A kind of team as one picture (user 2026-12-21): the units it is built on, each at the place it holds most often in
 * the kind's teams, and null ("?") for the places its teams fill differently. The units: those every team has, topped
 * up by how many teams have them to `minShared` (the grouping setting: teams share at least that many with the lead).
 */
export function kindShape(t: TeamType<{ team: TeamConfig }>, minShared = SHARE_DEFAULT): (number | null)[] {
  const n = t.members.length;
  const count = new Map<number, number>();
  const at = new Map<number, number[]>();
  for (const m of t.members) m.team.members.forEach((x, pos) => {
    if (!x || x.filler) return;
    count.set(x.unitId, (count.get(x.unitId) ?? 0) + 1);
    const p = at.get(x.unitId) ?? Array<number>(8).fill(0);
    p[pos]! += 1;
    at.set(x.unitId, p);
  });
  const leadPos = new Map(t.lead.team.members.map((x, i) => [x?.unitId ?? -1, i]));
  const ranked = [...count.entries()].sort((a, b) => b[1] - a[1] || (leadPos.get(a[0]) ?? 9) - (leadPos.get(b[0]) ?? 9)).map(([id]) => id);
  const all = ranked.filter((id) => count.get(id) === n);
  const shown = all.length >= Math.min(minShared, 8) ? all : ranked.slice(0, Math.min(minShared, ranked.length));
  // places: the most-held (unit, place) pairs first
  const pairs = shown.flatMap((id) => at.get(id)!.map((c, pos) => ({ id, pos, c }))).filter((x) => x.c > 0).sort((a, b) => b.c - a.c || a.pos - b.pos);
  const out: (number | null)[] = Array(8).fill(null);
  const placed = new Set<number>();
  for (const { id, pos } of pairs) if (!placed.has(id) && out[pos] == null) { out[pos] = id; placed.add(id); }
  for (const id of shown) if (!placed.has(id)) { const free = out.indexOf(null); if (free >= 0) { out[free] = id; placed.add(id); } }
  return out;
}
