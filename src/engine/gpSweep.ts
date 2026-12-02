/**
 * Grand Party special timing search (user 2026-12-01): its tallies, merged across workers, and what they say. The
 * battles are played in src/sim/simulate.ts (sweepBattle); this file has no simulator code, so the team generator and
 * the page can read results without loading it.
 */
import type { GpAt } from "./types";

/**
 * The special timing search's tallies (user 2026-12-01): your team's GP special launched once full and not before each
 * time of `at` (0: as soon as full; "never"), on the same battles (seeds). Per choice: battles won, the team
 * generator's fitness (wins + 0.001 x (your units left - theirs)), and how often each bench place came in.
 */
export interface GpSweepStats {
  at: GpAt[];
  wins: number[];
  fit: number[];
  benchIn: number[][];
  /** Battles (seeds). */
  n: number;
  /** Battles in which your special was full before the battle ended (with no launch), and the sum of those times. */
  readyN: number;
  readySum: number;
  /** Those times by 10-second bucket (0-10 s, 10-20 s, ...). */
  readyHist: number[];
  /** Battles in which the launch time changed who won. */
  swing: number;
  /** The battles' length with no launch, summed. */
  endSum: number;
  /** Battles simulated for it (fewer than choices x battles: see sweepBattle). */
  sims: number;
}

export const emptySweep = (at: GpAt[]): GpSweepStats => ({ at, wins: at.map(() => 0), fit: at.map(() => 0), benchIn: at.map(() => [0, 0, 0]), n: 0, readyN: 0, readySum: 0, readyHist: new Array<number>(10).fill(0), swing: 0, endSum: 0, sims: 0 });

export function mergeSweeps(a: GpSweepStats | undefined, b: GpSweepStats | undefined): GpSweepStats | undefined {
  if (!a || !b) return a ?? b;
  const add = (x: number[], y: number[]) => x.map((v, i) => v + (y[i] ?? 0));
  return {
    at: a.at, wins: add(a.wins, b.wins), fit: add(a.fit, b.fit), benchIn: a.benchIn.map((x, i) => add(x, b.benchIn[i] ?? [])), n: a.n + b.n,
    readyN: a.readyN + b.readyN, readySum: a.readySum + b.readySum, readyHist: add(a.readyHist, b.readyHist), swing: a.swing + b.swing,
    endSum: a.endSum + b.endSum, sims: a.sims + b.sims,
  };
}

/** One launch time's result. */
export interface SweepRow { at: GpAt; rate: number; fit: number; margin: number }

/** What a sweep says: each launch time's win rate, the best one, the times about as good, and when it was full. */
export function sweepSummary(s: GpSweepStats) {
  const n = Math.max(1, s.n);
  const rows: SweepRow[] = s.at.map((at, i) => {
    const rate = s.wins[i]! / n;
    return { at, rate, fit: s.fit[i]! / n, margin: 1.96 * Math.sqrt(Math.max(rate * (1 - rate), 1 / n) / n) };
  });
  const asap = rows.find((r) => r.at === 0);
  const never = rows.find((r) => r.at === "never");
  const times = rows.filter((r) => typeof r.at === "number").sort((a, b) => (a.at as number) - (b.at as number));
  // the best: the most wins (ties: more of your units left), then the earliest launch, never last
  const order = [...times, ...(never ? [never] : [])];
  const best = order.reduce((b, r) => (r.fit > b.fit + 1e-12 ? r : b), order[0]!);
  // launch times as good as the best within its 95% range, as one stretch around it (numbers only)
  const ok = (r: SweepRow) => r.rate >= best.rate - best.margin;
  let lo: number | undefined, hi: number | undefined;
  if (typeof best.at === "number") {
    const i = times.findIndex((r) => r.at === best.at);
    let a = i, b = i;
    while (a > 0 && ok(times[a - 1]!)) a--;
    while (b < times.length - 1 && ok(times[b + 1]!)) b++;
    lo = times[a]!.at as number; hi = times[b]!.at as number;
  }
  return {
    rows, best, asap, never, lo, hi,
    readyShare: s.readyN / n, readyAvg: s.readyN ? s.readySum / s.readyN : undefined,
    swing: s.swing / n, avgEnd: s.endSum / n, simsPer: s.sims / n,
  };
}
