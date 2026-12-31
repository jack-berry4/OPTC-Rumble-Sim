/**
 * Team generator (docs/PLAN_MODES.md section 3): the best team from a pool of units against one known enemy team (or
 * boss team), within the cost and family rules. Fitness is the win rate (Assault Rumble: the average score), measured
 * by simulation; every candidate plays the same battles (seeds), so differences come from the teams, not luck.
 *
 * Search:
 * 1. Starting points: the templates (the meta run's comps, src/engine/meta.ts) and the user's saved / current teams,
 *    adapted to the pool (a missing unit is replaced by that position's sub, else one of the comp's options, else a
 *    pool unit of the same type or class), and a team around each group the pool's kits buff (src/engine/themes.ts).
 *    Each is measured on a few battles; the best few are kept.
 * 2. Climbing from each kept start: every single change (one position replaced by a shortlisted unit, or two positions
 *    swapped, bench order included), narrowed down by successive halving (all on a few battles, the better third on
 *    3x as many, ...); the winner replaces the team when it beats it on the same battles. When no single change helps,
 *    two-unit changes: pairs of the best single changes, and a promising unit together with a unit it works with (its
 *    kit targets, counts on or needs it) in one of the weakest places, for teams that need two new units at once.
 *    Bench fillers (`fillers`): a bench place whose unit rarely comes in (in the runs that count: Assault Rumble, the
 *    runs at or above the aimed score) mostly adds its stats / life score, so a unit with more HP that keeps what the
 *    place does for the team's kits (the groups they count on) is tried there too (user, 2026-11-30).
 * 3. The top teams get a final, longer measurement: the first result.
 * 4. Kicks (`kicks`, user 2026-11-25: a good team fairly quickly, then better ones the longer it runs): from the best
 *    team, bigger changes (the rest of the team rebuilt around a group most of it is in, the last round's best
 *    two-unit changes, three places rebuilt around a unit and units it works with); the best of them is climbed from
 *    even if it measures worse at first; a final check after each. The best team ever found stays on top.
 * A target (`target`) ends the search once a team reaches it on the final check's battles (user, 2026-11-30).
 * Grand Party special timing (`gpSweep`, user 2026-12-01): when your GP special goes off is one more thing the search
 * varies. Teams carry a launch time (`gpLaunch`: once full and not before T, as soon as full, or never; part of the
 * team's key). At the start of each climbing round the current team is played with every launch time at once on its
 * battles (src/sim/simulate.ts sweepBattle: battles shared up to the launch, so it costs a few times one team, not
 * one team per time); the best time replaces its own when clearly better, and every time's result is kept as that
 * team's measurement. The round's changes then use that time. The final check does the same for each finalist on
 * the final battles, so the top teams are ranked by their best launch time.
 * Resuming (`cache`, user 2026-11-30): every measurement is kept by team, and the search is deterministic given its
 * measurements, so a run handed the measurements of an earlier one replays to where that one stopped without new
 * battles, measures only what is new (changed units, builds, settings), and goes on from there. See genState.ts.
 * Max runs per battle (`maxRuns`, user 2026-12-04): no team plays one battle setup (its units and builds, the
 * opponent's, the rules and mode settings) more than this many times, whatever the seed. Measurements are shared by
 * setup (`matchups`: a store kept across levels, rounds, kicks and searches), so a setup at the cap is never played
 * again: its result is reused and the time goes to new teams. A shared measurement keeps its own seed, so going on with
 * it plays new battles, never the same ones twice.
 * Stability (`stability`, user 2026-12-04): after a final check, the top teams are played again with slightly changed
 * builds on both sides (potentials, Limit Break, special level, cotton candy: src/engine/genStable.ts); the spread of those
 * results is shown next to the team, and a team whose result falls a lot is flagged as unstable.
 * The phases the progress reports (`phase`): starts, singles, pairs, final, kicks; their user-facing names and the
 * "How does this work?" text are in src/ui/genPhases.ts.
 * The driver only asks for measurements (`evaluate`), so it runs the same with the browser's worker pool and in tests.
 */
import { resolveFillers, withFiller, withFillers } from "./fillers";
import type { UnitRecord } from "../data/schema";
import { clashReason, collapseMembers, collapseTeam, teamCost, TEAM_COST_LIMIT, validateTeam } from "./team";
import { rumbleStats } from "./stats";
import { links, themeGroups, themeTeam } from "./themes";
import { groupTeams, keepForTypes, sameType } from "./genGroups";
import type { GpAt, MemberConfig, TeamConfig } from "./types";
import type { GpSweepStats } from "./gpSweep";

type Db = { byId: Map<number, UnitRecord> };

export interface Template {
  title: string;
  units: (number | null)[];
  /** Units that can stand in for any of its units (Nydato's "options and replacements"). */
  options?: number[];
  /** Per position, the units that can stand in for that one, best first (the meta run's subs: src/engine/meta.ts). */
  subs?: (number[] | null | undefined)[];
}

/** A unit put in a place. */
export interface Move { pos: number; m: MemberConfig }

export interface Candidate {
  team: TeamConfig;
  /** Where it came from ("meta: QCK ...", "your team", "swap A3 / A7" ...). */
  origin: string;
  key: string;
  /** The units put in (single and two-unit changes), for building two-unit changes from single ones. */
  moves?: Move[];
}

export interface Measured extends Candidate {
  /** Fitness (win rate 0-1, or average score). */
  fit: number;
  /** Battles measured (seeds 0..n-1 of the run). */
  n: number;
  /** Standard error of the fitness. */
  se: number;
  /** The second measure's sum (win rate: the battles won). */
  sq?: number;
  /** The plain average (Assault: the mean score), whatever `fit` ranks by. */
  mean?: number;
  /** Per-battle scores (Assault Rumble with an aim set): for showing the other aims of the same team. */
  samples?: number[];
  /** How often each bench place (1st, 2nd, 3rd sub) came in, 0-1, over all its battles. */
  benchIn?: number[];
  /** The same in the runs that count (Assault Rumble: at or above the aimed score; set on the reported top teams). */
  benchTop?: number[];
  /** Grand Party: this team (any launch time) played with every launch time of your GP special (`gpSweep`). */
  timing?: GpSweepStats;
  /** The stability check's result (see the module docs). */
  stability?: Stability;
}

// the stability check's numbers (their own small module: the Battle tab uses them without loading the generator)
export { stabilityOf, UNSTABLE_DROP, type Stability } from "./stability";
import type { Stability } from "./stability";
import { stabilityOf } from "./stability";

/**
 * A measurement of teams on battles [from, from + n) of the run (same seeds for all; `seed`: the base seed to use
 * instead of the run's, for a measurement shared from another search). Returns fitness sums; optionally
 * the per-battle scores (`samples`), which bench places came in per sampled battle (`bench`, bits 0-2, same order) and
 * in how many battles each did (`benchIn`).
 */
export type Evaluate = (teams: TeamConfig[], from: number, n: number, seed?: number) => Promise<EvalResult[]>;
export interface EvalResult { fit: number; sq: number; samples?: number[]; bench?: number[]; benchIn?: number[] }

/** What is kept per measured team (the resume cache: src/engine/genState.ts). */
export interface BenchEntry {
  sum: number; sq: number; n: number; samples?: number[]; masks?: number[]; benchIn?: number[];
  /** The base seed its battles were played from (unset: the run's). */
  seed?: number;
}

/** Measurements shared by battle setup (see the module docs: max runs per battle). */
export interface MatchupStore {
  get(key: string): BenchEntry | undefined;
  /** Keeps the entry (as the same object: later battles added to it count too). */
  put(key: string, e: BenchEntry): void;
}

/** Max runs per battle by default (user 2026-12-04). */
export const MAX_RUNS = 5000;

export interface GenOptions {
  db: Db;
  /** Units the generator may use, with their builds (one per unit id). */
  pool: MemberConfig[];
  /**
   * Other builds of pool units to try too (e.g. a death-special unit at level 1 with its Rumble special / ability
   * maxed, so it goes down early and sets its special off): tried in the improvement rounds, in place of the unit or
   * of another.
   */
  variants?: MemberConfig[];
  /**
   * More builds of pool units (user 2026-12-12: e.g. every unit at Lv 99 and at Lv 120 in one search): tried like
   * `variants`, but only for the units in the shortlist and on the team being improved (every unit's every build would
   * make a round many times longer).
   */
  builds?: MemberConfig[];
  templates: Template[];
  /** Where the templates come from, for the teams' origin labels (default "Nydato"). */
  templateSource?: string;
  /**
   * Teams to start from as they are (current team, saved teams), when their units are in the pool. `kind`: how the
   * progress counts it (default: by title, EARLIER, else yours).
   */
  teams: { title: string; team: TeamConfig; kind?: "yours" | "earlier" | "generated" }[];
  maxCc?: TeamConfig["maxCc"];
  /** Battles per measurement step (default 24). */
  step?: number;
  /** Battles of the final measurement (default 400). */
  final?: number;
  /** A round's battles per team are multiplied by this each step (default 3; see `race`). */
  grow?: number;
  /** At most this share of a round's teams goes on after each step (default 1/3; see `race`). */
  keepShare?: number;
  /** The most battles per team in a round (default: the final check's). */
  roundMax?: number;
  /** Kicks in a row without a better team before the search ends (default: no limit, only `kicks`). */
  patience?: number;
  /** Starting points kept after the first measurement (default 4). */
  beam?: number;
  /** Units per position tried in an improvement round (the shortlist, default 30). */
  shortlist?: number;
  /**
   * How the shortlist is chosen: the pool's units with the highest rank (the meta run: its unit scores, docs/
   * META_PLAN.md). Unset: units in the starting teams / templates first, then the newest.
   */
  rank?: (m: MemberConfig) => number;
  evaluate: Evaluate;
  /**
   * Assault Rumble: rank teams by the score the player reaches at least once in `tries` tries with chance `sure`
   * (user, 2026-11-24: tries cost in-game resources; some want a steady team, some a high ceiling). Unset: the
   * average. See `aimQuantile`.
   */
  aim?: Aim;
  /**
   * Win rate (not a score): a team that wins every battle can't get better, so once the best team has won all of them
   * for two rounds in a row (on at least 3 measuring steps), the search stops (user, 2026-11-24).
   */
  winRate?: boolean;
  /** Two-unit changes in every climbing round (default on). */
  compounds?: boolean;
  /** A starting team around each group the pool's kits buff (default on), from groups of at least `themeMinUnits` (4). */
  themes?: boolean;
  themeMinUnits?: number;
  /** Kicks after the first result (default 0; Infinity: until stopped). See the module docs. */
  kicks?: number;
  /**
   * Units tried only on the bench, as fillers for a place whose unit rarely comes in (support recruits, the pool's
   * highest-HP units). See the module docs.
   */
  fillers?: MemberConfig[];
  /**
   * A bench place takes fillers only when its unit came in at most this share of the counted runs (user 2026-12-01:
   * a setting, 15% by default, Assault Rumble only; elsewhere Infinity: every bench place).
   */
  fillerMaxRate?: number;
  /** Stop once a team reaches this fitness (win rate 0-1, or score) on the final check's battles. */
  target?: number;
  /** Measurements from an earlier run (team key -> sums): reused, and added to (see the module docs). */
  cache?: Map<string, BenchEntry>;
  /** The most battles any team plays against this setup (default MAX_RUNS); see the module docs. */
  maxRuns?: number;
  /** Measurements shared by battle setup (`keyOf`: a team's setup key), across levels, rounds and searches. */
  matchups?: { store: MatchupStore; keyOf: (t: TeamConfig) => string };
  /** The run's base seed (stamped on new measurements, so shared ones can go on with their own). */
  seed?: number;
  /**
   * The stability check (see the module docs): `run` plays a team with changed builds number `variant` (both sides) on
   * battles 0..n-1 and returns its fitness sum (win rate: wins; Assault: the score sum). `top`: teams checked after
   * each final check (default 3); `variants` (default 6), `n` battles each (default 200).
   */
  stability?: {
    run: (team: TeamConfig, variant: number, n: number) => Promise<number>; variants?: number; n?: number; top?: number;
    /** Already played (a result kept from before): not counted as new battles. */
    known?: (team: TeamConfig, variant: number, n: number) => boolean;
  };
  /**
   * Grand Party: vary when your GP special goes off (see the module docs). `at`: the launch times tried; `run` plays a
   * team on battles 0..n-1 with each of them.
   */
  gpSweep?: { at: GpAt[]; run: (team: TeamConfig, n: number) => Promise<GpSweepStats> };
  /**
   * Units every team must have (the full Grand Party: your GP leader when it's on this team, user 2026-12-01): a team
   * without one gets it, in place of a unit it clashes with, else an empty place, else the last bench place.
   */
  must?: MemberConfig[];
  onProgress?: (p: GenProgress) => void;
  signal?: { stopped: boolean };
}

/** The search's phases, in order (names for users: src/ui/genPhases.ts). */
export type PhaseId = "starts" | "singles" | "pairs" | "final" | "kicks" | "done";
/** Why a search ended. */
export type StopReason = "done" | "target" | "perfect" | "stopped";

export interface GenProgress {
  /** The phase (see PhaseId); `stage` is the older, coarser name (kept for the meta scripts). */
  phase: PhaseId;
  stage: "start" | "improve" | "final" | "done";
  /**
   * The phase's candidates narrowed down: `total` measured on `steps[0].n` battles each, the best `steps[1].left` on
   * `steps[1].n`, ... (successive halving).
   */
  funnel?: Funnel;
  /** In "singles": the kinds of change tried (unit swapped in, two places swapped, bench filler). */
  counts?: { units: number; swaps: number; fillers: number };
  /** In "starts": where the starting teams come from. */
  starts?: { base: number; yours: number; themes: number; earlier: number; generated?: number };
  /** Teams whose setup was already measured by an earlier search (or level / round), reused instead of played. */
  reused?: number;
  /** Teams at the max runs per battle (not played any more). */
  capped?: number;
  /** In "kicks" (and the rounds after one): which kick, of how many (Infinity: until stopped); with a patience, how
   *  many kicks in a row found nothing better so far. */
  kick?: { k: number; of: number; patience?: number; fruitless?: number };
  /** Distinct teams measured so far, earlier runs' included. */
  tested: number;
  /**
   * How much of the area around the best team is covered: of its single changes (a unit swapped in, two places
   * swapped), how many have been measured. The whole space of teams is far too big to show as a share.
   */
  cover?: { tested: number; of: number };
  /** Set on the last report. */
  stopReason?: StopReason;
  /** Stopped (paused): the phase it was in. */
  pausedIn?: PhaseId;
  round: number;
  /** Battles simulated so far. */
  battles: number;
  /** Best teams so far, best first. */
  best: Measured[];
  note: string;
  /** Teams measured so far (starting teams and every change tried). */
  tried: number;
  /** A better team was just found (an improvement round's winner). */
  better?: boolean;
  /** In an improvement round: the best change measured so far, and the team it would replace. */
  challenger?: { fit: number; se: number; n: number };
  current?: { fit: number; se: number };
}

/**
 * A member's identity in the search: the unit and, for another build of it, that build's level (and key / cotton
 * candy / expanded Limit Break, which tell apart builds at the same level, e.g. Lv 99 and Lv 120 of a unit that stops
 * at 99: the meta run tries both).
 */
export const memberKey = (m: MemberConfig) => m.filler ? "F" : `${m.unitId}${m.level !== undefined ? `@${m.level}` : ""}${m.rumbleKey ? "k" : ""}${m.ccMode === "max" ? "c" : ""}${m.lbKey ? "x" : ""}`;
/** A team's members (any GP launch time). */
export const baseKeyOf = (t: TeamConfig) => collapseMembers(t.members).map((m) => (m ? memberKey(m) : "-")).join(",");
/** A team in the search: its members and, in the special timing search, its GP launch time. */
export const keyOf = (t: TeamConfig) => baseKeyOf(t) + (t.gpLaunch !== undefined ? `|L${t.gpLaunch}` : "");
const memberOf = (pool: Map<number, MemberConfig>, id: number) => pool.get(id);

/**
 * A team with unit `m` on it (GenOptions.must): as it is if it has it; else in place of a unit it clashes with, an
 * empty place (bench first), or the last place it fits the cost limit in. Units in `keep` (the other ones every team
 * must have) are never replaced. Still over the limit: the last units that may go are left out until it fits.
 */
export function withMust(db: Db, t: TeamConfig, m: MemberConfig, keep?: ReadonlySet<number>, maxCc: TeamConfig["maxCc"] = t.maxCc): TeamConfig {
  if (t.members.some((x) => x && !x.filler && x.unitId === m.unitId)) return t;
  const ms = Array.from({ length: 8 }, (_, i) => t.members[i] ?? null);
  const kept = (x: MemberConfig | null | undefined) => !!x && !x.filler && !!keep?.has(x.unitId);
  // fillers count as free: they're picked again for the cost that's left (as in `fits`)
  const cost = (list: (MemberConfig | null)[]) => teamCost(db, { members: list.map((x) => (x?.filler ? null : x)), maxCc });
  const put = (i: number) => ms.map((x, j) => (j === i ? { ...m } : x));
  let at = ms.findIndex((x) => !!x && !x.filler && !kept(x) && !!clashReason(db, m, x));
  if (at < 0) at = [5, 6, 7, 0, 1, 2, 3, 4].find((i) => (!ms[i] || ms[i]!.filler) && cost(put(i)) <= TEAM_COST_LIMIT) ?? -1;
  const free = [7, 6, 5, 4, 3, 2, 1, 0].filter((i) => !kept(ms[i]));
  if (at < 0) at = free.find((i) => cost(put(i)) <= TEAM_COST_LIMIT) ?? free[0] ?? 7;
  const out = put(at);
  for (const i of free) if (i !== at && cost(out) > TEAM_COST_LIMIT) out[i] = null;
  return { ...t, members: out };
}

/** Whether a team keeps the rules (cost, duplicates / families, at least one unit on the field). */
export function legalTeam(db: Db, t: TeamConfig): boolean {
  return validateTeam(db, t).length === 0;
}

/** Can `m` go in position i of `members` (family / duplicate / cost)? */
function fits(db: Db, members: (MemberConfig | null)[], i: number, m: MemberConfig, maxCc?: TeamConfig["maxCc"]): boolean {
  for (let j = 0; j < members.length; j++) {
    const o = members[j];
    if (o && !o.filler && j !== i && clashReason(db, m, o)) return false;
  }
  // fillers count as free here: they're picked again for whatever cost the rest of the team leaves (fillers.ts)
  const next = members.map((x, j) => (j === i ? m : x?.filler ? null : x));
  return teamCost(db, { members: next, maxCc }) <= TEAM_COST_LIMIT;
}

/**
 * A template made from the pool's units: units the pool has keep their place; a missing one is replaced by one of the
 * position's subs, else one of the template's options, else by a pool unit sharing its type and a class (the first that
 * keeps the rules). Positions
 * that can't be filled stay empty.
 */
export function adaptTemplate(db: Db, pool: Map<number, MemberConfig>, tpl: Template, maxCc?: TeamConfig["maxCc"]): { team: TeamConfig; missing: number } {
  const members: (MemberConfig | null)[] = Array.from({ length: 8 }, () => null);
  let missing = 0;
  const wanted = tpl.units.slice(0, 8);
  // first the units the pool has
  wanted.forEach((id, i) => {
    const m = id != null ? memberOf(pool, id) : undefined;
    if (m && fits(db, members, i, m, maxCc)) members[i] = m;
  });
  // then replacements
  wanted.forEach((id, i) => {
    if (members[i] || id == null) return;
    missing++;
    const orig = db.byId.get(id);
    const opts = [...(tpl.subs?.[i] ?? []), ...(tpl.options ?? [])].map((o) => memberOf(pool, o)).filter((m): m is MemberConfig => !!m);
    const similar = orig ? [...pool.values()].filter((m) => {
      const r = db.byId.get(m.unitId);
      return r && r.color === orig.color && r.classes.some((c) => orig.classes.includes(c));
    }).sort((a, b) => b.unitId - a.unitId) : [];
    for (const m of [...opts, ...similar]) {
      if (members.some((x) => x?.unitId === m.unitId)) continue;
      if (fits(db, members, i, m, maxCc)) { members[i] = m; break; }
    }
  });
  return { team: { members, ...(maxCc ? { maxCc } : {}) }, missing };
}

/**
 * Every single change of a team: a position replaced by a shortlisted unit, or two positions swapped. Bench fillers
 * aren't changed or swapped (fillers.ts); `prep` picks them again for each changed team (and drops a team it can't).
 */
export function neighbours(db: Db, t: TeamConfig, shortlist: MemberConfig[], maxCc?: TeamConfig["maxCc"], prep: Prep = (x) => x): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<string>([keyOf(t)]);
  const add = (members: (MemberConfig | null)[], origin: string, moves?: Move[]) => {
    const k = keyOf({ ...t, members });
    if (seen.has(k)) return;
    seen.add(k);
    const team = prep({ ...t, members });
    if (!team || !legalTeam(db, team)) return;
    out.push({ team, origin, key: k, ...(moves ? { moves } : {}) });
  };
  for (let i = 0; i < 8; i++) {
    if (t.members[i]?.filler) continue;
    for (const m of shortlist) {
      // the unit elsewhere on the team: no (two copies); here, only as another build of it
      if (t.members.some((x, j) => j !== i && !x?.filler && x?.unitId === m.unitId)) continue;
      if (t.members[i] && memberKey(t.members[i]!) === memberKey(m)) continue;
      if (!fits(db, t.members, i, m, maxCc)) continue;
      add(t.members.map((x, j) => (j === i ? m : x)), `${unitName(db, t.members[i])} → ${unitName(db, m)} (place ${i + 1})`, [{ pos: i, m }]);
    }
  }
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
    if (!t.members[i] && !t.members[j]) continue;
    if (t.members[i]?.filler || t.members[j]?.filler) continue;
    const members = [...t.members];
    [members[i], members[j]] = [members[j]!, members[i]!];
    add(members, `swap places ${i + 1} and ${j + 1}`);
  }
  return out;
}

const unitName = (db: Db, m: MemberConfig | null | undefined) => {
  if (!m) return "empty";
  const r = db.byId.get(m.unitId);
  const low = m.level != null && (m.level === 1 || (r != null && m.level < r.maxLevel));
  return `${r?.name.split(" - ")[0] ?? `#${m.unitId}`}${low ? ` (Lv ${m.level})` : ""}`;
};

/** A team with these moves made (undefined if it breaks the rules or puts a unit twice). */
function withMoves(db: Db, t: TeamConfig, moves: Move[], prep: Prep = (x) => x): TeamConfig | undefined {
  if (moves.some((mv) => t.members[mv.pos]?.filler)) return undefined;
  const members = [...t.members];
  for (const mv of moves) members[mv.pos] = mv.m;
  const ids = members.filter((m): m is MemberConfig => !!m && !m.filler).map((m) => m.unitId);
  if (new Set(ids).size !== ids.length) return undefined;
  const team = prep({ ...t, members });
  return team && legalTeam(db, team) ? team : undefined;
}

/** Picks a team's bench fillers again for the rest of it (fillers.ts resolveFillers); undefined if it can't. */
export type Prep = (t: TeamConfig) => TeamConfig | undefined;

/**
 * Two-unit changes, from a round's measured single changes (the generator can't reach a team that needs two new units
 * at once one unit at a time, when each alone makes the team worse):
 * - pairs of the `top` (8) best single changes (two places, two different units);
 * - synergy pairs: each of those units, and each of the `extraSeeds` highest shortlisted units not on the team (in
 *   its best place, even when that single change measured worse: a unit that only works with a partner does), together
 *   with up to `partners` (3) shortlisted units its kit targets, counts on or needs, or whose kit does that for it
 *   (src/engine/themes.ts), in one of the `weakPlaces` (2) places where a change helped most (the weakest).
 */
export function compoundMoves(db: Db, t: TeamConfig, singles: Measured[], shortlist: MemberConfig[], top = 8, partners = 3, extraSeeds = 6, weakPlaces = 2, prep: Prep = (x) => x): Candidate[] {
  const ranked = singles.filter((s) => s.moves?.length === 1).sort((a, b) => b.fit - a.fit);
  const best = ranked.slice(0, top);
  const seedUnits = shortlist.filter((m) => !t.members.some((x) => x?.unitId === m.unitId)).slice(0, extraSeeds);
  const seeds = [...best];
  for (const m of seedUnits) {
    const s = ranked.find((x) => x.moves![0]!.m === m);
    if (s && !seeds.includes(s)) seeds.push(s);
  }
  const out: Candidate[] = [];
  const seen = new Set<string>([keyOf(t)]);
  const add = (moves: Move[], origin: string) => {
    const team = withMoves(db, t, moves, prep);
    if (!team) return;
    const k = keyOf(team);
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ team, origin, key: k, moves });
  };
  const label = (mv: Move) => `${unitName(db, t.members[mv.pos])} → ${unitName(db, mv.m)} (place ${mv.pos + 1})`;
  for (let a = 0; a < best.length; a++) for (let b = a + 1; b < best.length; b++) {
    const [x, y] = [best[a]!.moves![0]!, best[b]!.moves![0]!];
    if (x.pos === y.pos || x.m.unitId === y.m.unitId) continue;
    add([x, y], `${label(x)} + ${label(y)}`);
  }
  // the weakest places: where the best single change scored highest
  const atPos = new Map<number, number>();
  for (const s of ranked) { const p = s.moves![0]!.pos; atPos.set(p, Math.max(atPos.get(p) ?? -Infinity, s.fit)); }
  const weak = [...atPos.entries()].filter(([p]) => !t.members[p]?.filler).sort((a, b) => b[1] - a[1]).slice(0, weakPlaces).map(([p]) => p);
  for (const s of seeds) {
    const mv = s.moves![0]!;
    const ra = db.byId.get(mv.m.unitId);
    if (!ra) continue;
    const mates = shortlist.filter((m) => {
      if (m.unitId === mv.m.unitId || t.members.some((x) => x?.unitId === m.unitId)) return false;
      const rb = db.byId.get(m.unitId);
      return !!rb && (links(ra, rb) || links(rb, ra));
    }).slice(0, partners);
    for (const m of mates) for (const p of weak) if (p !== mv.pos) add([mv, { pos: p, m }], `${label(mv)} + ${label({ pos: p, m })} (they work together)`);
  }
  return out;
}

/** Fitness sums -> mean and standard error. */
function stats(sum: number, sq: number, n: number) {
  const fit = n ? sum / n : 0;
  const v = n > 1 ? Math.max(0, sq / n - fit * fit) : 0;
  return { fit, se: n ? Math.sqrt(v / n) : 0 };
}

/** How many tries the player has (keeping the best score) and how sure they want to be of reaching the score. */
export interface Aim { tries: number; sure: number }

/**
 * The per-battle score quantile an aim ranks by: the score x with P(best of N tries >= x) = sure, i.e.
 * 1 - F(x)^N = sure, so x is the (1 - sure)^(1/N) quantile. One try, 50% sure: the median; 90% sure: the score 9 runs
 * in 10 reach (steady); 20% sure over 10 tries: the 0.85 quantile (a high ceiling).
 */
export const aimQuantile = (a: Aim) => Math.pow(1 - Math.min(0.99, Math.max(0.01, a.sure)), 1 / Math.max(1, Math.round(a.tries)));

/** The q quantile of the samples, and its standard error (the order-statistic estimate from the nearby spread). */
export function quantileStats(xs: number[], q: number): { fit: number; se: number } {
  if (!xs.length) return { fit: 0, se: 0 };
  const s = [...xs].sort((a, b) => a - b);
  const at = (p: number) => { const i = Math.min(s.length - 1, Math.max(0, p * (s.length - 1))); const lo = Math.floor(i); return s[lo]! + (s[Math.min(s.length - 1, lo + 1)]! - s[lo]!) * (i - lo); };
  const fit = at(q);
  const d = Math.min(0.05, q / 2, (1 - q) / 2) || 0.01;
  const density = (at(q + d) - at(q - d)) / (2 * d);
  return { fit, se: density * Math.sqrt((q * (1 - q)) / s.length) };
}

/**
 * Measures candidates step by step, keeping their sums (so more battles add to what was measured), never past `cap`
 * battles per team; measurements of the same setup from the shared store are taken over (see the module docs).
 */
class Bench {
  readonly sums: Map<string, BenchEntry>;
  battles = 0;
  /** Teams taken over from the shared store, and teams a measurement stopped at the cap. */
  reused = 0;
  readonly cappedKeys = new Set<string>();
  readonly cap: number;
  private readonly evaluate: Evaluate;
  private readonly q?: number;
  private readonly shared?: GenOptions["matchups"];
  private readonly seed?: number;
  /** `q`: rank by this quantile of the per-battle samples instead of the average. */
  constructor(
    evaluate: Evaluate, q?: number, cache?: Map<string, BenchEntry>,
    cap = MAX_RUNS, shared?: GenOptions["matchups"], seed?: number,
  ) {
    this.evaluate = evaluate;
    this.q = q;
    this.cap = cap;
    this.shared = shared;
    this.seed = seed;
    this.sums = cache ?? new Map();
  }
  /** A usable entry for a quantile search: its per-battle samples all there. */
  private whole(e: BenchEntry) { return this.q == null || (e.samples?.length ?? 0) >= e.n; }
  /** The candidate's entry, taking over the shared store's when that one has more battles. */
  private entry(c: Candidate): BenchEntry | undefined {
    const s = this.sums.get(c.key);
    if (!this.shared) return s;
    const g = this.shared.store.get(this.shared.keyOf(c.team));
    if (g && g !== s && g.n > (s?.n ?? 0) && this.whole(g)) {
      this.sums.set(c.key, g);
      this.reused++;
      return g;
    }
    return s;
  }
  /** Keeps an entry as the team's, and in the shared store. */
  record(c: Candidate, e: BenchEntry) {
    this.sums.set(c.key, e);
    if (!this.shared) return;
    const k = this.shared.keyOf(c.team);
    const had = this.shared.store.get(k);
    if (!had || had === e || e.n >= had.n) this.shared.store.put(k, e);
  }
  async to(cands: Candidate[], n: number): Promise<Measured[]> {
    const want = Math.min(n, this.cap);
    // group by how far each already is (and the seed it goes on with), so a call measures the same battles for
    // everyone in it
    const groups = new Map<string, { from: number; seed?: number; list: Candidate[] }>();
    const seen = new Set<string>();
    for (const c of cands) {
      if (seen.has(c.key)) continue;
      seen.add(c.key);
      let s = this.entry(c);
      const from = s?.n ?? 0;
      if (from >= want) { if (n > want && from >= this.cap) this.cappedKeys.add(c.key); continue; }
      // an entry cut short (its samples dropped to save space) is measured again from the start
      const restart = !!s && !this.whole(s);
      if (restart) { this.sums.delete(c.key); s = undefined; }
      const f = s ? from : 0;
      const seed = s?.seed ?? this.seed;
      const g = `${f}|${seed ?? ""}`;
      (groups.get(g) ?? groups.set(g, { from: f, ...(seed != null ? { seed } : {}), list: [] }).get(g)!).list.push(c);
    }
    for (const { from, seed, list } of groups.values()) {
      const teams = list.map((c) => c.team);
      const res = await (seed != null && seed !== this.seed ? this.evaluate(teams, from, want - from, seed) : this.evaluate(teams, from, want - from));
      this.battles += (want - from) * list.length;
      list.forEach((c, i) => {
        const r = res[i]!;
        const s = this.sums.get(c.key) ?? { sum: 0, sq: 0, n: 0, ...(seed != null ? { seed } : {}) };
        s.sum += r.fit; s.sq += r.sq; s.n = want;
        if (this.q != null) s.samples = [...(s.samples ?? []), ...(r.samples ?? [])];
        if (r.bench && (this.q != null)) s.masks = [...(s.masks ?? []), ...r.bench];
        if (r.benchIn) s.benchIn = r.benchIn.map((x, j) => x + (s.benchIn?.[j] ?? 0));
        this.record(c, s);
        if (want >= this.cap && n > want) this.cappedKeys.add(c.key);
      });
    }
    return cands.map((c) => this.get(c));
  }
  get(c: Candidate): Measured {
    const s = this.sums.get(c.key) ?? { sum: 0, sq: 0, n: 0 };
    const st = this.q != null && s.samples?.length ? quantileStats(s.samples, this.q) : stats(s.sum, s.sq, s.n);
    return {
      ...c, ...st, n: s.n, sq: s.sq, mean: s.n ? s.sum / s.n : 0, ...(s.samples ? { samples: s.samples } : {}),
      ...(s.benchIn && s.n ? { benchIn: s.benchIn.map((x) => x / s.n) } : {}),
    };
  }
  /**
   * How often each bench place came in during the runs that count: with per-battle scores, the runs at or above the
   * ranked quantile (the median without an aim); otherwise all runs. Undefined: not measured.
   */
  topRates(key: string): number[] | undefined {
    const s = this.sums.get(key);
    if (!s?.n) return undefined;
    if (s.samples?.length && s.masks?.length === s.samples.length) {
      const cut = quantileStats(s.samples, this.q ?? 0.5).fit;
      const top = s.masks.filter((_, i) => s.samples![i]! >= cut);
      if (top.length) return [0, 1, 2].map((p) => top.filter((m) => m & (1 << p)).length / top.length);
    }
    return s.benchIn ? s.benchIn.map((x) => x / s.n) : undefined;
  }
}

/**
 * Bench fillers (src/engine/fillers.ts): each bench place (6-8) whose unit rarely comes in (`rates`: at most `maxRate`
 * of the runs that count; unknown rates: every place), or that is empty, made a filler; `prep` picks the fillers.
 */
export function fillerMoves(db: Db, t: TeamConfig, rates: number[] | undefined, maxRate: number, prep: Prep): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<string>([keyOf(t)]);
  for (let i = 5; i < 8; i++) {
    const cur = t.members[i];
    if (cur?.filler) continue;
    const rate = rates?.[i - 5];
    if (cur && rate != null && rate > maxRate) continue;
    const made = withFiller(t, i);
    const team = made && prep(made);
    if (!team || !legalTeam(db, team)) continue;
    const key = keyOf(team);
    if (seen.has(key)) continue;
    seen.add(key);
    const why = !cur ? "an empty place" : rate != null ? `${unitName(db, cur)} came in ${Math.round(rate * 100)}% of the time` : unitName(db, cur);
    out.push({ team, key, origin: `bench place ${i + 1} becomes a filler (${why})` });
  }
  return out;
}

export { fillerHp } from "./fillers";

/** How a round narrows its teams down (see `race`). */
export interface RaceSettings {
  /** Battles per team in the first step. */
  start: number;
  /** Battles per team are multiplied by this each step (at least 1.5). */
  grow: number;
  /** At most this share of the teams goes on after each step (teams clearly worse than the leader go anyway). */
  keepShare: number;
  /** The most battles per team in a round. */
  max: number;
}
export const RACE_DEFAULTS: RaceSettings = { start: 24, grow: 3, keepShare: 1 / 3, max: 500 };

/** z for the 95% ranges. */
const Z = 1.96;

/**
 * A team's 95% range: for a win rate the Wilson interval of its wins (never 0 wide: at 0% or 100% the battles still
 * leave ~1/n of doubt), for a score its mean (or aimed quantile) ± 1.96 standard errors.
 */
export function rangeOf(m: { fit: number; se: number; n: number }, winRate: boolean): { lo: number; hi: number } {
  if (!winRate) return { lo: m.fit - Z * m.se, hi: m.fit + Z * m.se };
  const n = Math.max(1, m.n), p = Math.min(1, Math.max(0, m.fit));
  const z2 = Z * Z, d = 1 + z2 / n;
  const c = (p + z2 / (2 * n)) / d;
  const h = (Z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / d;
  return { lo: Math.max(0, c - h), hi: Math.min(1, c + h) };
}

/**
 * A round's teams narrowed down (user 2026-12-12, replacing plain successive halving: a few battles are too few to
 * rank 250 teams by, so luck promoted some teams and dropped others): every team plays `start` battles; then teams
 * whose whole range is below the leader's range (the leader: the best low end) go, and of the rest at most
 * `keepShare` go on, the highest top ends first (so a team that may still prove itself keeps its chance), plus every
 * team at or above the `target`, whatever its place; those play `grow` times as many battles, never more than `max`.
 * It ends when `keep` or fewer are left, the battles reach `max`, or one team's range is above every other's (a clear
 * winner). `early`: after each step, ends the round when it says so (a team reached the target); `ended` hears each
 * step's battles per team (the last one: where it ended); `seen` each step's teams. Returns everyone measured in the
 * last step, best first.
 */
export async function race(
  bench: { to: (c: Candidate[], n: number) => Promise<Measured[]> }, cands: Candidate[], set: RaceSettings, keep: number, winRate: boolean,
  o: { target?: number; signal?: { stopped: boolean }; onStep?: (funnel: Funnel, lead: Measured) => void; early?: (ms: Measured[]) => Promise<boolean>; ended?: (n: number) => void; seen?: (ms: Measured[]) => void } = {},
): Promise<Measured[]> {
  const grow = Math.max(1.5, set.grow), max = Math.max(1, Math.round(set.max));
  let alive = cands;
  let n = Math.min(max, Math.max(1, Math.round(set.start)));
  const funnel: Funnel = { total: cands.length, steps: [], max };
  for (;;) {
    const measured = (await bench.to(alive, n)).sort((a, b) => b.fit - a.fit);
    const r = new Map(measured.map((m) => [m.key, rangeOf(m, winRate)]));
    const leader = measured.reduce((b, m) => (r.get(m.key)!.lo > r.get(b.key)!.lo ? m : b), measured[0]!);
    const bar = r.get(leader.key)!.lo;
    const clear = measured.every((m) => m === leader || r.get(m.key)!.hi < bar);
    funnel.steps.push({ left: measured.length, n });
    o.seen?.(measured);
    o.onStep?.({ ...funnel, steps: [...funnel.steps] }, measured[0]!);
    o.ended?.(n);
    if (measured.length <= keep || o.signal?.stopped || n >= max || clear) return measured;
    if (o.early && await o.early(measured)) return measured;
    const cap = Math.max(keep, Math.ceil(measured.length * Math.min(1, Math.max(0.01, set.keepShare))));
    const next = measured.filter((m) => r.get(m.key)!.hi >= bar).sort((a, b) => r.get(b.key)!.hi - r.get(a.key)!.hi || b.fit - a.fit).slice(0, cap);
    if (o.target != null) for (const m of measured) if (m.fit >= o.target && !next.includes(m)) next.push(m);
    alive = next;
    n = Math.min(max, Math.ceil(n * grow));
  }
}

/** A round's teams narrowing down: `total` teams, then after each step the teams left and their battles each. */
export interface Funnel { total: number; steps: { left: number; n: number }[]; max?: number }

/** A small seeded random generator (kicks: the same run makes the same choices). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STAGE: Record<PhaseId, GenProgress["stage"]> = { starts: "start", singles: "improve", pairs: "improve", kicks: "improve", final: "final", done: "done" };

/** The generator (see the module docs). Resolves with the best teams, best first. */
export async function generate(o: GenOptions): Promise<Measured[]> {
  const { db } = o;
  const step = o.step ?? 24;
  const cap = Math.max(1, Math.round(o.maxRuns ?? MAX_RUNS));
  // the final check never asks for more than the max runs per battle
  const finalN = Math.min(o.final ?? 400, cap);
  const winR = !!o.winRate;
  // a round's teams play up to the final check's battles at most (user 2026-12-12: more than ~500 hardly changes a
  // win rate, ±2.2 points at 500 battles against ±1.6 at 1,000)
  const raceSet: RaceSettings = { start: step, grow: o.grow ?? RACE_DEFAULTS.grow, keepShare: o.keepShare ?? RACE_DEFAULTS.keepShare, max: Math.min(cap, o.roundMax ?? finalN) };
  const pool = new Map(o.pool.map((m) => [m.unitId, m]));
  const bench = new Bench(o.evaluate, o.aim ? aimQuantile(o.aim) : undefined, o.cache, cap, o.matchups, o.seed);
  const best = new Map<string, Measured>();
  const stopped = () => !!o.signal?.stopped;
  const fillers = o.fillers ?? [];
  /** A changed team's bench fillers picked again for the rest of it (fillers.ts); a team without fillers as it is. */
  const must = o.must ?? [];
  const mustIds = new Set(must.map((m) => m.unitId));
  const prep: Prep = (t) => {
    let x: TeamConfig = t;
    for (const m of must) x = withMust(db, x, m, mustIds, o.maxCc ?? t.maxCc);
    // the team as it plays: teams that only differ in where their empty places are are one team (collapseTeam)
    const r = resolveFillers(db, x, fillers, o.maxCc ?? t.maxCc);
    return r && collapseTeam(r);
  };
  let tried = 0;
  let kickInfo: GenProgress["kick"];
  let stopReason: StopReason | undefined;
  /** Grand Party special timing: each team's (members') latest sweep. */
  const timings = new Map<string, GpSweepStats>();
  /** One entry per team in a list (its best launch time, the first in the list's order), with its timing sweep. */
  /** Stability checks done (team key -> result). */
  const stab = new Map<string, Stability>();
  const withStab = (m: Measured): Measured => { const x = stab.get(m.key); return x ? { ...m, stability: x } : m; };
  const oneEach = (ms: Measured[]) => {
    if (!o.gpSweep) return ms.map(withStab);
    const had = new Set<string>();
    return ms.filter((m) => { const k = baseKeyOf(m.team); if (had.has(k)) return false; had.add(k); return true; })
      .map((m) => { const t = timings.get(baseKeyOf(m.team)); return withStab(t ? { ...m, timing: t } : m); });
  };
  const ranked = () => [...best.values()].map((m) => bench.get(m)).sort((a, b) => b.fit - a.fit);
  // shown while it runs (best so far, the chart): ranked by the low end of the 95% range, so a team that won its
  // few battles by luck doesn't top the list (a win rate's range never shows as 0: at least ~1/n)
  const low = (m: Measured) => rangeOf(m, winR).lo;
  // the 10 best, and the best 2 of each of the 6 best kinds of team at every grouping (genGroups.ts), so the list shows
  // the kinds of team that do well while it runs
  const top10 = () => {
    const order = oneEach(ranked().sort((a, b) => low(b) - low(a)));
    return keepForTypes(order.slice(0, 200), 10, 6, 2).map((m) => { const r = bench.topRates(m.key); return r ? { ...m, benchTop: r } : m; });
  };
  let lastPhase: PhaseId = "starts";
  // the best team's single changes (worked out again only when the best team changes), for `cover`
  let around: { key: string; keys: string[] } | undefined;
  const cover = (b: Measured | undefined): GenProgress["cover"] => {
    if (!b) return undefined;
    if (around?.key !== b.key) around = { key: b.key, keys: [...new Set(neighbours(db, b.team, shortlist, o.maxCc ?? b.team.maxCc, prep).map((c) => c.key))] };
    return { tested: around.keys.filter((k) => bench.sums.has(k)).length, of: around.keys.length };
  };
  const report = (phase: PhaseId, round: number, note: string, extra: Partial<GenProgress> = {}, duel?: { challenger: Measured; current: Measured }) => {
    if (phase !== "done") lastPhase = phase;
    if (!o.onProgress) return;
    const best10 = top10();
    o.onProgress({
      phase, stage: STAGE[phase], round, battles: bench.battles, best: best10, note, tried, tested: bench.sums.size, cover: cover(best10[0]),
      ...(bench.reused ? { reused: bench.reused } : {}), ...(bench.cappedKeys.size ? { capped: bench.cappedKeys.size } : {}),
      ...(kickInfo && phase !== "starts" ? { kick: kickInfo } : {}),
      ...extra,
      ...(duel ? { challenger: { fit: duel.challenger.fit, se: duel.challenger.se, n: duel.challenger.n }, current: { fit: duel.current.fit, se: duel.current.se } } : {}),
    });
  };
  const keepBest = (ms: Measured[]) => { for (const m of ms) best.set(m.key, m); };
  /**
   * A round's teams that made it past its first step are kept too (user 2026-12-12: the other kinds of team that did
   * well are shown, grouped, not only the round's winners); the first step's are too many and too unsure.
   */
  const keepTried = (ms: Measured[]) => { for (const m of ms) if (m.n > step) best.set(m.key, m); };

  // the target: a team at or above it is measured on the final check's battles; still there, the search ends
  const confirmed = new Set<string>();
  const reached = async (ms: Measured[], round: number): Promise<boolean> => {
    if (o.target == null || stopReason) return !!stopReason;
    for (const m of ms.filter((x) => x.fit >= o.target! && !confirmed.has(x.key)).slice(0, 2)) {
      if (stopped()) return false;
      confirmed.add(m.key);
      report("final", round, "A team reached your target: checking it on more battles");
      const [c] = await bench.to([m], Math.max(finalN, m.n));
      keepBest([c!]);
      if (c!.fit >= o.target!) {
        stopReason = "target";
        return true;
      }
    }
    return false;
  };

  // the shortlist order (also the themed teams' order): the pool's units by rank; without one, the units in the
  // starting teams / templates first, then the newest
  const inTemplates = new Set<number>([...o.templates.flatMap((t) => [...t.units, ...(t.options ?? []), ...(t.subs ?? []).flatMap((p) => p ?? [])]), ...o.teams.flatMap((t) => t.team.members.map((m) => m?.unitId))].filter((x): x is number => x != null));
  const scoreOf = o.rank ?? ((m: MemberConfig) => (inTemplates.has(m.unitId) ? 1 : 0) + m.unitId * 1e-7);
  // twins (the same unit under two ids: same kit, stats and character, e.g. 4557 / 4558 Luffy) with the same build
  // take one shortlist place: the better-ranked id (both stay usable in the starting teams)
  const twinSeen = new Set<string>();
  const shortlist = [
    ...[...pool.values()].sort((a, b) => scoreOf(b) - scoreOf(a) || b.unitId - a.unitId)
      .filter((m) => { const t = twinKey(db, m); if (!t) return true; if (twinSeen.has(t)) return false; twinSeen.add(t); return true; })
      .slice(0, o.shortlist ?? 30),
    ...(o.variants ?? []),
  ];
  // more builds: the shortlisted units' always, the team's own in its rounds (`shortFor`)
  const extraBuilds = o.builds ?? [];
  const shortIds = new Set(shortlist.map((m) => m.unitId));
  shortlist.push(...extraBuilds.filter((m) => shortIds.has(m.unitId) && !shortlist.some((x) => memberKey(x) === memberKey(m))));
  const shortFor = (t: TeamConfig): MemberConfig[] => {
    const on = new Set(t.members.filter((m) => m && !m.filler).map((m) => m!.unitId));
    const more = extraBuilds.filter((m) => on.has(m.unitId) && !shortIds.has(m.unitId));
    return more.length ? [...shortlist, ...more] : shortlist;
  };
  const groups = o.themes === false ? [] : themeGroups([...pool.keys()].map((id) => db.byId.get(id)).filter((r): r is UnitRecord => !!r), o.themeMinUnits ?? 4);

  // 1. starting points: your teams, the templates, and (unless turned off) a team around each kit group of the pool
  const starts: Candidate[] = [];
  const seen = new Set<string>();
  const from = { base: 0, yours: 0, themes: 0, earlier: 0, generated: 0 };
  const push = (start: TeamConfig, origin: string, kind: keyof typeof from) => {
    // special timing search: every team starts launching as soon as its special is full
    // (with the units every team must have on it from the start, not only once it's changed)
    let given = start;
    for (const m of must) given = withMust(db, given, m, mustIds, o.maxCc ?? start.maxCc);
    const played = collapseTeam(given);
    const team = o.gpSweep ? { ...played, gpLaunch: played.gpLaunch ?? 0 } : played;
    const k = keyOf(team);
    if (seen.has(k) || !legalTeam(db, team)) return;
    seen.add(k);
    starts.push({ team, origin, key: k });
    from[kind]++;
  };
  for (const t of o.teams) {
    const tpl = { title: t.title, units: t.team.members.map((m) => m?.unitId ?? null) };
    push(adaptTemplate(db, pool, tpl, o.maxCc ?? t.team.maxCc).team, t.title, t.kind ?? (t.title === EARLIER ? "earlier" : "yours"));
  }
  for (const tpl of o.templates) {
    const a = adaptTemplate(db, pool, tpl, o.maxCc);
    push(a.team, `${o.templateSource ?? "Nydato"}: ${tpl.title}${a.missing ? ` (${a.missing} replaced)` : ""}`, "base");
  }
  for (const g of groups) push({ members: themeTeam(db, [...pool.values()], g.units, scoreOf), ...(o.maxCc ? { maxCc: o.maxCc } : {}) }, `theme ${g.token}`, "themes");
  if (!starts.length) throw new Error("No legal team can be made from these units.");
  tried += starts.length;
  report("starts", 0, `Measuring ${starts.length} starting teams…`, { starts: from, funnel: { total: starts.length, steps: [] } });
  let round = 0;
  /**
   * Ends a round early when a team is above the target (on enough battles, or its whole range): it's checked on the
   * final check's battles at once, so an easy target is found fast (user 2026-12-12).
   */
  const early = o.target == null ? undefined : (ms: Measured[]) => {
    const above = ms.filter((m) => m.fit >= o.target! && (m.n >= 3 * step || low(m) >= o.target!));
    return above.length ? reached(above, round) : Promise.resolve(false);
  };
  const first = await race(bench, starts, raceSet, o.beam ?? 4, winR, { target: o.target, signal: o.signal, early, seen: keepBest, onStep: (funnel) => report("starts", 0, `Starting teams: ${funnel.steps.at(-1)!.left} of ${starts.length} on ${funnel.steps.at(-1)!.n} battles each`, { starts: from, funnel }) });
  keepBest(first);
  report("starts", 0, `Best start: ${first[0]!.origin}`, { starts: from });
  let done = await reached(first, 0);

  // 2. climbing: rounds of single and two-unit changes from a team, while something better turns up
  /** Rounds in a row whose best team won every battle. */
  let perfectRounds = 0;
  const perfect = (m: Measured) => !!o.winRate && m.n >= 3 * step && m.sq === m.n;
  /** The current team with its rarely-used (measured) and empty bench places made fillers; undefined if none. */
  const autoFill = (cur: Measured): Candidate | undefined => {
    const rates = bench.topRates(cur.key);
    if (!rates) return undefined;
    const maxRate = o.fillerMaxRate ?? 0.15;
    const places = [5, 6, 7].filter((p) => !cur.team.members[p]?.filler && (!cur.team.members[p] || rates[p - 5]! <= maxRate));
    const made = places.length ? withFillers(cur.team, places) : undefined;
    const team = made && prep(made);
    if (!team || !legalTeam(db, team)) return undefined;
    const key = keyOf(team);
    if (key === cur.key) return undefined;
    const what = places.map((p) => (cur.team.members[p] ? unitName(db, cur.team.members[p]) : "an empty place")).join(", ");
    return { team, key, origin: `${cur.origin}; bench filler${places.length > 1 ? "s" : ""} for ${what}` };
  };
  /**
   * Grand Party special timing (see the module docs): the team played with every launch time on battles 0..n-1; each
   * time's result kept as that team's measurement; the team with its best time (its own unless another is clearly
   * better on the same battles).
   */
  const timingCheck = async (cur: Measured, n: number, round: number, phase: PhaseId): Promise<Measured> => {
    const sw = o.gpSweep!;
    const own = cur.team.gpLaunch ?? 0;
    const at = sw.at.includes(own) ? sw.at : [...sw.at, own];
    report(phase, round, `Trying ${at.length} launch times for your GP special (${n} battles)`);
    const res = await sw.run(cur.team, n);
    bench.battles += res.sims;
    const bk = baseKeyOf(cur.team);
    if ((timings.get(bk)?.n ?? 0) <= res.n) timings.set(bk, res);
    const cands = res.at.map((x, i) => {
      const team = { ...cur.team, gpLaunch: x };
      const key = keyOf(team);
      // the same battles as a measurement of that team would play: kept as one (if it has none yet)
      const origin = `${cur.origin.replace(/; GP special [^;]*$/, "")}; GP special ${x === "never" ? "never launched" : x ? `not before ${x} s` : "as soon as full"}`;
      if (!bench.sums.has(key)) bench.record({ team, key, origin }, { sum: res.fit[i]!, sq: res.wins[i]!, n: res.n, benchIn: res.benchIn[i]!, ...(o.seed != null ? { seed: o.seed } : {}) });
      return { team, key, origin };
    });
    // compared on the sweep's own battles (the same for every time)
    const st = res.at.map((_, i) => stats(res.fit[i]!, res.wins[i]!, res.n));
    const mine = Math.max(0, res.at.indexOf(own));
    const top = st.reduce((b, x, i) => (x.fit > st[b]!.fit ? i : b), mine);
    if (top === mine || st[top]!.fit <= st[mine]!.fit + Math.max(1e-9, 0.5 * Math.hypot(st[top]!.se, st[mine]!.se))) return cur;
    // clearly better there: measured on as many battles as the team, it replaces it if it's still ahead
    const [v] = await bench.to([cands[top]!], Math.max(cur.n, n));
    keepBest([v!]);
    return v!.fit > cur.fit ? v! : cur;
  };
  const climb = async (start: Measured): Promise<Measured[]> => {
    let cur = start;
    let lastCompounds: Measured[] = [];
    for (;;) {
      if (stopped() || done) break;
      round++;
      // bench fillers (user 2026-12-01, with the runtime in mind): the bench places measured to come in at most the
      // threshold (and empty ones) become fillers at once, not as candidates among a round's ~250 changes (their own
      // gain, a few thousand HP, is lost in the noise there): one check on the current team's battles, kept unless
      // clearly worse. Each filler then takes its place's unit changes and swaps out of every later round
      let fill: Candidate[] = [];
      if (fillers.length) {
        const conv = autoFill(cur);
        if (conv) {
          const [c] = await bench.to([conv], Math.max(cur.n, step));
          if (cur.n < c!.n) cur = (await bench.to([cur], c!.n))[0]!;
          if (c!.fit >= cur.fit - 0.5 * Math.hypot(c!.se, cur.se)) { cur = c!; keepBest([cur]); }
          fill = [conv];
        }
      }
      // GP special timing: the current team's best launch time, before the round's changes (they keep it)
      if (o.gpSweep && !stopped()) {
        // on at most 9 steps' battles (the start's best has ~80): the check costs a few % of a round
        const t = await timingCheck(cur, Math.min(Math.max(cur.n, step), 9 * step), round, "singles");
        if (t.key !== cur.key) { cur = t; keepBest([cur]); }
      }
      const ns = neighbours(db, cur.team, shortFor(cur.team), o.maxCc ?? cur.team.maxCc, prep).map((c) => ({ ...c, origin: `${cur.origin}; ${c.origin}` }));
      const singles = ns;
      if (!singles.length) break;
      const counts = { units: ns.filter((c) => c.moves).length, swaps: ns.filter((c) => !c.moves).length, fillers: fill.length };
      report("singles", round, `Round ${round}: trying ${singles.length} changes to ${cur.origin.split("; ")[0]}`, { counts, funnel: { total: singles.length, steps: [] } });
      // single changes first, as before; only when none of them helps, two-unit changes built from them (escalating
      // only when stuck keeps the early rounds as quick as one-change rounds, and stops big early jumps from leading the
      // climb into a worse dead end: both measured, 2026-11-25)
      tried += singles.length;
      const tryAll = async (cands: Candidate[], phase: "singles" | "pairs", label: string) => {
        let atN = step;
        const top = await race(bench, cands, raceSet, 3, winR, { target: o.target, signal: o.signal, early, ended: (n) => { atN = n; }, seen: keepTried, onStep: (funnel, lead) => report(phase, round, `Round ${round}: ${funnel.steps.at(-1)!.left} of ${cands.length} ${label} on ${funnel.steps.at(-1)!.n} battles each`, { funnel, ...(phase === "singles" ? { counts } : {}) }, { challenger: lead, current: cur }) });
        keepBest(top);
        const challenger = top[0]!;
        // the current team on as many battles as the round's last step (a challenger measured further before, e.g. in a
        // final check, doesn't make it play more: a resumed search replays the same way)
        const [c] = await bench.to([cur], atN);
        cur = c!;
        keepBest([cur]);
        return { challenger, better: challenger.fit > cur.fit + Math.max(1e-9, 0.5 * Math.hypot(challenger.se, cur.se)) };
      };
      let { challenger, better } = await tryAll(singles, "singles", "changes");
      if (!better && !stopped() && o.compounds !== false) {
        const compounds = compoundMoves(db, cur.team, singles.map((c) => bench.get(c)), shortlist, 8, 3, 6, 2, prep).map((c) => ({ ...c, origin: `${cur.origin}; ${c.origin}` }));
        if (compounds.length) {
          tried += compounds.length;
          report("pairs", round, `Round ${round}: no single change helps; trying ${compounds.length} changes of two units`, { funnel: { total: compounds.length, steps: [] } });
          ({ challenger, better } = await tryAll(compounds, "pairs", "changes of two units"));
          lastCompounds = compounds.map((c) => bench.get(c)).sort((x, y) => y.fit - x.fit);
        }
      }
      if (better) cur = challenger;
      if (stopReason === "target" || await reached([challenger], round)) { done = true; break; }
      // a team that wins every battle, round after round: nothing left to improve
      perfectRounds = perfect(better ? challenger : cur) ? perfectRounds + 1 : 0;
      if (perfectRounds >= 2) {
        done = true;
        stopReason = "perfect";
        report("singles", round, `Wins every battle (${cur.n} of ${cur.n}) two rounds in a row: nothing left to improve`, { better });
        break;
      }
      if (!better) break;
      report("singles", round, `Better: ${challenger.origin.split("; ").slice(-1)[0]}`, { better: true });
    }
    climbEnd = cur;
    return lastCompounds;
  };
  /** Where the last climb ended. */
  let climbEnd: Measured | undefined;
  let lastCompounds: Measured[] = [];

  // 3. the final check of the best few (more battles), after the first climbs and after every kick
  const finalCheck = async (label: string) => {
    if (stopped() || stopReason === "target") return;
    const finalists = finalistsOf(oneEach(ranked()));
    report("final", round, `Final check of the top ${finalists.length} on ${finalN} battles${label}…`, { funnel: { total: finalists.length, steps: [{ left: finalists.length, n: finalN }] } });
    const checked = await bench.to(finalists, finalN);
    keepBest(checked);
    // GP special timing: each finalist with every launch time on the final battles, ranked by its best
    if (o.gpSweep) for (const m of checked) {
      if (stopped()) break;
      if ((timings.get(baseKeyOf(m.team))?.n ?? 0) >= finalN) continue;
      const t = await timingCheck(m, finalN, round, "final");
      keepBest([t]);
    }
    if (o.target != null && checked.some((m) => m.fit >= o.target! && m.n >= finalN)) stopReason = "target";
    await checkStability();
  };
  /** The results' order: teams with the final check's battles first, then by fitness. */
  const finalOrder = () => oneEach(ranked().sort((a, b) => (b.n >= finalN ? 1 : 0) - (a.n >= finalN ? 1 : 0) || b.fit - a.fit));
  /**
   * The stability check (see the module docs) of the top teams not checked yet: each changed setup on the same
   * battles; its battles count with the rest.
   */
  const checkStability = async () => {
    const sb = o.stability;
    if (!sb) return;
    const variants = sb.variants ?? 6, n = Math.max(1, Math.min(sb.n ?? 200, cap));
    const todo = finalOrder().slice(0, sb.top ?? 3).filter((m) => !stab.has(m.key));
    for (const [i, m] of todo.entries()) {
      if (stopped()) return;
      report("final", round, `Checking how steady ${todo.length > 1 ? `the top teams are (${i + 1} of ${todo.length})` : "the top team is"}: ${variants} sets of slightly changed builds, ${n} battles each`);
      const fresh = Array.from({ length: variants }, (_, v) => v).filter((v) => !sb.known?.(m.team, v, n)).length;
      const fits = (await Promise.all(Array.from({ length: variants }, (_, v) => sb.run(m.team, v, n)))).map((x) => x / n);
      bench.battles += n * fresh;
      stab.set(m.key, stabilityOf(m.mean ?? m.fit, fits, n, !o.winRate));
    }
  };
  // the climbs: from the best start first, checked at once (a first result soon), then from the other starts, the
  // other kinds of team first (a start like a team already climbed to goes last), checked together
  const beam = o.beam ?? 4;
  const climbed: Measured[] = [];
  const order = [...first.slice(0, beam)];
  for (let i = 0; i < beam && order.length; i++) {
    if (stopped() || done) break;
    const k = order.findIndex((m) => !climbed.some((c) => sameType(c.team, m.team)));
    const [start] = order.splice(Math.max(0, k), 1);
    lastCompounds = await climb(start!);
    climbed.push(climbEnd ?? start!);
    if (i === 0) {
      await finalCheck("");
      if (stopReason === "target") done = true;
    }
  }
  if (beam > 1 && !done && !stopped()) {
    await finalCheck(" (other kinds of team)");
    if (stopReason === "target") done = true;
  }

  // 4. kicks: from the best team so far, a bigger change (a theme pivot, a two-unit change, three places rebuilt),
  // even if it measures worse at first, and a new climb from it; the best team ever found stays in the list
  const kicks = o.kicks ?? 0;
  const patience = o.patience ?? Infinity;
  /** Kicks in a row that didn't find a better team (the search ends after `patience` of them). */
  let fruitless = 0;
  const r = rng(o.seed != null ? (o.seed ^ 7919) >>> 0 : 7919);
  for (let k = 0; k < kicks && fruitless < patience && !stopped() && !done; k++) {
    kickInfo = { k: k + 1, of: kicks, ...(Number.isFinite(patience) ? { patience, fruitless } : {}) };
    const lead = finalOrder()[0];
    // every third kick goes from the best team of another kind (user 2026-12-12: the other kinds of team that do
    // well get improved too, not only the best one)
    const types = groupTeams(finalOrder().filter((m) => m.n >= finalN));
    const other = k % 3 === 2 && types.length > 1 ? types[1 + (Math.floor(k / 3) % (types.length - 1))]!.lead : undefined;
    const top = other ?? ranked().filter((m) => m.n >= finalN)[0] ?? ranked()[0]!;
    const cands: Candidate[] = [];
    const kseen = new Set<string>([top.key]);
    const add = (members: (MemberConfig | null)[], origin: string) => {
      const team = prep({ ...top.team, members });
      if (!team) return;
      const key = keyOf(team);
      if (kseen.has(key) || !legalTeam(db, team)) return;
      kseen.add(key);
      cands.push({ team, origin: `${top.origin.split("; ")[0]}; kick ${k + 1}: ${origin}`, key });
    };
    // theme pivots: the groups most of the team is already in, the rest of the team rebuilt from the group
    const inGroup = groups.map((g) => ({ g, n: top.team.members.filter((m) => m && g.units.has(m.unitId)).length }))
      .filter((x) => x.n >= 2 && x.n < 8).sort((a, b) => b.n - a.n || a.g.token.localeCompare(b.g.token));
    for (const x of [...inGroup.slice(k * 3, k * 3 + 3), ...inGroup.slice(0, 1)]) {
      add(themeTeam(db, [...pool.values()], x.g.units, scoreOf, top.team.members.map((m) => (m && x.g.units.has(m.unitId) ? m : null))), `around ${x.g.token}`);
    }
    // the best two-unit changes of the last round
    for (const c of lastCompounds.slice(k % 3, (k % 3) + 3)) if (c.moves) { const t = withMoves(db, top.team, c.moves, prep); if (t) add(t.members, c.origin.split("; ").slice(-1)[0]!); }
    // three places rebuilt at random from the shortlist (a unit and units it works with first)
    for (let tries = 0; tries < 30 && cands.length < 12; tries++) {
      // fillers stay as they are (they're picked again for the rebuilt team)
      const places = [0, 1, 2, 3, 4, 5, 6, 7].filter((p) => !top.team.members[p]?.filler).sort(() => r() - 0.5).slice(0, 3);
      const seed = shortlist[Math.floor(r() * Math.min(shortlist.length, 20))]!;
      const sr = db.byId.get(seed.unitId);
      const mates = shortlist.filter((m) => m.unitId !== seed.unitId && sr && db.byId.get(m.unitId) && (links(sr, db.byId.get(m.unitId)!) || links(db.byId.get(m.unitId)!, sr)));
      const fill = [seed, ...mates.sort(() => r() - 0.5), ...shortlist.slice().sort(() => r() - 0.5)];
      const members = top.team.members.map((m, i) => (places.includes(i) ? null : m));
      for (const p of places) {
        const m = fill.find((x) => !members.some((y) => !y?.filler && y?.unitId === x.unitId) && fits(db, members, p, x, o.maxCc ?? top.team.maxCc));
        if (m) members[p] = m;
      }
      add(members, `places ${places.map((p) => p + 1).join(", ")} rebuilt around ${unitName(db, seed)}`);
    }
    if (!cands.length) break;
    tried += cands.length;
    report("kicks", round, `Kick ${k + 1} of ${kicks === Infinity ? "∞" : kicks}: trying ${cands.length} bigger changes from the best team`, { funnel: { total: cands.length, steps: [] } });
    const kicked = await race(bench, cands, raceSet, 1, winR, { target: o.target, signal: o.signal, early, seen: keepTried, onStep: (funnel) => report("kicks", round, `Kick ${k + 1}: ${funnel.steps.at(-1)!.left} of ${cands.length} bigger changes on ${funnel.steps.at(-1)!.n} battles each`, { funnel }) });
    keepBest(kicked);
    if (stopped()) break;
    if (await reached(kicked, round)) break;
    lastCompounds = await climb(kicked[0]!);
    await finalCheck(` (after kick ${k + 1})`);
    if (stopReason === "target") break;
    const now = finalOrder()[0];
    fruitless = lead && now && (now.key === lead.key || now.fit <= lead.fit + Math.max(1e-9, 0.5 * Math.hypot(now.se, lead.se))) ? fruitless + 1 : 0;
  }

  // a target reached during a climb skips the final check: its team is checked here
  if (!stopped()) await checkStability();
  stopReason ??= stopped() ? "stopped" : "done";
  report("done", round, stopReason === "target" ? "Reached your target" : stopReason === "stopped" ? "Stopped" : "Done", { stopReason, ...(stopReason === "stopped" ? { pausedIn: lastPhase } : {}) });
  return resultsOf(finalOrder()).map((m) => { const rt = bench.topRates(m.key); return rt ? { ...m, benchTop: rt } : m; });
}

/**
 * The final check's teams: the 3 best, then the best team of each other kind (genGroups.ts), up to 6 (user
 * 2026-12-12: the other kinds of team that do well get measured as well as the best one, so they can be shown).
 */
function finalistsOf(ranked: Measured[], n = 6, top = 3): Measured[] {
  const out = ranked.slice(0, top);
  for (const g of groupTeams(ranked)) {
    if (out.length >= n) break;
    if (!out.includes(g.lead)) out.push(g.lead);
  }
  return out;
}

/**
 * The results: the 20 best, and the best 3 of each of the 8 best kinds of team at every grouping the results offer
 * (user 2026-12-18), in the list's order.
 */
const resultsOf = (order: Measured[]): Measured[] => keepForTypes(order, 20, 8, 3);

/**
 * What makes a unit and its build the same as another id's (twins: alternate versions with the same kit, stats and
 * character); undefined when its details aren't loaded.
 */
export function twinKey(db: Db, m: MemberConfig): string | undefined {
  const r = db.byId.get(m.unitId);
  if (!r?.kit) return undefined;
  const { unitId: _id, ...build } = m;
  return JSON.stringify([r.kit, r.llbKit ?? null, r.stats, r.minStats, r.lb ?? null, r.cost, r.style, r.classes, r.color, r.families, r.ownFamilies ?? null, r.tags, r.growth, r.sockets, r.maxLevel, Object.entries(build).sort()]);
}

/** The title of the teams carried over from an earlier search (resume): counted apart from your teams. */
export const EARLIER = "earlier best";
