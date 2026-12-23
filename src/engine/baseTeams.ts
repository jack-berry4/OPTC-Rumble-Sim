/**
 * The generator's base-team library (lab runs H2/H3, docs/RUNS_2026-12-22.md; scripts/meta/exportBases.ts): strong
 * teams found for sampled player boxes against every single match and the league mix, picked to spread over opponents
 * and over what different boxes field. The generator starts from the ones that fit the player's box and opponent best,
 * before the meta comps (src/engine/meta.ts metaTemplates), so a search with many units excluded or under-built has
 * good, reachable starts.
 */
import type { Template } from "./generator";
import type { TeamConfig } from "./types";
import { SINGLE_MATCHES } from "./singleMatches";
import file from "./base-teams.json";

export interface BaseTeam { units: (number | null)[]; vs: string[]; fit: number; cases: number }
interface BaseTeamsFile { generated: string; atk: BaseTeam[]; def: BaseTeam[] }
const LIB = file as BaseTeamsFile;

const idsOf = (t: TeamConfig) => new Set(t.members.filter((m) => m && !m.filler).map((m) => m!.unitId));
const jaccard = (a: Set<number>, b: Set<number>) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / Math.max(1, a.size + b.size - n); };

/** How much a base team suits this opponent: 1 if it was found against it, else the best unit overlap between the opponent and the single matches it was found against (0-1). */
export function suitability(t: BaseTeam, opp: Set<number>, singles: Map<string, Set<number>>): number {
  let best = 0;
  for (const v of t.vs) {
    const s = singles.get(v);
    if (!s) continue;
    const j = jaccard(opp, s);
    if (j >= 0.999) return 1;
    best = Math.max(best, j);
  }
  return best;
}

/**
 * The library's teams as generator starts: fewest units the player lacks first (twins count via `idOf`), then the
 * most suited to the opponent, then the strongest; `limit` at most.
 */
export function baseTemplates(side: "atk" | "def", have: Set<number> | undefined, opponent: TeamConfig | undefined, limit = 20, lib: BaseTeam[] = LIB[side] ?? []): Template[] {
  if (!lib.length) return [];
  const singles = new Map(SINGLE_MATCHES.map((s) => [s.id, idsOf(s.team as TeamConfig)]));
  const opp = opponent ? idsOf(opponent) : new Set<number>();
  return lib
    .map((t) => ({ t, miss: have ? t.units.filter((id) => id != null && !have.has(id)).length : 0, suit: opp.size ? suitability(t, opp, singles) : 0 }))
    .sort((a, b) => a.miss - b.miss || b.suit - a.suit || b.t.fit - a.t.fit)
    .slice(0, limit)
    .map(({ t, miss }, i) => ({ title: `Base team ${i + 1}${miss ? `, ${miss} missing` : ""}`, units: t.units }));
}
