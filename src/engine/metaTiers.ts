/**
 * The unit tier list (user 2026-12-12: "a page that is a tier list of the units and which are decided are relevant …
 * hovering could give units they work best with and how much they rely on them"). Everything comes from the meta run
 * (rumble-meta.json, docs/META_PLAN.md):
 *
 * - tier: S = in at least 40% of the league's final mix (the teams that beat every other team mix), A = in at least
 *   MIX_A of it, B = in 3 or more listed comps, C = in a listed comp (Assault: B/C also a top-10%/40% screen score), D =
 *   the other relevant units.
 * - only units that matter (user 2026-12-20: support recruits were tier A because they "show up on a winning team", but
 *   "pretty much anyone can fill their bench spot"): a team counts for a unit only where the team does worse with a
 *   support recruit in its place (filler-loss.json, scripts/meta/fillers.ts; MATTERS). The rest of its teams are
 *   `bench`: shown on the card, no credit.
 * - Assault: newer seasons' boss teams count more (user 2026-12-20: "prioritize more recent assault bosses"): half as
 *   much every SEASON_HALF seasons (about a month each) back from the newest.
 * - worth getting (lab run H3, boxValue.ts; docs/RUNS_2026-12-22.md): the mix only shows the few teams that won the
 *   league, so a unit that's strong in any team can miss it (Shanks). Attack and defense: the unit's box value (the
 *   average gain of a sampled box's best team with it added, smaller and bigger boxes averaged) gives at least tier S,
 *   A, B or C (BOX, per side). It never lowers a tier: league winners keep theirs (mix S/A, listed comps B/C). This replaced run
 *   4's own worth (old engine) and the screen-score ranks there. Assault has no box value and keeps the screen-score
 *   ranks.
 * - partners: the units most often in the same comps (comps weighted by their mix share, plus a little for every
 *   listed comp so units outside the mix get partners too).
 * - reliance: how much its comps lose when it's swapped for its best sub (the run lists subs within 3 points; none
 *   listed counts as 3): "key" ≥ 2 points, "some" ≥ 0.75, else "easy".
 * - the same unit under two ids (motion artwork etc., src/engine/twins.ts; user 2026-12-12) counts as one: its mix
 *   shares, comps, scores (the best) and builds are put together under the group's lowest id.
 * - low level (user 2026-12-12: "should show if they are useful at a low level"): the run keeps a unit's Lv 1 copy
 *   or its Lv 99 build when they score near its best build (a kept Lv 1 copy isn't always a death special: the card
 *   checks the unit's own data for that).
 *
 * Fixed data only: the tiers change when we run the meta again, never with the user's own teams (user 2026-12-12).
 */
import fillerLoss from "./filler-loss.json";
import { META, metaUnit, type MetaSide, type MetaSub } from "./meta";
import { synergy } from "./synergy";
import { boxValue } from "./boxValue";

export type Tier = "S" | "A" | "B" | "C" | "D";
/**
 * The runs behind the tiers and the New Unit Breakdown were played before a change of the battle rules (docs/SIM_CHANGES.md
 * R-T, 2026-12-31): both pages say so. False again once runs on the current rules are exported (docs/RUNS_2026-12-31.md).
 */
export const FROM_OLDER_RULES: boolean = true;

export const TIERS: Tier[] = ["S", "A", "B", "C", "D"];
/** The share of the winning mix for tier S and tier A. */
export const MIX_S = 0.4, MIX_A = 0.1;
/** A unit matters in a team that loses at least this with a support recruit in its place: points, Assault % of score. */
export const MATTERS = { atk: 3, def: 3, assault: 5 } as const;
/** Assault: a boss team from this many seasons before the newest counts half. */
export const SEASON_HALF = 4;
const FILLER = fillerLoss as unknown as Record<MetaSide, ((number | null)[] | null)[]>;
/**
 * Good at a low level only when it's played at that level in at least this share of its listed teams, and in `min` of
 * them (user 2026-12-22: "it seems like every unit has that ... have some % of teams"; a kept screening build alone
 * no longer counts).
 */
export const LOW = { share: 0.25, min: 2 } as const;
/** Box value (points of win rate, smaller and bigger boxes averaged; lab run H7) that gives a unit at least this tier.
 * H7 (2026-12-25) re-measured every gain on fresh battles, which runs lower than the first numbers, so the lines were
 * placed by rank: as many units at or above each as the H6 lines gave (7 / 4 / 1.5 / 0.5, defense 7.5 / 3.5 / 1.25 / 0.5). */
export const BOX = { atk: { S: 5.35, A: 2.5, B: 1.2, C: 0.45 }, def: { S: 5.9, A: 3.2, B: 1.5, C: 0.85 } } as const;

export interface TierUnit {
  id: number;
  tier: Tier;
  /** The run's screen score (its best build's) and its rank among the side's rated units (0 = best). */
  score?: number;
  rank: number;
  /** Its box value (points of win rate, smaller and bigger boxes averaged; attack and defense only). */
  box?: number;
  /** Its own worth in points of win rate (run 4) and its place among the side's measured units (0 = best). */
  worth?: { points: number; rank: number; of: number };
  /** Its share of the league's final mix (0 to 1; Assault: of the boss teams' best teams, newer ones more), where it matters. */
  mix: number;
  /** Listed comps it's in, where it matters. */
  comps: number;
  /** Its share of the mix where a support recruit does about as well. */
  bench: number;
  /** What its teams of the mix lose on average with a support recruit in its place (points; Assault: % of the score). */
  overFiller?: number;
  /** The builds that stayed in the run. */
  builds: string[];
  /** Usually played in this place (1 to 8), when in comps. */
  place?: number;
  partners: { id: number; share: number }[];
  reliance?: { level: "key" | "some" | "easy"; loss: number; subs: { id: number; n: number }[] };
  /** The other ids of the same unit (motion artwork etc.). */
  same: number[];
  /**
   * Useful at a low level: the run kept its Lv 1 copy (a death special) / its Lv 99 build, in how many of the listed
   * teams it's played at Lv 1 / Lv 99 (of `of` with it), and whether that's often (LOW: the card shows only those).
   */
  low?: { lv1: boolean; lv99: boolean; teams1: number; teams99: number; of: number; often1: boolean; often99: boolean };
}

interface CompLike { units: (string | null)[]; subs?: MetaSub[][]; weight?: number }

function compsOf(side: MetaSide): CompLike[] {
  if (side !== "assault") return META.comps[side];
  // Assault: every boss team's best team, newer seasons first
  const newest = Math.max(...META.assault.map((a) => a.season));
  const w = META.assault.map((a) => 2 ** (-(newest - a.season) / SEASON_HALF)), total = w.reduce((s, x) => s + x, 0) || 1;
  return META.assault.map((a, i) => ({ units: a.units, subs: a.subs, weight: w[i]! / total }));
}

const caches = new WeakMap<(id: number) => number, Map<MetaSide, TierUnit[]>>();

/**
 * The side's relevant units with their tiers, best first. `same`: the id each unit is counted under (twins.ts
 * `sameUnit`); without it every id stands alone.
 */
export function tierList(side: MetaSide, same: (id: number) => number = (id) => id): TierUnit[] {
  const store = caches.get(same) ?? new Map<MetaSide, TierUnit[]>();
  caches.set(same, store);
  const hit = store.get(side);
  if (hit) return hit;
  const rel0 = side === "assault" ? META.units.assault ?? META.units.atk : META.units[side];
  const scores0 = (side === "assault" ? META.scores?.assault ?? META.scores?.atk : META.scores?.[side]) ?? {};
  // twins together: builds joined, the best score, the other ids kept
  const rel: Record<string, string[]> = {}, scores: Record<string, number> = {};
  const others = new Map<number, Set<number>>();
  for (const [k, b] of Object.entries(rel0)) {
    const c = same(Number(k)), key = String(c);
    rel[key] = [...new Set([...(rel[key] ?? []), ...b])];
    if (c !== Number(k)) others.set(c, (others.get(c) ?? new Set()).add(Number(k)));
    const sc = scores0[k];
    if (sc != null) scores[key] = Math.max(scores[key] ?? -Infinity, sc);
  }
  const metaId = (k: string) => same(metaUnit(k));
  const comps = compsOf(side);
  const mixTotal = comps.reduce((s, c) => s + (c.weight ?? 0), 0) || 1;
  const BASE = 0.02;

  // per unit: mix share, comps, places, partner weights, sub losses
  const mix = new Map<number, number>(), count = new Map<number, number>(), tot = new Map<number, number>();
  const places = new Map<number, number[]>();
  const lowTeams = new Map<number, [number, number]>(), inTeams = new Map<number, number>();
  const pair = new Map<number, Map<number, number>>();
  const loss = new Map<number, { w: number; sum: number; subs: Map<number, number> }>();
  // what the teams lose with a support recruit in each unit's place: the average over its measured teams
  const over = new Map<number, { w: number; sum: number; real: number }>(), bench = new Map<number, number>();
  comps.forEach((c, i) => c.units.forEach((k, p) => {
    const d = FILLER[side][i]?.[p];
    if (!k || d == null || !c.weight) return;
    const o = over.get(metaId(k)) ?? { w: 0, sum: 0, real: 0 };
    o.w += c.weight; o.sum += c.weight * d;
    if (d >= MATTERS[side]) o.real += c.weight;
    over.set(metaId(k), o);
  }));
  const overOf = (id: number) => { const o = over.get(id); return o ? o.sum / o.w : undefined; };
  /** Whether a unit matters in most of its measured teams (one it's needed in doesn't make up for the rest). */
  const usually = (id: number) => { const o = over.get(id); return !o || o.real >= o.w / 2; };
  /** Whether a unit matters in a team: measured there, else as it usually does. */
  const matters = (i: number, p: number, id: number) => { const d = FILLER[side][i]?.[p]; return d == null ? usually(id) : d >= MATTERS[side]; };
  for (const [i, c] of comps.entries()) {
    const w = (c.weight ?? 0) / mixTotal, cw = (c.weight ?? 0) + BASE;
    const ids = c.units.map((k) => (k ? metaId(k) : undefined));
    for (const id of new Set(ids)) if (id != null) inTeams.set(id, (inTeams.get(id) ?? 0) + 1);
    c.units.forEach((k, p) => {
      const b = k?.split("@")[1];
      if (!k || (b !== "Lv 1" && b !== "Lv 99")) return;
      const t = lowTeams.get(ids[p]!) ?? [0, 0];
      t[b === "Lv 1" ? 0 : 1]++;
      lowTeams.set(ids[p]!, t);
    });
    const seen = new Set<number>();
    ids.forEach((id, p) => {
      if (id == null || seen.has(id)) return;
      seen.add(id);
      if (matters(i, p, id)) { mix.set(id, (mix.get(id) ?? 0) + w); count.set(id, (count.get(id) ?? 0) + 1); }
      else bench.set(id, (bench.get(id) ?? 0) + w);
      tot.set(id, (tot.get(id) ?? 0) + cw);
      const pl = places.get(id) ?? Array(8).fill(0);
      pl[p] += cw;
      places.set(id, pl);
      const subs = (c.subs?.[p] ?? []).filter((s) => metaId(s.key) !== id);
      const best = subs.length ? Math.max(0, Math.min(3, Math.min(...subs.map((s) => s.loss)) * 100)) : 3;
      const l = loss.get(id) ?? { w: 0, sum: 0, subs: new Map() };
      l.w += cw; l.sum += cw * best;
      for (const s of subs.slice(0, 3)) l.subs.set(metaId(s.key), (l.subs.get(metaId(s.key)) ?? 0) + 1);
      loss.set(id, l);
    });
    for (const a of seen) {
      const m = pair.get(a) ?? new Map<number, number>();
      for (const b of seen) if (b !== a) m.set(b, (m.get(b) ?? 0) + cw);
      pair.set(a, m);
    }
  }

  const ids = Object.keys(rel).map(Number);
  const rated = ids.filter((id) => scores[String(id)] != null).sort((a, b) => scores[String(b)]! - scores[String(a)]!);
  const rankOf = new Map(rated.map((id, i) => [id, i]));
  const top10 = Math.ceil(rated.length * 0.1), top40 = Math.ceil(rated.length * 0.4);
  const worth = new Map<number, number>();
  if (side !== "assault") for (const id of ids) { const s = synergy(side, id); if (s) worth.set(id, s.alone); }
  const worthRank = new Map([...worth].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id], i) => [id, i]));
  const out = ids.map((id): TierUnit => {
    const m = mix.get(id) ?? 0, n = count.get(id) ?? 0, r = rankOf.get(id) ?? rated.length;
    const own = worth.get(id);
    const bv = side === "assault" ? undefined : boxValue(side, id);
    const box = bv ? (bv.small + bv.big) / 2 : undefined, v = box ?? -Infinity;
    // rounded as the card shows it: "40%" is 40%
    const share = Math.round(m * 100) / 100;
    const tier: Tier = side === "assault"
      ? share >= MIX_S ? "S" : share >= MIX_A ? "A" : n >= 3 || r < top10 ? "B" : n > 0 || r < top40 ? "C" : "D"
      : share >= MIX_S || v >= BOX[side].S ? "S" : share >= MIX_A || v >= BOX[side].A ? "A" : n >= 3 || v >= BOX[side].B ? "B" : n > 0 || v >= BOX[side].C ? "C" : "D";
    const t = tot.get(id) ?? 0;
    const partners = [...(pair.get(id) ?? new Map<number, number>()).entries()]
      .map(([b, w]) => ({ id: b, share: t ? w / t : 0 }))
      .filter((p) => p.share >= 0.3)
      .sort((a, b) => b.share - a.share || a.id - b.id)
      .slice(0, 5);
    const filler = overOf(id);
    const l = usually(id) ? loss.get(id) : undefined;
    const lossAvg = l && l.w ? l.sum / l.w : undefined;
    const pl = places.get(id);
    const place = pl ? pl.indexOf(Math.max(...pl)) + 1 : undefined;
    const builds = rel[String(id)] ?? [];
    const lv1 = builds.includes("Lv 1"), lv99 = builds.includes("Lv 99");
    const [teams1, teams99] = lowTeams.get(id) ?? [0, 0];
    const of = inTeams.get(id) ?? 0;
    const often = (t: number) => t >= LOW.min && of > 0 && t / of >= LOW.share;
    return {
      id, tier, rank: r, mix: m, comps: n, bench: bench.get(id) ?? 0, ...(filler !== undefined ? { overFiller: filler } : {}), builds, partners, same: [...(others.get(id) ?? [])].sort((a, b) => a - b),
      ...(lv1 || lv99 || teams1 || teams99 ? { low: { lv1, lv99, teams1, teams99, of, often1: often(teams1), often99: often(teams99) } } : {}),
      ...(scores[String(id)] != null ? { score: scores[String(id)] } : {}),
      ...(box != null ? { box } : {}),
      ...(own != null ? { worth: { points: own, rank: worthRank.get(id)!, of: worth.size } } : {}),
      ...(place ? { place } : {}),
      ...(lossAvg != null ? {
        reliance: {
          level: lossAvg >= 2 ? "key" as const : lossAvg >= 0.75 ? "some" as const : "easy" as const,
          loss: lossAvg,
          subs: [...l!.subs.entries()].map(([sid, k]) => ({ id: sid, n: k })).sort((a, b) => b.n - a.n || a.id - b.id).slice(0, 3),
        },
      } : {}),
    };
  });
  const order = (u: TierUnit) => TIERS.indexOf(u.tier);
  out.sort((a, b) => order(a) - order(b) || (b.box ?? -99) - (a.box ?? -99) || b.mix - a.mix || a.rank - b.rank || a.id - b.id);
  store.set(side, out);
  return out;
}
