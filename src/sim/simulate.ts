import type { UnitRecord } from "../data/schema";
import type { GlobalRule } from "../engine/rules";
import type { GpAt, TeamConfig } from "../engine/types";
import { assaultScore, type AssaultSettings } from "../engine/assault";
import { runBattle as simulateBattle } from "./engine"; // the engine picked in the settings (engine.ts)
import { mix, type Purpose, type StreamSeeds } from "./rand";
import type { SimOptions, SimResult } from "./types";
import { emptySweep, mergeSweeps, type GpSweepStats } from "../engine/gpSweep";
import { mergeGpStats, simulateGpRuns, type GpRunSetup, type GpRunStats } from "./gpRun";
export { mergeSweeps, type GpSweepStats };

/** Mode settings a win-rate run passes to every battle (and, for Assault Rumble, how to score). */
export interface RunModeOptions {
  mode?: SimOptions["mode"];
  assault?: SimOptions["assault"];
  gp?: SimOptions["gp"];
  /** Assault Rumble: the score settings (modifiers); with these the summary has `score`. */
  scoring?: AssaultSettings;
  /** Grand Party: also play every battle with each of these launch times for your GP special (the special timing
   *  search, user 2026-12-01); the summary then has `gpSweep`. */
  gpSweep?: { at: GpAt[]; side?: "atk" | "def" };
  /**
   * Full Grand Party, the team generator's "win the GP" score (docs/GP_FULL_PLAN.md section 5, user 2026-12-01): each
   * battle counts as the chance it leaves you of winning the GP, read from these tables by the battle's result and
   * your GP special's charge at its end (values at 0, 50 and 100%, straight lines between). The summary then has
   * `gpScore` (its sum), and the timing search ranks launch times by it (saving the special for the next match counts).
   */
  gpScore?: GpScoreTable;
}

/** What a battle's end is worth for the whole GP: by won / lost, at your end charge 0, 50, 100%. */
export interface GpScoreTable { win: number[]; loss: number[] }
/** A battle's GP score: the table at its result and your end charge (capped at 100%, as it carries over). */
export function gpScoreOf(t: GpScoreTable, r: SimResult): number {
  const g = r.gp?.atk;
  const c = g && g.need ? Math.max(0, Math.min(1, (g.trace.at(-1)?.[1] ?? 0) / g.need)) : 0;
  const row = r.winner === "atk" ? t.win : t.loss;
  const x = c * (row.length - 1);
  const i = Math.min(row.length - 2, Math.floor(x));
  return row[i]! + (row[i + 1]! - row[i]!) * (x - i);
}


/** One number per battle over a run (the score, or the damage alone): mergeable sums, extremes, best / worst seeds. */
export interface ValueStats {
  sum: number;
  sumSq: number;
  min: number;
  max: number;
  /** Highest / lowest values with their seeds (SEED_TOP each). */
  best: { seed: number; value: number }[];
  worst: { seed: number; value: number }[];
  /** The values themselves (up to SCORE_SAMPLE_MAX), for the histogram. */
  sample: number[];
}

/** Assault Rumble score over a run: the full score's figures, and the same ones for the damage alone. */
export interface ScoreStats extends ValueStats {
  n: number;
  /** Battles where every boss was at 0 HP at the end. */
  defeated: number;
  lifeSum: number;
  /** The damage score alone (AssaultOutcome.damage): no life score, no multipliers (the panel's "Damage only"). */
  damage: ValueStats;
  /**
   * Per sampled battle (same order as `sample`): which of your bench places came in, bits 0-2 for the 1st-3rd sub
   * (the team generator: does a bench unit rumble in during the high-scoring runs, or only add life?).
   */
  bench?: number[];
}
export const SEED_TOP = 50;
export const SCORE_SAMPLE_MAX = 20_000;

function addScore(st: ScoreStats | undefined, seed: number, score: number, damage: number, life: number, defeated: boolean, bench: number): ScoreStats {
  const x = st ?? { ...noValues(), n: 0, defeated: 0, lifeSum: 0, damage: noValues(), bench: [] };
  x.n++;
  if (defeated) x.defeated++;
  x.lifeSum += life;
  if (x.sample.length < SCORE_SAMPLE_MAX) (x.bench ??= []).push(bench);
  addValue(x, seed, score);
  addValue(x.damage, seed, damage);
  return x;
}
const noValues = (): ValueStats => ({ sum: 0, sumSq: 0, min: Infinity, max: -Infinity, best: [], worst: [], sample: [] });
function addValue(x: ValueStats, seed: number, value: number): void {
  x.sum += value; x.sumSq += value * value; x.min = Math.min(x.min, value); x.max = Math.max(x.max, value);
  x.best = topSeeds([...x.best, { seed, value }], -1);
  x.worst = topSeeds([...x.worst, { seed, value }], 1);
  if (x.sample.length < SCORE_SAMPLE_MAX) x.sample.push(value);
}
const topSeeds = (list: { seed: number; value: number }[], dir: 1 | -1) => list.sort((a, b) => dir * (a.value - b.value) || a.seed - b.seed).slice(0, SEED_TOP);
const mergeValues = (a: ValueStats, b: ValueStats): ValueStats => ({
  sum: a.sum + b.sum, sumSq: a.sumSq + b.sumSq, min: Math.min(a.min, b.min), max: Math.max(a.max, b.max),
  best: topSeeds([...a.best, ...b.best], -1), worst: topSeeds([...a.worst, ...b.worst], 1),
  sample: [...a.sample, ...b.sample].slice(0, SCORE_SAMPLE_MAX),
});

export function mergeScores(a: ScoreStats | undefined, b: ScoreStats | undefined): ScoreStats | undefined {
  if (!a || !b) return a ?? b;
  return {
    ...mergeValues(a, b),
    n: a.n + b.n, defeated: a.defeated + b.defeated, lifeSum: a.lifeSum + b.lifeSum,
    damage: mergeValues(a.damage, b.damage),
    ...(a.bench && b.bench ? { bench: [...a.bench, ...b.bench].slice(0, SCORE_SAMPLE_MAX) } : {}),
  };
}

/**
 * Win-rate runs (handoff section 1, rule 4). `vary` picks which random streams change from battle to battle; the
 * others are held at the base seed's values:
 * - "all": the plain win rate;
 * - "special": same animation lengths and attack dice, different special outcomes;
 * - "timing": same special outcomes (targets and chances of each unit's 1st, 2nd, 3rd special), different timings;
 * - "dice": only the regular-attack dice change.
 */
/** "game" = the game's own randomness (specials + attack dice) with the guessed values held fixed. */
export type Vary = "all" | "game" | Purpose;

export interface WinRateSummary {
  battles: number;
  attackerWins: number;
  winRate: number;
  /** Standard error of winRate. */
  se: number;
  /** 95% confidence half-width (1.96 x se). */
  margin: number;
  avgTime: number;
  timeouts: number;
  avgAttackersLeft: number;
  avgDefendersLeft: number;
  unsupported: Record<string, number>;
  vary: Vary;
  /** Milliseconds of simulation (for the speed readout). */
  ms: number;
  /**
   * The seeds of the battles won, lost before the time ran out, and lost on time (the attackers never win on time):
   * the lowest SEED_LIST_MAX of each. With vary "all" each one is a seed for the One battle box.
   */
  seedLists: SeedLists;
  /** Assault Rumble: the score over the battles. */
  score?: ScoreStats;
  /** Battles in which your 1st / 2nd / 3rd bench unit came in (the team generator's bench-filler check). */
  benchIn?: number[];
  /** Grand Party: the special timing search (RunModeOptions.gpSweep). */
  gpSweep?: GpSweepStats;
  /** Full Grand Party runs (src/sim/gpRun.ts): `battles` counts GP runs, `attackerWins` GP wins. */
  gpRun?: GpRunStats;
  /** The sum of the battles' GP scores (RunModeOptions.gpScore). */
  gpScore?: number;
}

/** Full Grand Party runs `start`, `start + step`, ... below `runs`, as a summary the worker pool can merge. */
export function simulateGpMany(db: { byId: Map<number, UnitRecord> }, setup: GpRunSetup, rules: GlobalRule[], baseSeed: number, idx: number[]): WinRateSummary {
  const t0 = performance.now();
  const st = simulateGpRuns(db, setup, rules, baseSeed, idx);
  return { ...summarize(st.n, st.gpWins, 0, 0, 0, 0, {}, "all", performance.now() - t0), gpRun: st };
}

export interface SeedLists { win: number[]; loss: number[]; timeout: number[] }
/** How many seeds each list keeps (the lowest ones). */
export const SEED_LIST_MAX = 1000;
const noSeeds = (): SeedLists => ({ win: [], loss: [], timeout: [] });

/** Two seed lists merged: each kept sorted, the lowest SEED_LIST_MAX. */
export function mergeSeedLists(a: SeedLists, b: SeedLists): SeedLists {
  const m = (x: number[], y: number[]) => (y.length ? [...x, ...y].sort((p, q) => p - q).slice(0, SEED_LIST_MAX) : x);
  return { win: m(a.win, b.win), loss: m(a.loss, b.loss), timeout: m(a.timeout, b.timeout) };
}

/**
 * Battle `i` of a run from `baseSeed`. vary "all": seed baseSeed + i, so a win rate from seed S plays the same battles
 * as the One battle box with seeds S, S + 1, S + 2, ... [user 2026-11-18: copy winning seeds out of a win rate].
 */
export function seedsFor(baseSeed: number, i: number, vary: Vary): { seed: number; seeds?: Partial<StreamSeeds> } {
  if (vary === "all") return { seed: baseSeed + i };
  const s = mix(baseSeed, i + 1);
  const held = (p: Purpose) => mix(mix(baseSeed, 0x51ab1e), p === "special" ? 1 : p === "timing" ? 2 : 3);
  const seeds: Partial<StreamSeeds> = { special: held("special"), timing: held("timing"), dice: held("dice") };
  const varied: Purpose[] = vary === "game" ? ["special", "dice"] : [vary];
  for (const p of varied) seeds[p] = mix(s, p === "special" ? 11 : p === "timing" ? 12 : 13);
  return { seed: s, seeds };
}

/** Which of your bench places (bits 0-2) came in during a battle. */
function benchMask(r: SimResult): number {
  let m = 0;
  for (const u of r.units) if (u.side === "atk" && u.slot >= 6 && u.slot <= 8 && !u.benched) m |= 1 << (u.slot - 6);
  return m;
}
/** Your units left standing minus theirs (the team generator's tie-break). */
function leftDiff(r: SimResult): number {
  let d = 0;
  for (const u of r.units) if (u.alive) d += u.side === "atk" ? 1 : -1;
  return d;
}

/**
 * One battle played with each launch time of `at` for your GP special (user 2026-12-01), sharing what it can: with a
 * plan of "once full, not before T", the battle is the same as one with no launch until the moment it goes off. So
 * the battle is played once with no launch first; then every T up to the moment the special was full gives the same
 * battle (as soon as full: played once), every T at or past that battle's end the no-launch one, and only the times in
 * between are played on their own. A special that's never full: one battle for every choice.
 */
export function sweepBattle(db: { byId: Map<number, UnitRecord> }, atk: TeamConfig, def: TeamConfig, opts: SimOptions, at: GpAt[], side: "atk" | "def" = "atk"): { results: SimResult[]; ready?: number; end: number; sims: number } {
  const played = new Map<GpAt, SimResult>();
  // `side`: whose special's launch time changes (their best launch for them: the full GP runs, user 2026-12-01)
  const run = (x: GpAt) => { let r = played.get(x); if (!r) { r = side === "atk" ? simulateBattle(db, { ...atk, gpLaunch: x }, def, opts) : simulateBattle(db, atk, { ...def, gpLaunch: x }, opts); played.set(x, r); } return r; };
  const never = run("never");
  const g = never.gp?.[side];
  const ready = g && g.uses > 0 ? g.readyAt[0] : undefined;
  const end = never.time;
  const results = at.map((x) => (x === "never" || ready == null || ready >= end || x >= end ? never : x <= ready ? run(0) : run(x)));
  return { results, ...(ready != null && ready < end ? { ready } : {}), end, sims: played.size };
}

export function simulateMany(
  db: { byId: Map<number, UnitRecord> },
  attackers: TeamConfig,
  defenders: TeamConfig,
  battles: number,
  startIndex = 0,
  rules: GlobalRule[] = [],
  baseSeed = 1,
  vary: Vary = "all",
  modeOpts: RunModeOptions = {},
): WinRateSummary {
  const t0 = performance.now();
  let score: ScoreStats | undefined;
  const { scoring, ...simMode } = modeOpts;
  let wins = 0, time = 0, timeouts = 0, atkLeft = 0, defLeft = 0;
  const unsupported: Record<string, number> = {};
  const lists = noSeeds();
  const benchIn = [0, 0, 0];
  const { gpSweep, gpScore: scoreTable, ...battleMode } = simMode;
  let gpScore = 0;
  const sweep = gpSweep ? emptySweep(gpSweep.at) : undefined;
  for (let i = 0; i < battles; i++) {
    const s = seedsFor(baseSeed, startIndex + i, vary);
    const opts: SimOptions = { ...s, rules, recordEvents: false, recordDraws: false, ...battleMode };
    let r: SimResult | undefined;
    if (sweep) {
      const sw = sweepBattle(db, attackers, defenders, opts, sweep.at, gpSweep!.side);
      const x = sweep;
      x.n++; x.sims += sw.sims; x.endSum += sw.end;
      if (sw.ready != null) { x.readyN++; x.readySum += sw.ready; x.readyHist[Math.min(9, Math.floor(sw.ready / 10))]!++; }
      sw.results.forEach((b, k) => {
        const won = b.winner === "atk";
        if (won) x.wins[k]!++;
        x.fit[k]! += (scoreTable ? gpScoreOf(scoreTable, b) : won ? 1 : 0) + 0.001 * leftDiff(b);
        const m = benchMask(b);
        for (let p = 0; p < 3; p++) if (m & (1 << p)) x.benchIn[k]![p]!++;
      });
      if (sw.results.some((b) => (b.winner === "atk") !== (sw.results[0]!.winner === "atk"))) x.swing++;
      // the battle with your own launch plan: one of those when it's the same (as soon as full, never, a set time)
      const own = attackers.gpLaunch ?? (() => { const l = battleMode.gp?.atk?.launch; return !l || l.mode === "ready" ? 0 : l.mode === "never" ? "never" : l.mode === "after" ? l.at : undefined; })();
      const k = own === undefined || gpSweep!.side === "def" ? -1 : sweep.at.indexOf(own);
      if (k >= 0) r = sw.results[k];
    }
    r ??= simulateBattle(db, attackers, defenders, opts);
    const bench = benchMask(r);
    for (let p = 0; p < 3; p++) if (bench & (1 << p)) benchIn[p]!++;
    if (r.assault && scoring) score = addScore(score, s.seed, assaultScore(r.assault, scoring), r.assault.damage, r.assault.life, r.assault.defeated, bench);
    if (r.winner === "atk") wins++;
    if (scoreTable) gpScore += gpScoreOf(scoreTable, r);
    // losses on time (in Grand Party the attackers can also win on time: more units standing)
    if (r.reason === "timeout" && r.winner !== "atk") timeouts++;
    const list = r.winner === "atk" ? lists.win : r.reason === "timeout" ? lists.timeout : lists.loss;
    if (list.length < SEED_LIST_MAX) list.push(s.seed);
    time += r.time;
    for (const u of r.units) if (u.alive) { if (u.side === "atk") atkLeft++; else defLeft++; }
    for (const [k, v] of Object.entries(r.unsupported)) unsupported[k] = Math.max(unsupported[k] ?? 0, v);
  }
  const sum = { ...summarize(battles, wins, time, timeouts, atkLeft, defLeft, unsupported, vary, performance.now() - t0, lists), benchIn, ...(sweep ? { gpSweep: sweep } : {}), ...(scoreTable ? { gpScore } : {}) };
  return score ? { ...sum, score } : sum;
}

export function summarize(n: number, wins: number, time: number, timeouts: number, atkLeft: number, defLeft: number, unsupported: Record<string, number>, vary: Vary, ms: number, seedLists: SeedLists = noSeeds()): WinRateSummary {
  const p = n ? wins / n : 0;
  const se = n ? Math.sqrt((p * (1 - p)) / n) : 0;
  return {
    battles: n, attackerWins: wins, winRate: p, se, margin: 1.96 * se,
    avgTime: n ? time / n : 0, timeouts, avgAttackersLeft: n ? atkLeft / n : 0, avgDefendersLeft: n ? defLeft / n : 0,
    unsupported, vary, ms, seedLists,
  };
}

export function mergeSummaries(a: WinRateSummary, b: WinRateSummary): WinRateSummary {
  const n = a.battles + b.battles;
  const unsupported = { ...a.unsupported };
  for (const [k, v] of Object.entries(b.unsupported)) unsupported[k] = Math.max(unsupported[k] ?? 0, v);
  const m = summarize(
    n, a.attackerWins + b.attackerWins, a.avgTime * a.battles + b.avgTime * b.battles, a.timeouts + b.timeouts,
    a.avgAttackersLeft * a.battles + b.avgAttackersLeft * b.battles, a.avgDefendersLeft * a.battles + b.avgDefendersLeft * b.battles,
    unsupported, a.vary, a.ms + b.ms, mergeSeedLists(a.seedLists, b.seedLists),
  );
  const score = mergeScores(a.score, b.score);
  const benchIn = a.benchIn && b.benchIn ? a.benchIn.map((x, i) => x + (b.benchIn![i] ?? 0)) : undefined;
  const gpSweep = mergeSweeps(a.gpSweep, b.gpSweep);
  const gpRun = mergeGpStats(a.gpRun, b.gpRun);
  const gpScore = a.gpScore != null || b.gpScore != null ? (a.gpScore ?? 0) + (b.gpScore ?? 0) : undefined;
  const mb = { ...m, ...(benchIn ? { benchIn } : {}), ...(gpSweep ? { gpSweep } : {}), ...(gpRun ? { gpRun } : {}), ...(gpScore != null ? { gpScore } : {}) };
  return score ? { ...mb, score } : mb;
}
