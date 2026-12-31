/**
 * The Investment Test's placement test (user 2026-12-30): the same units, only their places change. Each round plays
 * every swap of two places (field and bench) against the order so far, on the same battles; the promising ones get more
 * battles (two or more good swaps that don't share a place are also tried together), and the best has to win again on
 * battles it wasn't picked on before it's kept. It stops when no single swap is clearly better, or after MAX_ROUNDS.
 */
import { matters, MIN_POINTS, pairedDelta, scoreDelta, worthMore, type Delta } from "../engine/invest";
import type { MemberConfig, TeamConfig } from "../engine/types";
import type { WinRateSummary } from "../sim/simulate";
import type { InvestJob, InvestResult, InvestSide } from "./InvestRun";
import type { Lane } from "./simPool";

export const MAX_ROUNDS = 4;
/** Swaps per round that get the full count. */
const CONTENDERS = 6;
/** Confirming battles per seed block (≤ SEED_LIST_MAX, so blocks never share a battle). */
const BLOCK = 1000;

/** One change kept: the places swapped (one pair, or several at once) and what it added on fresh battles. */
export interface OrderMove { swaps: [number, number][]; delta: Delta }
export interface OrderResult {
  metric: InvestResult["metric"];
  side: InvestSide;
  /** The team's places in the best order found so far. */
  members: (MemberConfig | null)[];
  moves: OrderMove[];
  /** The best order against the one it started from, on battles used for nothing else (when finished, and changed). */
  total?: Delta;
  /** No single swap is clearly better any more (false: stopped, or out of rounds). */
  settled: boolean;
  finished: boolean;
  battles: number;
}

/** Every pair of places that both hold a unit. */
export function swapPairs(members: readonly (MemberConfig | null)[]): [number, number][] {
  const at = members.map((m, i) => (m ? i : -1)).filter((i) => i >= 0);
  return at.flatMap((a, k) => at.slice(k + 1).map((b): [number, number] => [a, b]));
}
export function applySwaps<T>(members: readonly T[], swaps: readonly (readonly [number, number])[]): T[] {
  const out = members.slice();
  for (const [a, b] of swaps) { const x = out[a]!; out[a] = out[b]!; out[b] = x; }
  return out;
}
/** The good swaps that don't share a place, best first. */
export function disjoint(list: { swap: [number, number]; d: Delta }[]): [number, number][] {
  const used = new Set<number>(), out: [number, number][] = [];
  for (const { swap, d } of [...list].sort((a, b) => b.d.d - a.d.d)) {
    if (!(d.d > d.margin) || swap.some((p) => used.has(p))) continue;
    swap.forEach((p) => used.add(p));
    out.push(swap);
  }
  return out;
}

/** About how many battles the search takes: one round that finds nothing, to every round finding something. */
export function orderBattles(pairs: number, b: { first: number; full: number }): { low: number; high: number } {
  if (!pairs) return { low: 0, high: 0 };
  const scan = (pairs + 1) * b.first;
  return { low: scan, high: MAX_ROUNDS * (scan + (CONTENDERS + 1) * (b.full - b.first) + 3 * b.full) + 2 * b.full };
}

/** Runs the search. `onProgress` gets battles done and a rough total; `onOrder` the best order after each round. */
export async function runOrder(job: InvestJob, b: { first: number; full: number }, onProgress: (done: number, total: number) => void, onOrder: (r: OrderResult) => void, lane: Lane, poolSize: number): Promise<OrderResult> {
  const { mergeSummaries } = await import("../sim/simulate");
  const { side } = job.settings;
  const own = side === "atk" ? job.atk : job.def;
  const metric: OrderResult["metric"] = job.modeOpts.scoring ? "score" : "win";
  const K = Math.max(1, poolSize);
  let done = 0, total = 0;
  const play = async (members: (MemberConfig | null)[], from: number, to: number, seed: number): Promise<WinRateSummary> => {
    const team: TeamConfig = { ...own, members };
    const parts = await Promise.all(Array.from({ length: Math.min(K, to - from) }, (_, k) => lane.run({ atk: side === "atk" ? team : job.atk, def: side === "def" ? team : job.def, battles: to, seed, rules: job.rules, vary: "all", start: from + k, step: K, units: job.units, modeOpts: job.modeOpts })
      .then((x) => { done += x.battles; onProgress(done, Math.max(total, done)); return x; })));
    return parts.reduce((x, y) => mergeSummaries(x, y));
  };
  const diff = (x: WinRateSummary, y: WinRateSummary, seed: number): Delta => metric === "score"
    ? scoreDelta(x.score ?? { n: 0, sum: 0, sumSq: 0 }, y.score ?? { n: 0, sum: 0, sumSq: 0 })
    : pairedDelta(x.seedLists, y.seedLists, seed, Math.min(x.battles, y.battles), side === "def");
  // what an order did on the search battles, so a later round doesn't play it again (`n` battles so far)
  const seen = new Map<string, { sum: WinRateSummary; n: number }>();
  const search = async (members: (MemberConfig | null)[], n: number): Promise<WinRateSummary> => {
    const key = members.map((m) => (m ? own.members.indexOf(m) : -1)).join();
    const had = seen.get(key);
    if (had && had.n >= n) return had.sum;
    const more = await play(members, had?.n ?? 0, n, job.seed);
    const sum = had ? mergeSummaries(had.sum, more) : more;
    seen.set(key, { sum, n });
    return sum;
  };
  const res: OrderResult = { metric, side, members: own.members.slice(), moves: [], settled: false, finished: false, battles: 0 };
  const pairs = swapPairs(own.members);
  for (let round = 0; round < MAX_ROUNDS && pairs.length; round++) {
    total = done + orderBattles(pairs.length, b).low;
    onProgress(done, total);
    const cur = res.members;
    const rows = await Promise.all([[] as [number, number][], ...pairs.map((p) => [p])].map((sw) => search(applySwaps(cur, sw), b.first)));
    const base = rows[0]!;
    const good = pairs.map((swap, i) => ({ swap, d: diff(base, rows[i + 1]!, job.seed) }))
      .filter((x) => x.d.d > 0 && worthMore(x.d, MIN_POINTS)).sort((x, y) => y.d.d - x.d.d).slice(0, CONTENDERS);
    let kept: OrderMove | undefined;
    if (good.length) {
      total = done + (good.length + 1) * (b.full - b.first) + 3 * b.full;
      const [baseFull, ...full] = await Promise.all([[] as [number, number][], ...good.map((g) => [g.swap])].map((sw) => search(applySwaps(cur, sw), b.full)));
      const tried = good.map((g, i) => ({ swap: g.swap, d: diff(baseFull!, full[i]!, job.seed) }));
      const options = tried.map((x) => ({ swaps: [x.swap], d: x.d }));
      const both = disjoint(tried);
      if (both.length > 1) options.push({ swaps: both, d: diff(baseFull!, await search(applySwaps(cur, both), b.full), job.seed) });
      const best = options.sort((x, y) => y.d.d - x.d.d)[0]!;
      if (best.d.d > 0) {
        // again on battles it wasn't picked on: the best of many looks better than it is
        const seed = job.seed + BLOCK * (round + 1);
        const [x, y] = await Promise.all([play(cur, 0, b.full, seed), play(applySwaps(cur, best.swaps), 0, b.full, seed)]);
        const d = diff(x, y, seed);
        if (d.d > 0 && matters(d, MIN_POINTS)) kept = { swaps: best.swaps, delta: d };
      }
    }
    if (!kept) { res.settled = true; break; }
    res.members = applySwaps(cur, kept.swaps);
    res.moves = [...res.moves, kept];
    res.battles = done;
    onOrder({ ...res });
  }
  if (res.moves.length) {
    total = done + 2 * b.full;
    const seed = job.seed + BLOCK * (MAX_ROUNDS + 1);
    const [x, y] = await Promise.all([play(own.members, 0, b.full, seed), play(res.members, 0, b.full, seed)]);
    res.total = diff(x, y, seed);
  }
  res.finished = true;
  res.battles = done;
  onOrder({ ...res });
  return { ...res };
}
