/**
 * A full Grand Party run (docs/GP_FULL_PLAN.md section 3, user 2026-12-01): match 1, then match 2 starting with the GP
 * special charge and uses match 1 left (both sides; charge carried at most 100%), then match 3. Two wins of three win
 * the GP. Match 3 isn't played in the game after a 2-0, but it's always simulated here: its numbers count for the runs
 * where it matters, and the per-match stats stay whole.
 *
 * After match 1 the game lets you swap your last two teams (not change them). So each run also plays matches 2 and 3
 * the other way round from the same match 1 ("swap"), and the summary picks, for each kind of match-1 result (won or
 * lost, how full each special is, uses left), the order that wins the GP more often: the GP win rate when you decide
 * that well. "all" does the same for each of your 3 teams going first (every order).
 *
 * Seeds: run i's match in slot k is seed baseSeed + 3i + k (vary "all"), whichever of your teams plays it, so every
 * order meets the same battles, and a match can be opened in the One battle box with its seed and start charge.
 */
import type { UnitRecord } from "../data/schema";
import type { GlobalRule } from "../engine/rules";
import type { GpOptions } from "../engine/gp";
import type { GpAt, TeamConfig } from "../engine/types";
import { simulateBattle } from "./battle";
import type { SimResult } from "./types";

type Db = { byId: Map<number, UnitRecord> };

export interface GpRunSetup {
  /** Your 3 teams and theirs, in match order, each carrying its side's leader (gpParty syncLeader). A team's own
   *  `gpLaunch` is its launch plan (unset: as soon as it's full). */
  atk: TeamConfig[];
  def: TeamConfig[];
  /** The season and anything else for every battle; each side's start charge (%) for match 1. */
  gp: Pick<GpOptions, "season">;
  start?: { atk?: number; def?: number };
  /** "fixed": your order only; "swap": also your last two swapped after match 1 (the game allows it); "all": also each
   *  of your teams first. */
  orders?: "fixed" | "swap" | "all";
  /** Also play each match of your order with your special never launched (the restart case). */
  noSpecial?: boolean;
  /**
   * Only the matches from `from` on (the team generator's charge-worth tables): each run starts there with `start`'s
   * charge (uses all) and `byCount` counts its wins in those matches.
   */
  tail?: { from: number };
}

/** One side's GP state between matches: charge in % of the requirement (0-100), uses left (undefined: all). */
export interface Carry { pct: number; uses?: number }
interface State { atk: Carry; def: Carry }

/** Kinds of match-1 results the order after it is decided on. */
export function bucketKey(won: boolean, s: State): string {
  const q = (p: number, n: number) => Math.round((p / 100) * n);
  return `${won ? "W" : "L"}${q(s.atk.pct, 4)}${Math.min(2, s.atk.uses ?? 2)}${q(s.def.pct, 2)}${Math.min(2, s.def.uses ?? 2)}`;
}

export interface GpRunStats {
  /** GP runs. */
  n: number;
  /** In your order, with your teams as they are (no swap): GP wins, wins per match, total wins 0-3. */
  gpWins: number;
  wins: number[];
  byCount: number[];
  /** Matches that are played in the game (match 3 only after a 1-1). */
  played: number[];
  /** Your / their charge going into and coming out of each match (sums of %), and runs where you launched in it. */
  inAtk: number[]; inDef: number[]; outAtk: number[]; outDef: number[];
  launched: number[];
  /** Histogram of your charge going into each match (10 bins of 10%, 100% in the last). */
  inHist: number[][];
  /** Wins of each match with your special never launched in it (noSpecial). */
  noSpecialWins?: number[];
  /**
   * Order decisions: for first team f, match-1 result bucket b, the GP wins of the two orders of the rest
   * ([as given, swapped]) and the count: `${f}|${b}` -> [winsA, winsB, n].
   */
  decide?: Record<string, number[]>;
  /** The orders played ("fixed", "swap", "all"). */
  orders: NonNullable<GpRunSetup["orders"]>;
  /** Battles simulated. */
  sims: number;
}

export function emptyGpStats(orders: GpRunStats["orders"], noSpecial: boolean): GpRunStats {
  const z = () => [0, 0, 0];
  return {
    n: 0, gpWins: 0, wins: z(), byCount: [0, 0, 0, 0], played: z(), inAtk: z(), inDef: z(), outAtk: z(), outDef: z(), launched: z(),
    inHist: [0, 1, 2].map(() => new Array<number>(10).fill(0)), ...(noSpecial ? { noSpecialWins: z() } : {}), ...(orders !== "fixed" ? { decide: {} } : {}), orders, sims: 0,
  };
}

const addArr = (a: number[], b: number[]) => a.map((x, i) => x + (b[i] ?? 0));
export function mergeGpStats(a: GpRunStats | undefined, b: GpRunStats | undefined): GpRunStats | undefined {
  if (!a || !b) return a ?? b;
  const decide = a.decide || b.decide ? { ...a.decide } : undefined;
  if (decide) for (const [k, v] of Object.entries(b.decide ?? {})) decide[k] = decide[k] ? addArr(decide[k]!, v) : [...v];
  return {
    n: a.n + b.n, gpWins: a.gpWins + b.gpWins, wins: addArr(a.wins, b.wins), byCount: addArr(a.byCount, b.byCount), played: addArr(a.played, b.played),
    inAtk: addArr(a.inAtk, b.inAtk), inDef: addArr(a.inDef, b.inDef), outAtk: addArr(a.outAtk, b.outAtk), outDef: addArr(a.outDef, b.outDef),
    launched: addArr(a.launched, b.launched), inHist: a.inHist.map((h, k) => addArr(h, b.inHist[k]!)),
    ...(a.noSpecialWins && b.noSpecialWins ? { noSpecialWins: addArr(a.noSpecialWins, b.noSpecialWins) } : {}),
    ...(decide ? { decide } : {}), orders: a.orders, sims: a.sims + b.sims,
  };
}

/** What a side has left after a battle: the charge (capped at 100%, user 2026-12-01) and uses. */
function carryOut(r: SimResult, side: "atk" | "def", prev: Carry): Carry {
  const g = r.gp?.[side];
  if (!g || !g.need) return prev;
  const last = g.trace.at(-1)?.[1] ?? 0;
  return { pct: Math.max(0, Math.min(100, (last / g.need) * 100)), uses: Math.max(0, g.uses - g.launches.length) };
}

/** Plays one match from a state. */
function playMatch(db: Db, setup: GpRunSetup, rules: GlobalRule[], seed: number, atk: TeamConfig, def: TeamConfig, st: State, launch?: GpAt): { won: boolean; out: State; launched: boolean; r: SimResult } {
  const team = launch === undefined ? atk : { ...atk, gpLaunch: launch };
  const r = simulateBattle(db, team, def, {
    seed, rules, recordEvents: false, recordDraws: false, mode: "gp",
    gp: { season: setup.gp.season, atk: { startPct: st.atk.pct, ...(st.atk.uses != null ? { usesLeft: st.atk.uses } : {}) }, def: { startPct: st.def.pct, ...(st.def.uses != null ? { usesLeft: st.def.uses } : {}) } },
  });
  return { won: r.winner === "atk", out: { atk: carryOut(r, "atk", st.atk), def: carryOut(r, "def", st.def) }, launched: !!r.gp?.atk?.launches.length, r };
}

/**
 * GP runs `start`, `start + step`, ... below `runs` (one worker's share), added to `stats`.
 */
export function simulateGpRuns(db: Db, setup: GpRunSetup, rules: GlobalRule[], baseSeed: number, runs: number[], stats?: GpRunStats): GpRunStats {
  const orders = setup.orders ?? "swap";
  const x = stats ?? emptyGpStats(orders, !!setup.noSpecial);
  const st0: State = { atk: { pct: Math.min(100, setup.start?.atk ?? 0) }, def: { pct: Math.min(100, setup.start?.def ?? 0) } };
  const firsts = orders === "all" ? [0, 1, 2] : [0];
  if (setup.tail) {
    for (const i of runs) {
      x.n++;
      let st = st0, w = 0;
      for (let k = setup.tail.from; k < setup.atk.length; k++) {
        const m = playMatch(db, setup, rules, baseSeed + 3 * i + k, setup.atk[k]!, setup.def[k]!, st);
        x.sims++;
        if (m.won) { w++; x.wins[k]!++; }
        st = m.out;
      }
      x.byCount[w]!++;
    }
    return x;
  }
  for (const i of runs) {
    const seed = (k: number) => baseSeed + 3 * i + k;
    x.n++;
    for (const f of firsts) {
      const rest = [0, 1, 2].filter((t) => t !== f);
      const m1 = playMatch(db, setup, rules, seed(0), setup.atk[f]!, setup.def[0]!, st0);
      x.sims++;
      const tails = orders === "fixed" && f === 0 ? [rest] : [rest, [rest[1]!, rest[0]!]];
      const gpWon: boolean[] = [];
      tails.forEach((tail, o) => {
        const m2 = playMatch(db, setup, rules, seed(1), setup.atk[tail[0]!]!, setup.def[1]!, m1.out);
        const m3 = playMatch(db, setup, rules, seed(2), setup.atk[tail[1]!]!, setup.def[2]!, m2.out);
        x.sims += 2;
        const w = Number(m1.won) + Number(m2.won) + Number(m3.won);
        gpWon.push(w >= 2);
        // your order as it is: the per-match numbers
        if (f === 0 && o === 0) {
          const ms = [m1, m2, m3];
          const ins = [st0, m1.out, m2.out];
          if (w >= 2) x.gpWins++;
          x.byCount[w]!++;
          ms.forEach((m, k) => {
            if (m.won) x.wins[k]!++;
            if (k < 2 || Number(m1.won) + Number(m2.won) === 1) x.played[k]!++;
            x.inAtk[k]! += ins[k]!.atk.pct; x.inDef[k]! += ins[k]!.def.pct;
            x.outAtk[k]! += m.out.atk.pct; x.outDef[k]! += m.out.def.pct;
            if (m.launched) x.launched[k]!++;
            x.inHist[k]![Math.min(9, Math.floor(ins[k]!.atk.pct / 10))]!++;
          });
          if (x.noSpecialWins) {
            const order = [0, ...tail];
            ins.forEach((s, k) => {
              const n = playMatch(db, setup, rules, seed(k), setup.atk[order[k]!]!, setup.def[k]!, s, "never");
              x.sims++;
              if (n.won) x.noSpecialWins![k]!++;
            });
          }
        }
      });
      if (x.decide && tails.length === 2) {
        const key = `${f}|${bucketKey(m1.won, m1.out)}`;
        const d = (x.decide[key] ??= [0, 0, 0]);
        d[0]! += Number(gpWon[0]); d[1]! += Number(gpWon[1]); d[2]!++;
      }
    }
  }
  return x;
}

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
