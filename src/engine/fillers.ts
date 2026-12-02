/**
 * Bench fillers (user 2026-12-01). With "support recruits and bench fillers" ticked in the team generator, a bench place
 * whose unit rarely comes in (at most the set share of the counted runs, 15% by default) can become a filler: a place
 * there for its HP (Assault Rumble's life score) and for the team conditions it keeps, not for what it does in the
 * battle. Fillers stay at the back of the bench (the real bench units come in first) and the search doesn't swap or
 * replace them; instead, every time the rest of the team changes, the fillers are picked again (resolveFillers):
 *
 * - the teammates' team conditions the field and main bench units no longer meet ("3 or more [STR] crew members", "when
 *   Shanks is on your crew") are handed to the fillers: so a main unit that was only there for a condition can be
 *   swapped for a stronger one, and a filler of the right type / class / character takes the condition over;
 * - each filler is the unit with the most HP that keeps the most of those, fits the cost left (the cost of the rest of
 *   the team decides it: a costlier main unit gets a cheaper filler) and the one-per-character rule, and breaks no
 *   condition that holds ("no [INT] crew members");
 * - an empty bench place can become a filler too (more HP, and conditions to keep).
 *
 * In the results a filler shows as a "?" with the conditions it was given; hovering lists the units that fit.
 */
import type { UnitRecord } from "../data/schema";
import { hasFamily } from "../sim/battle";
import { memberCost, rumbleStats } from "./stats";
import { clashReason, TEAM_COST_LIMIT } from "./team";
import { matchesGroup } from "./themes";
import type { MemberConfig, TeamConfig } from "./types";

type Db = { byId: Map<number, UnitRecord> };

/** A team condition from a unit's kit. */
export type TeamCond =
  | { kind: "crew"; targets: string[]; count: number; cmp: "more" | "less" | "exactly" }
  | { kind: "character"; families: string[] };

const COND_CACHE = new WeakMap<UnitRecord, TeamCond[]>();

/** The team conditions in a unit's kits (abilities, specials, LLB kit): composition counts and named characters. */
export function teamConds(rec: UnitRecord): TeamCond[] {
  const had = COND_CACHE.get(rec);
  if (had) return had;
  const out: TeamCond[] = [];
  const seen = new Set<string>();
  const push = (c: TeamCond) => { const k = JSON.stringify(c); if (!seen.has(k)) { seen.add(k); out.push(c); } };
  const walk = (x: unknown) => {
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (!x || typeof x !== "object") return;
    const o = x as Record<string, unknown>;
    if (o.type === "crew" && o.composition && Array.isArray(o.targets) && o.targets.length && !o.relative) {
      const cmp = String(o.comparator ?? "").toLowerCase();
      if (cmp === "more" || cmp === "less" || cmp === "exactly") push({ kind: "crew", targets: (o.targets as unknown[]).filter((t): t is string => typeof t === "string"), count: Number(o.count ?? 0), cmp });
    }
    if (o.type === "character" && Array.isArray(o.families) && !String(o.team ?? "").toLowerCase().startsWith("enem")) {
      push({ kind: "character", families: (o.families as unknown[]).filter((t): t is string => typeof t === "string") });
    }
    for (const v of Object.values(o)) if (v && typeof v === "object") walk(v);
  };
  walk(rec.kit);
  walk((rec as UnitRecord & { llbKit?: unknown }).llbKit);
  COND_CACHE.set(rec, out);
  return out;
}

/** How a condition reads on the "?" tile: "[STR]", "Slasher", "Shanks". */
export const needLabel = (c: TeamCond) => (c.kind === "crew" ? c.targets.join(" / ") : c.families.join(" / "));
/** Whether a unit counts toward a condition (a crew target, or the character). */
export const countsFor = (r: UnitRecord, c: TeamCond) => (c.kind === "crew" ? c.targets.some((t) => matchesGroup(r, t)) : hasFamily(r, c.families));

/** A unit's Rumble HP with its build (fillers are ranked by it); 0 when its details aren't loaded. */
export function fillerHp(db: Db, m: MemberConfig, maxCc?: TeamConfig["maxCc"]): number {
  const r = db.byId.get(m.unitId);
  if (!r) return 0;
  try { return rumbleStats(r, m, maxCc).hp || 0; } catch { return r.stats?.hp ?? 0; }
}

export const isFiller = (m: MemberConfig | null | undefined): boolean => !!m?.filler;

/** A team condition with whose it is (its owner's place). */
interface Owned { cond: TeamCond; owner: number }

/** Every team condition of these members' kits (the fillers' own kits left out: they're not there to act). */
function conditionsOf(db: Db, members: (MemberConfig | null | undefined)[]): Owned[] {
  const out: Owned[] = [];
  members.forEach((m, j) => {
    if (!m || m.filler) return;
    const r = db.byId.get(m.unitId);
    if (r) for (const cond of teamConds(r)) out.push({ cond, owner: j });
  });
  return out;
}

/** How many units of `recs` count for a condition (its owner left out for a character condition). */
function tally(recs: (UnitRecord | undefined)[], o: Owned): number {
  return recs.filter((r, j) => !!r && (o.cond.kind === "character" ? j !== o.owner : true) && countsFor(r, o.cond)).length;
}

const holdsWith = (recs: (UnitRecord | undefined)[], o: Owned) => {
  const v = tally(recs, o);
  if (o.cond.kind === "character") return v > 0;
  return o.cond.cmp === "more" ? v >= o.cond.count : o.cond.cmp === "less" ? v <= o.cond.count : v === o.cond.count;
};

/**
 * The team with its fillers picked for the rest of it (see the module docs), or undefined when some filler place has
 * no unit that fits (the cost, the characters). A team without fillers comes back as it is.
 */
export function resolveFillers(db: Db, team: TeamConfig, pool: MemberConfig[], maxCc?: TeamConfig["maxCc"]): TeamConfig | undefined {
  const places = team.members.map((m, i) => (m?.filler ? i : -1)).filter((i) => i >= 0);
  if (!places.length) return team;
  if (!pool.length && places.some((p) => !team.members[p]?.filler?.was)) return undefined;
  const members: (MemberConfig | null)[] = team.members.map((m) => (m && !m.filler ? m : null));
  const recs = () => members.map((m) => (m ? db.byId.get(m.unitId) : undefined));
  const conds = conditionsOf(db, members);
  const hp = (m: MemberConfig) => fillerHp(db, m, maxCc ?? team.maxCc);
  const costOf = (m: MemberConfig) => memberCost(db.byId.get(m.unitId), m);
  const cheapest = Math.min(...pool.map(costOf), ...places.map((p) => team.members[p]?.filler?.was).filter((m): m is MemberConfig => !!m).map(costOf), Infinity);
  const left = () => TEAM_COST_LIMIT - members.reduce((s, m) => s + (m ? costOf(m) : 0), 0);
  for (let k = 0; k < places.length; k++) {
    const place = places[k]!;
    const now = recs();
    // the "N or more" / character conditions not met yet; the "no more than" / "exactly" ones met now must stay met
    const open = conds.filter((o) => (o.cond.kind === "character" || o.cond.cmp === "more") && !holdsWith(now, o));
    const keep = conds.filter((o) => o.cond.kind === "crew" && o.cond.cmp !== "more" && holdsWith(now, o));
    const later = places.length - k - 1;
    const budget = left() - (later ? cheapest * later : 0);
    let best: { m: MemberConfig; gain: Owned[]; hp: number } | undefined;
    // the unit the place had is an option too: a filler never has less HP than what it replaced (if that still fits)
    const was = team.members[place]?.filler?.was;
    for (const f of was ? [was, ...pool] : pool) {
      if (costOf(f) > budget) continue;
      if (members.some((x) => x && (x.unitId === f.unitId || clashReason(db as Parameters<typeof clashReason>[0], f, x)))) continue;
      const r = db.byId.get(f.unitId);
      if (!r) continue;
      const withF = now.map((x, j) => (j === place ? r : x));
      if (keep.some((o) => !holdsWith(withF, o))) continue;
      const gain = open.filter((o) => countsFor(r, o.cond));
      const h = hp(f);
      if (!best || gain.length > best.gain.length || (gain.length === best.gain.length && (h > best.hp || (h === best.hp && f.unitId < best.m.unitId)))) best = { m: f, gain, hp: h };
    }
    if (!best) return undefined;
    const uniq = [...new Map(best.gain.map((o) => [JSON.stringify(o.cond), o.cond])).values()];
    const { filler: _old, ...picked } = best.m;
    void _old;
    members[place] = { ...picked, filler: { needs: uniq.map(needLabel), conds: uniq, ...(was ? { was } : {}) } };
  }
  return { ...team, members };
}

/**
 * Bench places made fillers (and the fillers moved to the back of the bench, the real bench units first, in their
 * order): the team to resolve. The unit a place had stays one of its options (`was`). Undefined if none of them can
 * be (a field place, or already a filler).
 */
export function withFillers(team: TeamConfig, places: number[]): TeamConfig | undefined {
  const make = places.filter((p) => p >= 5 && p <= 7 && !team.members[p]?.filler);
  if (!make.length) return undefined;
  const bench = team.members.slice(5, 8).map((m, i) => (make.includes(i + 5) ? { unitId: m?.unitId ?? 0, filler: { needs: [] as string[], ...(m ? { was: m } : {}) } } : m ?? null));
  const real = bench.filter((m) => !m?.filler);
  const fill = bench.filter((m) => m?.filler);
  // real bench units first; empty places between them and the fillers stay empty
  const order = [...real.filter((m) => m), ...real.filter((m) => !m), ...fill];
  return { ...team, members: [...team.members.slice(0, 5), ...order] };
}
export const withFiller = (team: TeamConfig, place: number) => withFillers(team, [place]);

/**
 * Units that could take a filler's place instead of the one picked (for the "?" box): they keep the conditions it was
 * given, fit the cost the rest of the team leaves and the one-per-character rule; the most HP first.
 */
export function fillerAlternatives(db: Db, members: (MemberConfig | null | undefined)[], place: number, pool: MemberConfig[], maxCc?: TeamConfig["maxCc"]): { m: MemberConfig; hp: number; cost: number }[] {
  const f = members[place];
  const conds = f?.filler?.conds ?? [];
  const others = members.filter((m, j) => j !== place && !!m) as MemberConfig[];
  const costOf = (m: MemberConfig) => memberCost(db.byId.get(m.unitId), m);
  const left = TEAM_COST_LIMIT - others.reduce((s, m) => s + costOf(m), 0);
  const list = [...pool, ...(f ? [f] : [])].filter((m, i, a) => a.findIndex((x) => x.unitId === m.unitId && x.level === m.level) === i);
  return list
    .filter((m) => costOf(m) <= left && !others.some((x) => x.unitId === m.unitId || clashReason(db as Parameters<typeof clashReason>[0], m, x)))
    .filter((m) => { const r = db.byId.get(m.unitId); return !!r && conds.every((c) => countsFor(r, c)); })
    .map((m) => ({ m, hp: fillerHp(db, m, maxCc), cost: costOf(m) }))
    // the one simulated first, then the most HP
    .sort((a, b) => Number(b.m.unitId === f?.unitId) - Number(a.m.unitId === f?.unitId) || b.hp - a.hp || a.m.unitId - b.m.unitId);
}
