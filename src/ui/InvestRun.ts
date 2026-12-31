/**
 * Investment Test runs (src/engine/invest.ts): each chosen unit walked up its investment path, one cumulative step
 * at a time, every version on the same battles as the team as it is (paired: luck mostly cancels). A step's worth is
 * the difference to the version before it, so the steps add up to the whole path. A first pass for every version,
 * then more battles for the steps that could reach the shown minimum. Runs on the page's worker pool
 * (src/ui/simPool.ts) with the Battle engine setting, like the win rate and the generator.
 */
import type { UnitRecord } from "../data/schema";
import type { GlobalRule } from "../engine/rules";
import type { MemberConfig, TeamConfig } from "../engine/types";
import type { Cc } from "../engine/stats";
import { canInvest, investPath, matters, MIN_POINTS, pairedDelta, PATH_KINDS, scoreDelta, worthMore, type Delta, type PathKind, type PathStep } from "../engine/invest";
import type { RunModeOptions, WinRateSummary } from "../sim/simulate";
import { simPool, type Lane } from "./simPool";

export type InvestSide = "atk" | "def";
export type Precision = "quick" | "normal" | "thorough";
/** Battles per version: the first pass, and in all for the ones that could matter (≤ SEED_LIST_MAX, so every battle's
 *  outcome is kept and the pairs can be matched). */
export const PRECISION: Record<Precision, { label: string; first: number; full: number }> = {
  quick: { label: "Quick", first: 150, full: 500 },
  normal: { label: "Normal", first: 300, full: 1000 },
  thorough: { label: "Thorough", first: 600, full: 1000 },
};

/** The Investment Test's settings (one row in the tab; kept in the browser). */
export interface InvestSettings {
  side: InvestSide;
  kinds: PathKind[];
  /** The most extra copies to spend on one unit (Infinity: any). */
  copies: number;
  units: "all" | "field" | "pick";
  /** "pick": the places left out. */
  leftOut: number[];
  precision: Precision | "custom";
  /** Custom precision: battles per step in the first pass, and in all for steps that look close (CUSTOM_BOUNDS). */
  custom: { first: number; full: number };
  view: "next" | "unit";
  sort: "gain" | "place";
  /** The opponent's unconfirmed build parts at their maximum (src/engine/invest.ts maxUnknown). */
  oppMax: boolean;
  /** Find the best order of the places first (src/ui/OrderRun.ts); the investments are then tested in that order. */
  order: boolean;
  /** Test the investments (off: only the order). */
  invest: boolean;
}
export const DEFAULT_INVEST: InvestSettings = { side: "atk", kinds: [...PATH_KINDS], copies: Infinity, units: "all", leftOut: [], precision: "normal", custom: { first: 300, full: 1000 }, view: "next", sort: "gain", oppMax: false, order: true, invest: true };

export interface InvestJob {
  atk: TeamConfig;
  def: TeamConfig;
  rules: GlobalRule[];
  modeOpts: RunModeOptions;
  seed: number;
  /** The records of both teams' units (the workers get these). */
  units: UnitRecord[];
  rec: (id: number) => UnitRecord | undefined;
  settings: InvestSettings;
}

export interface UnitPath { place: number; unitId: number; steps: PathStep[] }
export interface PathResult extends UnitPath { deltas: Delta[]; total: Delta }
export interface InvestResult {
  /** Score (Assault: % of the average score) or win rate (points, from `side`'s view). */
  metric: "win" | "score";
  side: InvestSide;
  /** The baseline: win rate of `side` (0-1) or the average score. */
  base: number;
  paths: PathResult[];
  /** Every chosen unit at the end of its path. */
  team?: Delta;
  /** Units that can't be changed (typed-in stats, bosses...), already at the end of their path, and left out. */
  fixed: number[];
  done: number[];
  leftOut: number[];
  battles: number;
}

/** The places whose units the test walks up (the settings' Units choice). */
export function chosenPlaces(team: TeamConfig, s: Pick<InvestSettings, "units" | "leftOut">): number[] {
  return team.members.map((m, i) => (m ? i : -1)).filter((i) => i >= 0 && (s.units === "field" ? i < 5 : s.units === "pick" ? !s.leftOut.includes(i) : true));
}

/** Each chosen unit's path (and the units with none, or not chosen). */
export function planInvest(job: Pick<InvestJob, "atk" | "def" | "rec" | "settings">): { paths: UnitPath[]; fixed: number[]; done: number[]; leftOut: number[] } {
  const s = job.settings;
  const team = s.side === "atk" ? job.atk : job.def;
  const maxCc = team.maxCc as Cc | undefined;
  const chosen = new Set(chosenPlaces(team, s));
  const paths: UnitPath[] = [];
  const fixed: number[] = [], done: number[] = [], leftOut: number[] = [];
  team.members.forEach((m, place) => {
    if (!m) return;
    if (!chosen.has(place)) { leftOut.push(m.unitId); return; }
    const rec = job.rec(m.unitId);
    if (!rec || !canInvest(m)) { fixed.push(m.unitId); return; }
    const steps = investPath(rec, m, maxCc, { kinds: s.kinds, copies: s.copies });
    if (!steps.length) { done.push(m.unitId); return; }
    paths.push({ place, unitId: m.unitId, steps });
  });
  return { paths, fixed, done, leftOut };
}

const withMember = (team: TeamConfig, place: number, m: MemberConfig): TeamConfig => { const members = team.members.slice(); members[place] = m; return { ...team, members }; };

/** About how many battles a run takes (with the 1-point line, about two thirds of the versions get the full count). */
/** Custom precision's bounds: at least 50 battles a step; at most 1,000 (every battle's outcome is kept up to there, so
 *  the pairs can be matched); the full count is never below the first pass. */
export const CUSTOM_BOUNDS = { min: 50, max: 1000 };
export function clampCustom(c: { first: number; full: number }): { first: number; full: number } {
  const r = (n: number, lo: number) => Math.max(lo, Math.min(CUSTOM_BOUNDS.max, Math.round(Number.isFinite(n) ? n : lo)));
  const first = r(c.first, CUSTOM_BOUNDS.min);
  return { first, full: r(c.full, first) };
}
/** The battles a step gets with these settings. */
export const battlesOf = (s: Pick<InvestSettings, "precision" | "custom">) => (s.precision === "custom" ? clampCustom(s.custom) : PRECISION[s.precision]);
export function investBattles(versions: number, b: { first: number; full: number }): { low: number; high: number } {
  const { first, full } = b;
  const low = (versions + 2) * first;
  return { low, high: low + Math.ceil((versions * 2) / 3 + 1) * (full - first) };
}
export const versionCount = (paths: UnitPath[]) => paths.reduce((a, p) => a + p.steps.length, 0);

/** Runs the test; `onProgress` gets battles done and the planned total (it grows when the second pass starts). */
export async function runInvest(job: InvestJob, onProgress: (done: number, total: number) => void, lane: Lane = simPool().lane("investments")): Promise<InvestResult> {
  const { mergeSummaries } = await import("../sim/simulate");
  const s = job.settings;
  const { paths, fixed, done, leftOut } = planInvest(job);
  const metric: InvestResult["metric"] = job.modeOpts.scoring ? "score" : "win";
  const flip = s.side === "def";
  const { first, full } = battlesOf(s);
  const own = s.side === "atk" ? job.atk : job.def;
  // the versions: the team as it is (0), each unit at each step of its path, and every unit at the end of its path
  const teams: TeamConfig[] = [own];
  const idx = paths.map((p) => p.steps.map((st) => teams.push(withMember(own, p.place, st.m)) - 1));
  let all: number | undefined;
  if (paths.length > 1) {
    let t = own;
    for (const p of paths) t = withMember(t, p.place, p.steps.at(-1)!.m);
    all = teams.push(t) - 1;
  }
  const K = Math.max(1, simPool().size);
  let doneB = 0, total = teams.length * first;
  onProgress(0, total);
  /** Battles from..to of one version, cut into K shares. */
  const play = async (team: TeamConfig, from: number, to: number): Promise<WinRateSummary> => {
    const atk = s.side === "atk" ? team : job.atk, def = s.side === "def" ? team : job.def;
    const parts = await Promise.all(Array.from({ length: Math.min(K, to - from) }, (_, k) => lane.run({ atk, def, battles: to, seed: job.seed, rules: job.rules, vary: "all", start: from + k, step: K, units: job.units, modeOpts: job.modeOpts })
      .then((x) => { doneB += x.battles; onProgress(doneB, total); return x; })));
    return parts.reduce((a, b) => mergeSummaries(a, b));
  };
  const sums: WinRateSummary[] = await Promise.all(teams.map((t) => play(t, 0, first)));
  const delta = (from: number, to: number): Delta => {
    const a = sums[from]!, b = sums[to]!;
    if (metric === "score") return scoreDelta(a.score ?? { n: 0, sum: 0, sumSq: 0 }, b.score ?? { n: 0, sum: 0, sumSq: 0 });
    return pairedDelta(a.seedLists, b.seedLists, job.seed, Math.min(a.battles, b.battles), flip);
  };
  // each step against the version before it; each path's total and the whole team against the team as it is
  const pairs: [number, number][] = [
    ...idx.flatMap((v) => v.map((to, k): [number, number] => [k ? v[k - 1]! : 0, to])),
    ...idx.map((v): [number, number] => [0, v.at(-1)!]),
    ...(all !== undefined ? [[0, all] as [number, number]] : []),
  ];
  // second pass: both ends of every difference that could reach the minimum
  if (full > first) {
    const more = new Set<number>();
    for (const [a, b] of pairs) if (worthMore(delta(a, b), MIN_POINTS)) { more.add(a); more.add(b); }
    if (more.size) {
      total += more.size * (full - first);
      await Promise.all([...more].map(async (i) => { sums[i] = mergeSummaries(sums[i]!, await play(teams[i]!, first, full)); }));
    }
  }
  const b = sums[0]!;
  const base = metric === "score" ? (b.score && b.score.n ? b.score.sum / b.score.n : 0) : flip ? 1 - b.winRate : b.winRate;
  return {
    metric, side: s.side, base,
    paths: paths.map((p, i) => ({ ...p, deltas: idx[i]!.map((to, k) => delta(k ? idx[i]![k - 1]! : 0, to)), total: delta(0, idx[i]!.at(-1)!) })),
    team: all !== undefined ? delta(0, all) : undefined,
    fixed, done, leftOut, battles: doneB,
  };
}

/**
 * One row of "Best next steps": a step worth at least the minimum, with the cheaper steps of its path it was measured
 * on top of; or (`combined`) a unit's whole path, when no single step of it is worth the minimum but all of them are.
 */
export interface NextStep { place: number; unitId: number; step: PathStep; delta: Delta; after: PathStep[]; combined?: boolean }
/** A step in a word or two, for a whole path in one line: "CC & skills", "gold key", "LLB 3 + key", "LLB 5". */
const shortStep = (x: PathStep) =>
  x.kind === "rest" ? "CC & skills" : x.kind === "lb" ? (x.label === "Limit Break expansion" ? "gold key" : "Limit Break")
    : x.kind === "key" ? x.label.replace(/^LLB \d+ → (\d+) \+ Rumble key$/, "LLB $1 + key").replace(/^Rumble key$/, "key") : x.label.replace(/^LLB \d+ → /, "LLB ");
const worth = (d: Delta, min: number) => d.d > 0 && matters(d, min);
/** Every path's steps worth at least `min` points (clear of luck), and whole paths only worth it together, best first. */
export function bestNextSteps(r: InvestResult, min = MIN_POINTS): NextStep[] {
  return r.paths.flatMap((p): NextStep[] => {
    const single = p.steps.map((step, k) => ({ place: p.place, unitId: p.unitId, step, delta: p.deltas[k]!, after: p.steps.slice(0, k) })).filter((x) => worth(x.delta, min));
    if (single.length || !worth(p.total, min)) return single;
    const last = p.steps.at(-1)!;
    const copies = p.steps.reduce((a, x) => a + x.copies, 0);
    const label = `All its steps (${p.steps.map(shortStep).join(" → ")})`;
    return [{ place: p.place, unitId: p.unitId, combined: true, after: [], delta: p.total, step: { ...last, label, copies, cost: copies ? `${copies} ${copies === 1 ? "copy" : "copies"} in all` : "no copies" } }];
  }).sort((a, b) => b.delta.d - a.delta.d);
}
