/**
 * The team generator's "win the GP" score for match k (docs/GP_FULL_PLAN.md section 5, user 2026-12-01): what a
 * battle of match k is worth for the whole GP, by its result and the charge your GP special has left at its end.
 *
 * - The wins before match k: from GP runs of matches 1 to k as they are (match 1: none).
 * - What comes after: GP runs of the later matches, starting with your special 0, 50 and 100% full (theirs: what
 *   it has on average after match k), counting how many of them you win.
 * - A battle's score: the chance of 2 wins in all, adding up those (a win in match k with a full special counts what
 *   the full special does in the next match).
 */
import type { UnitRecord } from "../data/schema";
import type { GpSeasonRules } from "../engine/gp";
import type { GlobalRule } from "../engine/rules";
import type { TeamConfig } from "../engine/types";
import { emptyGpStats, mergeGpStats, type GpRunSetup, type GpRunStats } from "../sim/gpRun";
import type { GpScoreTable } from "../sim/simulate";
import type { Lane } from "./simPool";

export const TABLE_RUNS = 150;
export const TABLE_CHARGES = [0, 50, 100];

/** GP runs on a lane, cut into shares for the workers. */
async function runStats(lane: Lane, setup: GpRunSetup, runs: number, seed: number, rules: GlobalRule[], units: UnitRecord[], parts: number): Promise<GpRunStats> {
  const k = Math.max(1, Math.min(parts, runs));
  const res = await Promise.all(Array.from({ length: k }, (_, i) => lane.run({ atk: setup.atk[0]!, def: setup.def[0]!, battles: runs, seed, rules, vary: "all", start: i, step: k, units, gpRun: setup })));
  return res.map((s) => s.gpRun!).reduce((a, b) => mergeGpStats(a, b)!) ?? emptyGpStats("fixed", false);
}

export interface GpMatchContext {
  table: GpScoreTable;
  /** Your / their charge going into match k (average %), for its battles. */
  inAtk: number;
  inDef: number;
  /** Chance of each number of wins before match k. */
  before: number[];
  /** Battles this took. */
  sims: number;
}

/** The score table for match `k` of these teams (both sides' 3 teams in order, each with its leader and plan). */
export async function gpMatchContext(lane: Lane, a: { atk: TeamConfig[]; def: TeamConfig[]; k: number; season?: GpSeasonRules; start: { atk: number; def: number }; rules: GlobalRule[]; seed: number; units: UnitRecord[]; parts: number; runs?: number }, onStep?: (s: string) => void): Promise<GpMatchContext> {
  const runs = a.runs ?? TABLE_RUNS;
  const base: GpRunSetup = { atk: a.atk, def: a.def, gp: { season: a.season }, start: a.start, orders: "fixed" };
  let before = [1];
  let inAtk = a.start.atk, inDef = a.start.def, theirOut = 0;
  let sims = 0;
  // the matches before (and how full their special is after match k): one set of GP runs as they are
  onStep?.(`Playing your GP as it is (${runs} runs)…`);
  const st = await runStats(lane, base, runs, a.seed, a.rules, a.units, a.parts);
  sims += st.sims;
  const n = Math.max(1, st.n);
  if (a.k > 0) {
    // wins before match k, the matches taken as independent [an approximation]
    before = [1];
    for (let j = 0; j < a.k; j++) {
      const p = st.wins[j]! / n;
      const next = new Array<number>(before.length + 1).fill(0);
      before.forEach((q, w) => { next[w]! += q * (1 - p); next[w + 1]! += q * p; });
      before = next;
    }
    inAtk = st.inAtk[a.k]! / n;
    inDef = st.inDef[a.k]! / n;
  }
  theirOut = st.outDef[a.k]! / n;
  const last = a.k >= a.atk.length - 1;
  const gpWin = (w: number, tail: number[]) => tail.reduce((s, q, r) => s + (w + r >= 2 ? q : 0), 0);
  const scoreRow = (x: number, tail: number[]) => before.reduce((s, q, w) => s + q * gpWin(w + x, tail), 0);
  if (last) {
    const row = (x: number) => scoreRow(x, [1]);
    return { table: { win: TABLE_CHARGES.map(() => row(1)), loss: TABLE_CHARGES.map(() => row(0)) }, inAtk, inDef, before, sims };
  }
  // the later matches from each charge: how many of them you win
  const tails: number[][] = [];
  for (const c of TABLE_CHARGES) {
    onStep?.(`What your special's charge is worth after match ${a.k + 1}: from ${c}% (${runs} runs)…`);
    const t = await runStats(lane, { ...base, start: { atk: c, def: theirOut }, tail: { from: a.k + 1 } }, runs, a.seed, a.rules, a.units, a.parts);
    sims += t.sims;
    tails.push(t.byCount.slice(0, a.atk.length - a.k).map((x) => x / Math.max(1, t.n)));
  }
  return { table: { win: tails.map((t) => scoreRow(1, t)), loss: tails.map((t) => scoreRow(0, t)) }, inAtk, inDef, before, sims };
}
