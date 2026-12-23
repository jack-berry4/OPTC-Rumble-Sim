/** What a full Grand Party run's stats come to (src/sim/gpRun.ts), for the page. */
import type { GpRunStats } from "./gpRun";

/** The summary of GP runs: rates and averages, and the best orders. */
export interface GpRunSummary {
  n: number;
  /** In your order, as it is. */
  gp: number;
  gpMargin: number;
  /** Total wins 0-3 (shares). */
  byCount: number[];
  match: { win: number; margin: number; played: number; inAtk: number; inDef: number; outAtk: number; outDef: number; launched: number; noSpecial?: number; inHist: number[] }[];
  /** Deciding the swap after match 1 well (your first team as it is), and with every first team ("all"). */
  withSwap?: { gp: number; swapShare: number };
  /** Each first team (your team index), deciding the rest well. */
  firsts?: { first: number; gp: number }[];
  /** Fixed orders of your teams (your team index per match) with their GP win rate, best first (from the decision
   *  counts: each first team's two orders). */
  fixedOrders?: { order: number[]; gp: number }[];
  simsPer: number;
}

export function gpRunSummary(s: GpRunStats): GpRunSummary {
  const n = Math.max(1, s.n);
  const rate = (w: number, m = n) => w / Math.max(1, m);
  const marg = (p: number, m = n) => 1.96 * Math.sqrt((p * (1 - p)) / Math.max(1, m));
  const gp = rate(s.gpWins);
  const out: GpRunSummary = {
    n: s.n, gp, gpMargin: marg(gp), byCount: s.byCount.map((c) => rate(c)),
    match: [0, 1, 2].map((k) => {
      const win = rate(s.wins[k]!);
      return {
        win, margin: marg(win), played: rate(s.played[k]!), inAtk: rate(s.inAtk[k]!), inDef: rate(s.inDef[k]!), outAtk: rate(s.outAtk[k]!), outDef: rate(s.outDef[k]!),
        launched: rate(s.launched[k]!), ...(s.noSpecialWins ? { noSpecial: rate(s.noSpecialWins[k]!) } : {}), inHist: s.inHist[k]!.map((c) => rate(c)),
      };
    }),
    simsPer: s.sims / n,
  };
  if (s.decide) {
    const byFirst = new Map<number, { best: number; swaps: number; a: number; b: number }>();
    for (const [key, [a, b, c]] of Object.entries(s.decide)) {
      const f = Number(key.split("|")[0]);
      const e = byFirst.get(f) ?? { best: 0, swaps: 0, a: 0, b: 0 };
      e.best += Math.max(a!, b!); if (b! > a!) e.swaps += c!; e.a += a!; e.b += b!;
      byFirst.set(f, e);
    }
    const f0 = byFirst.get(0);
    if (f0) out.withSwap = { gp: rate(f0.best), swapShare: rate(f0.swaps) };
    if (byFirst.size > 1) {
      out.firsts = [...byFirst].map(([first, e]) => ({ first, gp: rate(e.best) })).sort((p, q) => q.gp - p.gp);
      out.fixedOrders = [...byFirst].flatMap(([f, e]) => {
        const rest = [0, 1, 2].filter((t) => t !== f);
        return [{ order: [f, ...rest], gp: rate(e.a) }, { order: [f, rest[1]!, rest[0]!], gp: rate(e.b) }];
      }).sort((p, q) => q.gp - p.gp);
    }
  }
  return out;
}
