/**
 * Team generator panel (docs/PLAN_MODES.md section 3): pick which units it may use (your box, the units the site rates
 * as useful, your saved teams and Recent units), and it searches for the best team against the current opponent /
 * bosses (src/engine/generator.ts), measuring every candidate with the win-rate workers. It starts from the site's base
 * teams (src/engine/meta.ts) and your saved teams.
 *
 * Self-contained (user, 2026-11-30: it may move to its own panel): settings here (localStorage), the run and its saved
 * state in src/ui/genRun.ts, the progress view in src/ui/GenProgress.tsx, the unit choices in src/engine/genPool.ts.
 * User-facing text calls the starting comps the site's "base teams" (not where they came from).
 */
import { afterAccuracyNote } from "./FirstRunNotice";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import "./generator.css";
import type { UnitDb } from "../data/unitDb";
import { vsHalves } from "../data/vs";
import { aimQuantile, memberKey, quantileStats, type Aim, type GenOptions, type Measured } from "../engine/generator";
import { mergeSweeps } from "../engine/gpSweep";
import { deathSpecialVariants, isSupportRecruit, mainCopies, maybeSupportRecruit, pickFillers } from "../engine/genPool";
import { evalKeyOf } from "../engine/genState";
import { engineChoice } from "./engineChoice";
import { ALL_PARTS, EXTRA_PARTS, PART_EFFECT, robustTeams, ROBUST_SLOTS, variantTeams, type PartsArg, type ShiftPart } from "../engine/genStable";
import { defaultGrid, GRID_HELP, GRID_NAMES, GRID_PARTS, GRID_VERSION, gridSummary, maxMember, maxParts, partsWith, type BuildChoice, type BuildGrid } from "../engine/buildChoice";
import { GENERATED_START, generatedStarts, plainTeam, stabilityText } from "./genTeams";

import { metaRank, metaTemplates, newerThanMeta } from "../engine/meta";
import { baseTemplates } from "../engine/baseTeams";
import { hasRumbleKit, unitsOfLevel, type UnitLevel } from "../engine/unitLevels";
import type { GlobalRule } from "../engine/rules";
import { LOSS_NAME, partLeaders, teamNeeds, type LossPart, type TeamNeed } from "../engine/partLoss";
import { applyPreset, atLeastPreset, type PresetDef } from "../engine/stats";
import type { SavedTeam } from "../engine/teamCode";
import type { GpAt, MemberConfig, TeamConfig } from "../engine/types";
import type { RunModeOptions, WinRateSummary } from "../sim/simulate";
import { GenHow, GenProgressView, GenTeam, RangeBar, certaintyOf } from "./GenProgress";
import { coreUnits, groupTeams, kindShape, SHARE_DEFAULT, SHARES, unitIds } from "../engine/genGroups";
import { clampDepth, DEPTHS, describeDepth, FROM_EFFORT, roundBattles, timeFor, type Depth, type DepthId } from "./genDepth";
import { forgetSearch, getRunState, showSaved, startRun, stopRun, switchMode, useGenRun, type Pool, type RunSetup } from "./genRun";
import type { GpSeasonRules } from "../engine/gp";
import { simPool } from "./simPool";
import { gpMatchContext, type GpMatchContext } from "./gpTables";
import { fmtTime, MiniTeam } from "./GpParty";
import { GpTimingLine } from "./GpPanel";
import { colorClass, DefaultBuild, FloatingPop, presetTitle, UnitSearch, UnitSettings, withDefaultBuild } from "./TeamEditor";
import { UnitThumb } from "./UnitThumb";
import { readSettings } from "./genReset";
import { SingleBuilds, UnitMarksPicker } from "./UnitMarks";
import { Term } from "./Term";
import { isNewcomer } from "./newcomer";
import { usePersistedFlag } from "./persist";
import type { KeyGroup } from "../data/schema";
import { applyBrush, mayUse, mustProblem, type UnitMarks } from "../engine/unitMarks";
import { InvestNeeds, type InvestMatchup } from "./InvestPanel";
import { buildDiff, canInvest, fullBuild } from "../engine/invest";

const GEN_KEY = "rumble-sim-generator-v2";
/** "What if my box were fully built?": per mode, the best team before it (src/ui/InvestPanel.tsx). */
const WHATIF_KEY = "rumble-sim-gen-whatif-v1";
interface WhatIf { fit?: number; n?: number; team?: TeamConfig }
/**
 * available: every unit, or only My box; search: how wide a pool of them (unitLevels.ts: the most relevant, every unit
 * with a chance, every unit with a Rumble kit); preset: the quick
 * build (by name) for units whose build isn't known ("" = the default build); lowDeath: also try death-special units at
 * a low level (all units: level 1; box: an extra low-level copy, with its real build: genPool.ts).
 */
interface GenSettings {
  available: "all" | "box"; search: UnitLevel; preset: string; lowDeath: boolean; step: number; final: number;
  /** Illegal units count their real cost (they cost 0 otherwise: user 2026-12-09, shown only when some are used). */
  enforceCost?: boolean;
  /** Units never used, even in the box (user, 2026-11-24). */
  exclude: number[];
  /** The unit picker's other marks (src/engine/unitMarks.ts, user 2026-12-30): units on every team, a quick build per
   *  unit (its label), and groups the player doesn't have. */
  must?: number[];
  unitBuild?: Record<string, string>;
  without?: KeyGroup[];
  /** Single units added, and the bulk edits: UnitMarks.add, .bulkOut, .skip, .months (user 2026-12-30). */
  add?: number[];
  bulkOut?: number[];
  skip?: string[];
  months?: number;
  /** Death-special units NOT tried at low level (user, 2026-12-01); a 6★ id also covers its 5★ form. */
  lowExclude?: number[];
  /** Units also tried at low level (user, 2026-12-01: "Also try at low level"), any unit, with or without the option. */
  lowInclude?: number[];
  /** Units used whatever the filters say, with a build set here: instead of the unit's usual build, or as one more build to try. */
  include: { m: MemberConfig; mode: "replace" | "extra" }[];
  /** Assault Rumble: the matches the player will play against this boss team, keeping the best score (user, 2026-11-24). */
  tries: number;
  /** ...and how often (0.05-0.95) they want to reach the score at least once in those matches. */
  sure: number;
  /** Every unit at least this quick build ("" = no floor), part by part (user, 2026-11-24). */
  floor: string;
  /** 5★-and-below units (final forms: not a 5★ that evolves to 6★) use this quick build ("" = as usual). */
  lowStar: string;
  /**
   * Free-to-play 5★-and-below units (farmed: Co-op, Pirate King Adventures, raids, story...: `UnitRecord.farmable`)
   * use this quick build instead ("" = the same as `lowStar`) (user, 2026-11-25).
   */
  lowStarF2p: string;
  /**
   * After the first result: stop, a few kicks more, or kicks until stopped (user, 2026-11-25: a good team fairly
   * quickly, then better ones the longer it runs).
   */
  effort: "quick" | "more" | "until";
  /** How deep it searches (src/ui/genDepth.ts; user 2026-12-12); unset: from `effort`. */
  depth?: DepthId;
  /** The numbers of the Custom depth. */
  custom?: Partial<Depth>;
  /** Bench fillers (src/engine/fillers.ts), support recruits (cost 1, no Rumble special) among them: only when ticked
   *  (user, 2026-11-30 / 2026-12-01). */
  supports: boolean;
  /** Units announced but not in the game yet (src/data/custom previews, their kits read from OPTC-DB's text): tried
   *  only when ticked (user, 2026-12-24). */
  previews?: boolean;
  /** Assault Rumble: a bench place gets fillers when its unit came in at most this % of the counted runs; kept per
   *  game mode (user, 2026-12-01: default ~20%). */
  fillerRates: Record<string, number>;
  /** Stop once a team reaches the target (user, 2026-11-30): win rate in %, Assault score. */
  targetOn: boolean;
  /** Assault Rumble's own tick, off by default (user, 2026-12-25: a win rate target ticked in another mode also stopped
   *  Assault searches, at its score of 0). */
  targetOnAssault?: boolean;
  targetPct: number;
  targetScore: number;
  /** Full Grand Party (user 2026-12-01): units of your other GP teams the search may still use (the rest are left
   *  out, apart from the usual Leave out list). */
  gpKeep?: number[];
  /** Rank teams by the chance to win the whole GP (default on when the other matches can be played). */
  gpWhole?: boolean;
  /** Your GP teams the Full GP generation leaves as they are. */
  gpLocked?: boolean[];
  /** Times the Full GP generation goes over the unlocked teams (1-3). */
  gpPasses?: number;
  /** Grand Party: generate this match's team, or all 3 teams one after another (user 2026-12-01). */
  gpScope?: "one" | "all";
  /** Older Max runs per battle setting (user 2026-12-04); now part of the depth (genDepth.ts `maxRuns`, user 2026-12-12). */
  maxRuns?: number;
  /**
   * Steady teams (default on): the top teams are checked with slightly changed builds (user 2026-12-04), and every
   * team is ranked with builds a little off in most battles (genStable.ts ROBUST_SLOTS); one setting for both (user
   * 2026-12-12: "combine it / pair it with the stability checkbox").
   */
  stable?: boolean;
  /**
   * The build parts steady teams change (user 2026-12-12: a checkbox for each). Unset: the usual four (SHIFT_PARTS);
   * sockets, level, LLB and keys only when ticked.
   */
  varyParts?: ShiftPart[];
  /**
   * Steady teams change your team's builds too (user 2026-12-12: "a checkbox to also vary the attackers teams units
   * too"). Unset: yes with all units; with My box, from the older `stableKeepBox` (default: your box builds stay).
   */
  varyMine?: boolean;
  /** With units from My box: the stability check keeps your units' builds as they are (only the opponent's change). */
  stableKeepBox?: boolean;
  /** The quick builds units without a box build are tried at (labels; several at once). Unset: `preset` alone. */
  buildsOn?: string[];
  /** Box units: their box builds (default), or the ticked quick builds like any unit (user 2026-12-12). */
  boxBuilds?: "box" | "preset";
  /** New battles (a new seed) for each new search (default on, user 2026-12-12); off: the app's seed. */
  randomSeed?: boolean;
  /** The results: how many units teams share to be listed as one kind (default 6; 8: every team on its own). */
  kindShare?: number;
  /** Older (2026-12-21, briefly): the opponent's unconfirmed build parts at their maximum; now in `builds`. */
  oppMax?: boolean;
  /**
   * The Builds section (user 2026-12-21): each part of each side held at max, as entered, or varied in the steady-teams
   * battles (src/engine/buildChoice.ts). Unset, or saved by an older version (`buildsV`): the defaults.
   */
  builds?: BuildGrid;
  buildsV?: number;
  /** The version they were saved with (genReset.ts): older ones are reset once. */
  settingsV?: number;
}

/** What the generator needs from the full Grand Party (docs/GP_FULL_PLAN.md section 5). */
export interface GenGpParty {
  /** The match the generated team plays (0-2). */
  match: number;
  /** The units of your other GP teams. */
  others: { team: number; place: number; m: MemberConfig }[];
  /** Your GP leader, when it's on this team: every team keeps it. */
  must?: MemberConfig;
  /** Both sides' 3 teams (with leaders and plans), when every match can be played: for the whole-GP score. */
  teams?: { atk: TeamConfig[]; def: TeamConfig[] };
  season?: GpSeasonRules;
  /** Charge before match 1 (%). */
  start: { atk: number; def: number };
  /** Your 3 teams (shown when generating all 3) and where your GP leader is on them. */
  yours?: TeamConfig[];
  leaderAt?: { team: number; place: number };
  /** Every one of their teams can be played (a hidden one has a guess): all 3 of yours can be generated. */
  theirsReady?: boolean;
  /** Your teams that are empty: generating all 3 searches those first (for their match alone). */
  yoursEmpty?: boolean[];
  /** Generate the unlocked teams one match at a time (then run the GP). */
  full?: { onMatch: (k: number) => void; onPlan: (k: number, at: GpAt | null) => void; onDone: () => void };
}
/** A first visit: everything that adds odd units or builds is off until ticked (user 2026-12-30). */
const DEFAULT_GEN: GenSettings = {
  available: "all", search: "core", preset: "", lowDeath: false, step: 24, final: 400, exclude: [], include: [], tries: 1, sure: 0.5,
  floor: "", lowStar: "", lowStarF2p: "", effort: "more", supports: false, fillerRates: {}, targetOn: false, targetPct: 90, targetScore: 0,
  stable: true,
};
/** Suggested match counts (any number can be typed). */
const TRIES = [1, 2, 3, 5, 10];
/** Chances shown next to each result (the team's score at each, for the chosen match count). */
const SURE_SHOWN = [0.9, 0.5, 0.2];
/** Assault Rumble: the pool's highest-HP units that may fill a bench place (with the support recruits, if ticked):
 *  enough that some keep each place's team conditions; the search tries the top 3 that do per place. */
const POOL_FILLERS = 24;
const pctOf = (p: number) => `${Math.round(p * 100)}%`;
/** A 5★-and-below unit in its final form (a 5★ that evolves to 6★ doesn't count). */
const lowStarUnit = (r: { stars: string | number; sixStarForm?: number } | undefined) => !!r && parseInt(String(r.stars), 10) <= 5 && !r.sixStarForm;
const matches = (n: number) => `${n} ${n === 1 ? "match" : "matches"}`;
/** One line on what an aim ranks teams by. */
const aimText = (a: Aim) => `the score you reach at least once in ${matches(a.tries)}, ${pctOf(a.sure)} of the time`;
/** The same target as a single match's chance of beating it: 1 - (1 - sure)^(1/N). */
const oneMatch = (a: Aim) => 1 - aimQuantile(a);
/** The three pools' names (user, 2026-12-18). */
const LEVEL_NAMES: Record<UnitLevel, string> = { core: "Most relevant", wide: "Wider", all: "All" };
const loadGen = (): GenSettings => {
  let raw: string | null = null;
  try { raw = localStorage.getItem(GEN_KEY); } catch { /* storage unavailable */ }
  return readSettings(raw, DEFAULT_GEN);
};
const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

export function GeneratorPanel(props: {
  db: UnitDb;
  /** Your team (the generator replaces it), the opponent / bosses. */
  atk: TeamConfig;
  def: TeamConfig;
  rules: GlobalRule[];
  /** The rules in use in a word or two ("today's", "none", "custom"), and the whole list for the tooltip (user 2026-12-20). */
  rulesInfo?: { label: string; title: string };
  modeOpts: RunModeOptions;
  assault: boolean;
  seed: number;
  presets: PresetDef[];
  saved: SavedTeam[];
  recent: MemberConfig[];
  onUse: (t: TeamConfig, title: string) => void;
  /** "Check investments": open the Investment Test with this team against the opponent. */
  onInvest?: (m: Omit<InvestMatchup, "mode">) => void;
  /** `vs`: the opponent it was tested against (kept with the saved team). */
  onSave: (t: TeamConfig, title: string, vs?: TeamConfig) => void;
  /** The box in use (My Boxes) and its name. */
  box: MemberConfig[];
  boxName: string;
  /** Open My Boxes. */
  onEditBox: () => void;
  /** Open the unit tier list (the relevant units). */
  onTiers?: () => void;
  /** The game mode: each mode has its own saved search; switching stops a run (it was for the other mode's opponent). */
  mode: string;
  /** Whether it's running (the app warns before what would stop it). */
  onRunning?: (running: boolean) => void;
  /** A short note under the title (Grand Party: GP specials aren't launched here). */
  note?: string;
  /** A warning shown under the title (Assault Rumble below the max level). */
  warning?: string;
  /** Mode settings shown under the note (Grand Party: auto special). */
  extra?: React.ReactNode;
  /** Grand Party: the launch times the special timing search tries (unset: off). */
  gpSweepAt?: GpAt[];
  /** The full Grand Party (user 2026-12-01). */
  gpParty?: GenGpParty;
  /** Battles per second on this device (time estimates). */
  speed?: number;
}) {
  const { db, box } = props;
  const [st, setStRaw] = useState<GenSettings>(loadGen);
  const setSt = (p: Partial<GenSettings>) => setStRaw((s) => { const n = { ...s, ...p }; try { localStorage.setItem(GEN_KEY, JSON.stringify(n)); } catch { /* storage unavailable */ } return n; });
  /** The mode's target tick, and whether it counts (every team reaches a score of 0: no target). */
  const targetOn = props.assault ? !!st.targetOnAssault : st.targetOn;
  const targetSet = targetOn && (!props.assault || st.targetScore > 0);
  const run = useGenRun();
  const mine = run.mode === props.mode;
  // "What if my box were fully built?" (user 2026-12-21): the same search with every box unit at its full build; the
  // best team found before it, to compare (kept per mode until a normal search runs)
  const [whatIfAll, setWhatIfAll] = useState<Record<string, WhatIf | undefined>>(() => { try { return JSON.parse(localStorage.getItem(WHATIF_KEY) ?? "{}"); } catch { return {}; } });
  const whatIf = whatIfAll[props.mode];
  const whatIfRef = useRef(false);
  const setWhatIf = (w: WhatIf | undefined) => setWhatIfAll((a) => { const n = { ...a, [props.mode]: w }; try { localStorage.setItem(WHATIF_KEY, JSON.stringify(n)); } catch { /* storage unavailable */ } return n; });
  const boxMain = useMemo(() => mainCopies(box), [box]);
  /** "Check investments": this team (with your leader and cotton candy cap) against the opponent searched against. */
  const checkInvest = (t: TeamConfig, title: string) => props.onInvest?.({
    atk: { ...t, maxCc: props.atk.maxCc, ...(props.atk.leader ? { leader: props.atk.leader } : {}) },
    def: maxParts(db, props.def, maxDef), rules: props.rules, modeOpts: props.modeOpts, seed: props.seed, title,
  });
  const running = mine && run.running;
  const [unitsOpen, setUnitsOpen] = usePersistedFlag("rumble-sim-gen-units-open", true);
  const [buildsOpen, setBuildsOpen] = usePersistedFlag("rumble-sim-gen-builds-open", true);
  const [moreUnits, setMoreUnits] = usePersistedFlag("rumble-sim-gen-more-units-open", !isNewcomer());
  const { onRunning } = props;
  useEffect(() => onRunning?.(running), [running, onRunning]);
  // this mode's saved search (after a reload, or another game mode: the app asked first; a run of the other mode stops)
  useEffect(() => { void (run.mode == null ? showSaved(props.mode) : switchMode(props.mode)); }, [props.mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const defaultBuild = useContext(DefaultBuild);
  const preset = props.presets.find((p) => p.label === st.preset) ?? defaultBuild ?? props.presets.at(-1);
  // the ticked quick builds (several at once: user 2026-12-12), in the presets' order; the last is each unit's main
  // build, the others are tried as more builds of the same unit
  const ticked = props.presets.filter((p) => (st.buildsOn?.length ? st.buildsOn.includes(p.label) : p.label === preset?.label));
  const mainPreset = ticked.at(-1) ?? preset;
  const otherPresets = ticked.slice(0, -1);
  // the units of each level for this mode; the ones released since the site's ratings are tried first
  const side = props.assault ? "assault" : "atk";
  const newerIds = useMemo(() => new Set(db.all.filter((u) => newerThanMeta(u)).map((u) => u.id)), [db]);
  const levels = useMemo(() => ({ core: unitsOfLevel(db, "core", side), wide: unitsOfLevel(db, "wide", side), all: unitsOfLevel(db, "all", side) }), [db, side]);
  /** The available units; those the chosen level holds are tried. */
  const available = useMemo(() => (st.available === "box"
    ? [...new Set(box.filter((m) => !m.boss).map((m) => m.unitId))]
    : db.all.filter((u) => !u.name.startsWith("[") && u.id < 5013).map((u) => u.id)), [st.available, box, db]);
  /** Preview units among the available ones (announced, not in the game yet): in every pool when ticked, else in none. */
  const previewIds = useMemo(() => available.filter((id) => { const u = db.byId.get(id); return !!u?.preview && hasRumbleKit(u); }), [available, db]);
  const inLevel = useMemo(() => {
    const pick = (lv: Set<number>) => [...available.filter((id) => lv.has(id) && !db.byId.get(id)?.preview), ...(st.previews ? previewIds : [])];
    return { core: pick(levels.core), wide: pick(levels.wide), all: pick(levels.all) };
  }, [available, levels, db, previewIds, st.previews]);
  const baseCandidates = inLevel[st.search];
  // left out / also used units (whatever the filters above say)
  // the full GP: units of your other teams are left out unless kept (their own list, user 2026-12-01)
  const gpKeep = useMemo(() => new Set(st.gpKeep ?? []), [st.gpKeep]);
  const gpOthers = props.gpParty?.others;
  const excluded = useMemo(() => new Set([...(st.exclude ?? []), ...(gpOthers ?? []).filter((o) => !gpKeep.has(o.m.unitId)).map((o) => o.m.unitId)]), [st.exclude, gpOthers, gpKeep]);
  const gpWhole = !!props.gpParty?.teams && st.gpWhole !== false;
  const [gpCtx, setGpCtx] = useState<GpMatchContext>();
  const included = st.include ?? [];
  const marks: UnitMarks = useMemo(() => ({ exclude: st.exclude ?? [], must: st.must ?? [], builds: st.unitBuild ?? {}, without: st.without ?? [], skip: st.skip ?? [], months: st.months, add: st.add ?? [], bulkOut: st.bulkOut ?? [] }), [st.add, st.bulkOut, st.exclude, st.must, st.unitBuild, st.without, st.skip, st.months]);
  const setMarks = (m: UnitMarks) => setSt({ exclude: m.exclude, must: m.must, unitBuild: m.builds, without: m.without, skip: m.skip, months: m.months, add: m.add, bulkOut: m.bulkOut });
  const candidates = useMemo(() => {
    // units added by hand, whatever the filters say: Also use, added single units, Must use
    const added = new Set([...included.filter((x) => x.mode === "replace").map((x) => x.m.unitId), ...marks.must, ...(marks.add ?? [])]);
    return [...baseCandidates.filter((id) => !excluded.has(id) && (added.has(id) || mayUse(db, marks, id))), ...[...added].filter((id) => !baseCandidates.includes(id) && !excluded.has(id) && db.byId.has(id))];
  }, [db, baseCandidates, excluded, included, marks]);
  /** The units every team must have; why they can't be one team, if they can't. */
  const mustIds = marks.must.filter((id) => !excluded.has(id) && db.byId.has(id));
  const mustWhy = mustProblem(db, [...(props.gpParty?.must ? [props.gpParty.must] : []), ...mustIds.filter((id) => id !== props.gpParty?.must?.unitId).map((unitId) => ({ unitId }))]);
  /** Support recruits it may use (light records; confirmed once their details are loaded). */
  /** Assault Rumble's bench-filler threshold for this game mode (%). */
  const fillerRate = st.fillerRates?.[props.mode] ?? 15;
  const supportIds = useMemo(() => {
    if (!st.supports) return [];
    const ids = st.available === "box" ? [...new Set(box.filter((m) => !m.boss).map((m) => m.unitId))] : db.all.map((u) => u.id);
    return ids.filter((id) => { const r = db.byId.get(id); return !!r && maybeSupportRecruit(r) && !excluded.has(id); });
  }, [st.supports, st.available, box, db, excluded]);
  const total = candidates.length;
  // illegal units cost 0 (and skip the family rule): teams with them can go over the game's cost limit (a 2026-12-09
  // report: six 55-cost units and Shanks marked illegal). Warned about, with a choice to count their real cost
  const illegalNames = useMemo(() => {
    const main = mainCopies(box);
    const ids = new Set(candidates.filter((id) => (included.find((x) => x.mode === "replace" && x.m.unitId === id)?.m ?? main.get(id))?.illegal));
    for (const x of included) if (x.mode === "extra" && x.m.illegal && !excluded.has(x.m.unitId)) ids.add(x.m.unitId);
    return [...ids].map((id) => db.byId.get(id)?.name ?? `#${id}`);
  }, [candidates, included, box, db, excluded]);
  /** "Enforce cost limits?": illegal units count their real cost. */
  const costed = (m0: MemberConfig): MemberConfig => {
    // your team's parts held at max (Builds)
    const m = maxAtk.length ? maxMember(db.byId.get(m0.unitId), m0, maxAtk) : m0;
    return st.enforceCost && m.illegal ? { ...m, realCost: true } : m;
  };

  const aim: Aim = { tries: Math.max(1, Math.round(st.tries ?? 1)), sure: st.sure ?? 0.5 };
  // how deep it searches: a named depth, or Custom numbers
  const depthId: DepthId = st.depth ?? FROM_EFFORT[st.effort ?? "more"] ?? "normal";
  // steady teams and held parts: the Builds grid
  // (the Builds grid: each part of each side at max, as entered or varied; unset: from the older settings)
  // Assault Rumble: the bosses' stats are the game's (or the boss team's as built), so they're never maxed or varied
  const grid0: BuildGrid = st.builds && st.buildsV === GRID_VERSION ? st.builds : defaultGrid();
  const grid: BuildGrid = props.assault ? { ...grid0, def: Object.fromEntries(ALL_PARTS.map((p) => [p, "entered"])) as BuildGrid["def"] } : grid0;
  const setCell = (side: "atk" | "def", p: ShiftPart, c: BuildChoice) => setSt({ buildsV: GRID_VERSION, builds: { ...grid0, [side]: { ...grid0[side], [p]: c } } });
  const setColumn = (side: "atk" | "def", c: BuildChoice) => setSt({ buildsV: GRID_VERSION, builds: { ...grid0, [side]: Object.fromEntries(ALL_PARTS.map((p) => [p, c])) } });
  const gridSides = props.assault ? (["atk"] as const) : (["atk", "def"] as const);
  const varyAtk = partsWith(grid.atk, "vary"), varyDef = partsWith(grid.def, "vary");
  const maxAtk = partsWith(grid.atk, "max"), maxDef = partsWith(grid.def, "max");
  const D: Depth = depthId === "custom" ? clampDepth({ ...DEPTHS.normal, ...(st.maxRuns ? { maxRuns: st.maxRuns } : {}), ...st.custom }) : DEPTHS[depthId];
  /** Changing a number makes the depth Custom, starting from the shown one. */
  const setNum = (k: keyof Depth, v: number) => setSt({ depth: "custom", custom: { ...D, ...st.custom, ...(depthId === "custom" ? {} : D), [k]: v } });
  // a round's teams: ~250 single changes, more with several builds per unit (the shortlist's other builds)
  const roundTeams = Math.round(250 * (1 + 0.9 * Math.max(0, ticked.length - 1)));
  const perRound = roundBattles(D, roundTeams);
  /** Units, builds and the search's options (genRun.ts runs it). */
  const prepare = async (setPrep: (s: string | undefined) => void, runSeed?: number): Promise<RunSetup> => {
    const ids = candidates;
    const boxDs = st.available === "box" && (st.lowDeath || st.lowInclude?.length) ? box.filter((m) => !m.boss).map((m) => m.unitId) : [];
    setPrep(`Loading ${ids.length} units' details…`);
    await db.ensure([...ids, ...supportIds, ...boxDs, ...(st.lowInclude ?? []), ...props.def.members.filter((m) => m && !m.boss).map((m) => m!.unitId), ...(props.atk.leader ? [props.atk.leader.member.unitId] : []), ...(props.def.leader ? [props.def.leader.member.unitId] : [])], (done, n) => { if (done % 10 === 0 || done === n) setPrep(`Loading units' details… ${done} of ${n}`); });
    setPrep("Picking units and builds…");
    // a box unit's known build is used (its strongest copy); every other unit gets the chosen build
    const main = mainCopies(box);
    // a build set in "Also use" (instead of the usual one) wins over the box's and the chosen build
    const setBy = new Map(included.filter((x) => x.mode === "replace").map((x) => [x.m.unitId, x.m]));
    // 5★-and-below units (final forms) may get their own quick build: a box unit whose build is known is only raised
    // where it's below that build, part by part (a maxed box unit stays maxed: user, 2026-11-25); the others get it
    // as it is. Then every unit is raised to the floor, if set (a build set in "Also use" and the death-special
    // low builds stay as they are)
    const floorP = st.floor ? props.presets.find((x) => x.label === st.floor) : undefined;
    const lowP = st.lowStar ? props.presets.find((x) => x.label === st.lowStar) : undefined;
    const lowF2pP = st.lowStarF2p ? props.presets.find((x) => x.label === st.lowStarF2p) : undefined;
    // a box unit uses its box build unless "the builds ticked" is chosen for box units (user 2026-12-12)
    const knownOf = (id: number) => (st.boxBuilds === "preset" ? undefined : main.get(id));
    const ownBuild = (id: number) => (marks.builds[id] ? props.presets.find((x) => x.label === marks.builds[id]) : undefined);
    const buildOf = (id: number, p: PresetDef | undefined = mainPreset): MemberConfig => {
      const set = setBy.get(id);
      if (set) return set;
      const rec = db.byId.get(id)!;
      // its own quick build (the unit picker)
      const own = ownBuild(id);
      if (own) return applyPreset(rec, { unitId: id }, own);
      const known = knownOf(id);
      // what if the box were fully built: every unit at its full build
      if (whatIfRef.current) return fullBuild(rec, known ?? { unitId: id }, props.atk.maxCc);
      // free-to-play 5★-and-below units: their own build if set, else the 5★-and-below one
      const lp = lowStarUnit(rec) ? (rec.farmable && lowF2pP ? lowF2pP : lowP) : undefined;
      let m = lp
        ? (known ? atLeastPreset(rec, known, lp, props.atk.maxCc) : applyPreset(rec, { unitId: id }, lp))
        : known ?? (p ? applyPreset(rec, { unitId: id }, p) : { unitId: id });
      if (floorP) m = atLeastPreset(rec, m, floorP, props.atk.maxCc);
      return m;
    };
    const members = ids.map((id) => buildOf(id)).map(costed);
    // the other ticked builds (user 2026-12-12: e.g. every unit at Lv 99 and at Lv 120): for units that take a quick
    // build (not a box build, a build set under Also use or a 5★-and-below build), each a different unit build
    const extraBuilds = otherPresets.length ? members.flatMap((m0) => {
      const rec = db.byId.get(m0.unitId)!;
      if (setBy.has(m0.unitId) || ownBuild(m0.unitId) || knownOf(m0.unitId) || (lowStarUnit(rec) && (lowP || lowF2pP))) return [];
      const seen = new Set([memberKey(m0)]);
      return otherPresets.map((p) => costed(buildOf(m0.unitId, p))).filter((m) => { const k = memberKey(m); if (seen.has(k)) return false; seen.add(k); return true; });
    }) : [];
    const lowOff = new Set(st.lowExclude ?? []);
    const lowOpts = { available: st.available, box: box.filter((m) => !m.boss), main };
    const lowForce = (st.lowInclude ?? []).filter((id) => !excluded.has(id));
    const lowCopies = [
      ...(st.lowDeath ? deathSpecialVariants(db, ids, lowOpts).filter((m) => !lowOff.has(m.unitId) && !lowOff.has(db.byId.get(m.unitId)?.sixStarForm ?? -1)) : []),
      ...deathSpecialVariants(db, lowForce, { ...lowOpts, force: new Set(lowForce) }),
    ].filter((m, i, a) => a.findIndex((x) => memberKey(x) === memberKey(m)) === i);
    const variants = [...lowCopies, ...included.filter((x) => x.mode === "extra" && !excluded.has(x.m.unitId)).map((x) => x.m)].map(costed);
    const supports = supportIds.filter((id) => isSupportRecruit(db.byId.get(id))).map((id) => buildOf(id)).map(costed);
    // bench fillers only with "support recruits and bench fillers" ticked (user 2026-12-01)
    const fillers = st.supports ? pickFillers(db, members, supports, POOL_FILLERS, props.atk.maxCc) : [];
    // the opponent's and both leaders' records go to every job; each team adds its own
    const fixedRecs = [...props.def.members.filter((m): m is MemberConfig => !!m).map((m) => m.unitId), ...(props.atk.leader ? [props.atk.leader.member.unitId] : []), ...(props.def.leader ? [props.def.leader.member.unitId] : [])]
      .map((id) => db.byId.get(id)).filter((r) => !!r);
    const { atk, rules } = props;
    // the search's own seed (a new one per search: genRun.ts), else the app's
    const seed = runSeed ?? props.seed;
    // the opponent's parts held at max (Builds)
    let def = maxParts(db, props.def, maxDef);
    let modeOpts = props.modeOpts;
    const gpp = props.gpParty;
    let ctx: GpMatchContext | undefined;
    if (gpp?.teams && gpWhole) {
      // the whole GP: what each battle of this match is worth (src/ui/gpTables.ts)
      const all = [...gpp.teams.atk, ...gpp.teams.def];
      const tids = [...new Set([...all.flatMap((t) => t.members.filter((m): m is MemberConfig => !!m && !m.boss).map((m) => m.unitId)), ...all.map((t) => t.leader?.member.unitId).filter((x): x is number => x != null)])];
      await db.ensure(tids);
      const lane = simPool().lane("gp tables");
      try {
        ctx = await gpMatchContext(lane, { atk: gpp.teams.atk, def: gpp.teams.def, k: gpp.match, season: gpp.season, start: gpp.start, rules, seed, units: tids.map((id) => db.byId.get(id)).filter((r) => !!r), parts: simPool().size }, setPrep);
      } finally { lane.stop(); }
      setGpCtx(ctx);
      const g = modeOpts.gp;
      // as in the GP runs: each side's special as soon as it's full unless its team has a plan (their plan comes with
      // their team; yours is the timing search's, or as soon as it's full)
      modeOpts = { ...modeOpts, gp: { ...g, atk: { ...g?.atk, startPct: ctx.inAtk, launch: { mode: "ready" } }, def: { ...g?.def, startPct: ctx.inDef, launch: { mode: "ready" } } }, gpScore: ctx.table };
      def = gpp.teams.def[gpp.match] ?? def;
    } else setGpCtx(undefined);
    /** A battle summary as the search's fitness sums (Assault: the scores; else wins, or the whole-GP score, with a
     *  small tie-break for units left standing). */
    const fitOf = (s: WinRateSummary) => {
      const benchIn = s.benchIn;
      return s.score
        ? { fit: s.score.sum, sq: s.score.sumSq, samples: s.score.sample, ...(s.score.bench ? { bench: s.score.bench } : {}), ...(benchIn ? { benchIn } : {}) }
        : { fit: (s.gpScore ?? s.attackerWins) + 0.001 * (s.avgAttackersLeft - s.avgDefendersLeft) * s.battles, sq: s.attackerWins, ...(benchIn ? { benchIn } : {}) };
    };
    // steady teams: on when any part of either side varies, each side its own parts (support recruits follow their
    // team's column like any unit: user 2026-12-21); not with the GP special timing search (its sweeps play the builds
    // as entered, and their results are kept as the teams' measurements)
    const steady = varyAtk.length + varyDef.length > 0;
    const partsArg: PartsArg = { atk: varyAtk, def: varyDef };
    // ("v2": near and anywhere changes, Limit Break in three values, the main special: user 2026-12-21)
    const partsKey = `v2|atk:${varyAtk.join(",")}|def:${varyDef.join(",")}`;
    const robust = steady && !props.gpSweepAt;
    /** Several jobs' fitness sums as one (their battles together). */
    const sumFits = (xs: ReturnType<typeof fitOf>[]): ReturnType<typeof fitOf> => {
      const out: { fit: number; sq: number; samples?: number[]; bench?: number[]; benchIn?: number[] } = { fit: 0, sq: 0 };
      for (const x of xs) {
        out.fit += x.fit; out.sq += x.sq;
        if ("samples" in x && x.samples) out.samples = [...(out.samples ?? []), ...x.samples];
        if ("bench" in x && x.bench) out.bench = [...(out.bench ?? []), ...x.bench];
        if (x.benchIn) out.benchIn = x.benchIn.map((v, i) => v + (out.benchIn?.[i] ?? 0));
      }
      return out as ReturnType<typeof fitOf>;
    };
    const recsOf = (...ts: TeamConfig[]) => [...fixedRecs, ...ts.flatMap((t) => t.members.filter((m): m is MemberConfig => !!m).map((m) => db.byId.get(m.unitId)!))];
    // the battle setup without the seed (max runs per battle: the same setup on another seed counts too)
    // (the Classic engine's battles are kept apart from the current one's; current keys stay as they were)
    const setupParts = { ...(engineChoice() === "classic" ? { engine: "classic" } : {}), ...(whatIfRef.current ? { whatIf: true } : {}), mode: props.mode, def, rules, modeOpts, leader: atk.leader ?? null, maxCc: atk.maxCc ?? null, assault: props.assault, ...(robust ? { robust: [ROBUST_SLOTS.join(","), partsKey] } : {}) };
    return {
      mode: props.mode,
      evalKey: evalKeyOf({ ...setupParts, seed }),
      setupKey: evalKeyOf(setupParts),
      record: whatIfRef.current ? undefined : {
        mode: props.mode, assault: props.assault, fromBox: st.available === "box", ...(st.available === "box" ? { boxName: props.boxName } : {}),
        opponent: def.meta?.title || def.members.find((m) => m?.boss)?.boss?.name || (props.assault ? "boss team" : "opponent"),
        vs: plainTeam(def),
      },
      // the stability check: the team and the opponent with slightly changed builds (src/engine/genStable.ts)
      ...(steady ? {
        makeStability: (p: Pool): GenOptions["stability"] => ({
          run: async (t, v, n) => {
            const vt = variantTeams(db, atk.leader ? { ...t, leader: atk.leader } : t, def, v, undefined, partsArg);
            const s = await p.run({ atk: vt.atk, def: vt.def, battles: n, seed, rules, vary: "all", start: 0, step: 1, units: recsOf(vt.atk), modeOpts });
            return fitOf(s).fit;
          },
        }),
      } : {}),
      robust,
      variantKeys: lowCopies.map(memberKey),
      fillerKeys: fillers.map(memberKey),
      fillerPool: fillers,
      fillerMaxRate: fillerRate / 100,
      options: {
        db,
        pool: members,
        variants,
        builds: extraBuilds,
        fillers,
        // the base teams, the ones these units can field first; the shortlist by the site's unit ratings (units newer
        // than the ratings first: they couldn't be rated; the ones it dropped last)
        // + the lab's base-team library first (src/engine/baseTeams.ts: strong teams for many kinds of box, picked by
        // the units you have and, attacking, by how like the opponent is to the single matches they were found against)
        templates: [
          ...(side === "assault" ? [] : baseTemplates(side, new Set(members.map((m) => m.unitId)), side === "atk" ? def : undefined, 20)),
          ...metaTemplates(side, new Set(members.map((m) => m.unitId)), 40, def.members.map((m) => m?.boss?.name ?? "")),
        ],
        templateSource: "base team",
        rank: (m: MemberConfig) => metaRank(side, m.unitId, newerIds),
        kicks: D.kicks,
        patience: D.patience,
        grow: D.grow,
        keepShare: D.keep / 100,
        roundMax: D.max,
        teams: [
          { title: "your team", team: atk },
          // teams found by earlier runs (generated teams of the same kind: from the box or from every unit)
          ...generatedStarts(st.available === "box", props.mode).map((g) => ({ title: GENERATED_START, team: g.team, kind: "generated" as const })),
          ...props.saved.filter((s) => !s.team.members.some((m) => m?.boss)).slice(0, 30).map((s) => ({ title: s.title || "saved team", team: s.team })),
        ],
        maxCc: atk.maxCc,
        maxRuns: D.maxRuns,
        seed,
        step: D.step,
        final: D.final,
        winRate: !props.assault,
        ...(props.assault ? { aim } : {}),
        fillerMaxRate: fillerRate / 100,
        ...(targetSet && !ctx ? { target: props.assault ? st.targetScore : st.targetPct / 100 } : {}),
        ...(gpp?.must || mustIds.length ? { must: [...(gpp?.must ? [gpp.must] : []), ...members.filter((m) => mustIds.includes(m.unitId) && m.unitId !== gpp?.must?.unitId)] } : {}),
      },
      // Grand Party special timing: a team played with every launch time, its battles cut into shares for the workers
      ...(props.gpSweepAt ? {
        makeSweep: (p: Pool): GenOptions["gpSweep"] => ({
          at: props.gpSweepAt!,
          run: async (t, n) => {
            const team = atk.leader ? { ...t, leader: atk.leader } : t;
            const recs = [...fixedRecs, ...t.members.filter((m): m is MemberConfig => !!m).map((m) => db.byId.get(m.unitId)!)];
            const k = Math.max(1, Math.min(8, Math.ceil(n / 40)));
            const parts = await Promise.all(Array.from({ length: k }, (_, i) => p.run({ atk: team, def, battles: n, seed, rules, vary: "all", start: i, step: k, units: recs, modeOpts: { ...modeOpts, gpSweep: { at: props.gpSweepAt! } } })));
            return parts.map((s) => s.gpSweep).reduce((a, b) => mergeSweeps(a, b))!;
          },
        }),
      } : {}),
      // `at`: a measurement shared from a search on another seed goes on with its own. Builds a little off (on by
      // default): battle i plays ROBUST_SLOTS[i % 9]'s setup, one job per slot, summed
      makeEvaluate: (p) => (teams, from, count, at) => Promise.all(teams.map(async (t) => {
        const team = atk.leader ? { ...t, leader: atk.leader } : t;
        if (!robust) {
          const s = await p.run({ atk: team, def, battles: from + count, seed: at ?? seed, rules, vary: "all", start: from, step: 1, units: recsOf(t), modeOpts });
          return fitOf(s);
        }
        const K = ROBUST_SLOTS.length;
        const parts = await Promise.all(Array.from({ length: K }, (_, k) => {
          const first = from + (((k - from) % K) + K) % K;
          if (first >= from + count) return undefined;
          const vt = robustTeams(db, team, def, k, undefined, partsArg);
          return p.run({ atk: vt.atk, def: vt.def, battles: from + count, seed: at ?? seed, rules, vary: "all", start: first, step: K, units: recsOf(vt.atk), modeOpts }).then(fitOf);
        }));
        return sumFits(parts.filter((x) => !!x));
      })),
    };
  };
  const go = (how: "fresh" | "resume", fullyBuilt = false) => afterAccuracyNote(() => {
    whatIfRef.current = fullyBuilt;
    if (!fullyBuilt && whatIf) setWhatIf(undefined);
    void startRun(prepare, how, props.mode, props.assault ? aim : undefined, st.randomSeed !== false);
  });
  /** Tapped on a found team: "I don't have it", "Must use", a build. The search then goes on with what still holds. */
  const [ask, setAsk] = useState<{ team: string; id: number }>();
  const [again, setAgain] = useState(0);
  const markAgain = (m: UnitMarks) => { setMarks(m); setAsk(undefined); setAgain((n) => n + 1); };
  useEffect(() => { if (again) go(hasSaved ? "resume" : "fresh"); }, [again]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The same search with the box fully built, keeping today's best to compare. */
  const goWhatIf = () => {
    const best = list[0];
    setWhatIf({ fit: best ? plainFit(best) : undefined, n: best?.n, team: best ? plainTeam(best.team) : undefined });
    go("fresh", true);
  };
  // the Full GP generation (user 2026-12-01): each unlocked team in turn, scored on the whole GP with the others as they
  // are; the panel shows match k's teams before each run, so the run reads the latest panel
  const latest = useRef({ prepare, props });
  latest.current = { prepare, props };
  const [fullStep, setFullStep] = useState<string>();
  const fullGp = async () => {
    // empty teams first (searched for their match alone: there's no whole GP to score yet), then the others
    const empty = props.gpParty?.yoursEmpty ?? [];
    const order = [0, 1, 2].filter((k) => !st.gpLocked?.[k]).sort((a, b) => Number(!!empty[b]) - Number(!!empty[a]));
    const passes = Math.max(1, Math.min(3, st.gpPasses ?? 1));
    const tick = () => new Promise((r) => setTimeout(r, 120));
    try {
      for (let pass = 0; pass < passes; pass++) {
        for (const k of order) {
          setFullStep(`Team ${k + 1}${passes > 1 ? ` (pass ${pass + 1} of ${passes})` : ""}`);
          latest.current.props.gpParty?.full?.onMatch(k);
          await tick();
          await startRun(latest.current.prepare, "fresh", props.mode, undefined, st.randomSeed !== false);
          const r = getRunState();
          if (r.ended === "stopped" || r.error) return;
          const best = r.results?.[0];
          if (best) {
            const P = latest.current.props;
            P.onUse(plainTeam(best.team), `Generated for match ${k + 1}`);
            P.gpParty?.full?.onPlan(k, best.team.gpLaunch ?? null);
            await tick();
          }
        }
      }
      latest.current.props.gpParty?.full?.onDone();
    } finally { setFullStep(undefined); }
  };

  const shownAim = run.aim ?? aim;
  const list = mine ? run.results ?? run.progress?.best ?? [] : [];
  // results saved by an earlier visit (or version) can show units whose full records aren't loaded yet: load them, then
  // draw again (their builds, needs and stats read the full record)
  const [, setDetails] = useState(0);
  const missing = [...new Set(list.flatMap((m) => m.team.members.filter((x) => x && !x.boss && !db.hasDetail(x.unitId)).map((x) => x!.unitId)))];
  const missingKey = missing.join(",");
  useEffect(() => { if (missing.length) void db.ensure(missing).then(() => setDetails((n) => n + 1), () => {}); }, [missingKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const variantKeys = useMemo(() => new Set(run.variantKeys), [run.variantKeys]);
  // the results by kind of team (genGroups.ts: user 2026-12-12), and one scale for their range bars
  const kindShare = SHARES.includes(st.kindShare ?? 0) ? st.kindShare! : SHARE_DEFAULT;
  const apart = kindShare >= 8;
  // what a result hangs on most (lab run 3, Rumble teams only): the opponent's parts to check first
  const showNeeds = props.mode === "rumble";
  const theirNeeds = useMemo(() => (showNeeds && list.length ? teamNeeds(db, props.def, "def") : []), [db, props.def, showNeeds, list.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const types = useMemo(() => groupTeams(list, kindShare).slice(0, kindShare >= 8 ? 20 : 8), [list, kindShare]);
  const [openTypes, setOpenTypes] = useState<Set<string>>(() => new Set());
  const scale = useMemo(() => {
    const rs = types.flatMap((g) => g.members).map((m) => certaintyOf(m, !props.assault));
    const lo = Math.min(...rs.map((r) => r.lo)), hi = Math.max(...rs.map((r) => r.hi));
    return rs.length ? { lo, hi: Math.max(hi, lo + 1e-6) } : { lo: 0, hi: 1 };
  }, [types, props.assault]);
  const fillerKeys = useMemo(() => new Set(run.fillerKeys), [run.fillerKeys]);
  // a win rate's 95% range never shows as 0 (at 0% or 100% the spread of so few battles is still ~1/n)
  const fmtFit = (m: Measured) => {
    if (props.assault) return `${Math.round(m.fit).toLocaleString()} ± ${Math.round(1.96 * m.se).toLocaleString()}`;
    const p = Math.min(1, Math.max(0, m.fit));
    return `${(p * 100).toFixed(1)}% ± ${(1.96 * Math.sqrt(Math.max(p * (1 - p), 1 / Math.max(1, m.n)) / Math.max(1, m.n)) * 100).toFixed(1)}%`;
  };
  const fmtVal = (v: number) => (props.assault ? Math.round(v).toLocaleString() : `${(v * 100).toFixed(1)}%`);
  /** A result's plain number: the win rate without the search's tie-break (Assault: its score). */
  function plainFit(m: Measured) { return props.assault || m.sq === undefined ? m.fit : m.sq / Math.max(1, m.n); }
  /** Assault: the same team under the three aims (and its average), so the steadiness / ceiling trade is visible. */
  const aimsOf = (m: Measured) => {
    if (!props.assault || !m.samples?.length) return undefined;
    const shown = [...new Set([...SURE_SHOWN, shownAim.sure])].sort((a, b) => b - a);
    return shown.map((v) => ({ v, score: quantileStats(m.samples!, aimQuantile({ tries: shownAim.tries, sure: v })).fit }));
  };
  const opponent = props.assault ? "boss team" : "opponent";
  const buildRules = [st.floor && `at least ${st.floor}`, st.lowStar && `5★: ${st.lowStar}`, st.lowStarF2p && `F2P 5★: ${st.lowStarF2p}`].filter(Boolean).join(" · ");
  const hasSaved = mine && run.saved && !running;

  const gp = props.gpParty;
  const gpAll = !!gp?.full && st.gpScope === "all";
  const locked = st.gpLocked ?? [false, false, false];
  const unlocked = [0, 1, 2].filter((k) => !locked[k]).length;
  const lockedEmpty = [0, 1, 2].filter((k) => locked[k] && gp?.yoursEmpty?.[k]);
  const gpAllBlock = !unlocked ? "Every team is locked: unlock one to generate it."
    : gp && !gp.theirsReady ? "Fill in their 3 teams first (pick each match in the Grand Party box; a hidden team needs a guess)."
      : lockedEmpty.length ? `Your team ${lockedEmpty.map((k) => k + 1).join(" and ")} is locked but empty.` : undefined;
  const gpOut = (gp?.others ?? []).filter((o) => !gpKeep.has(o.m.unitId)).length;
  const using = new Set(candidates);
  const leftOut = baseCandidates.filter((id) => !using.has(id)).length;
  const boxIds = new Set(box.map((m) => m.unitId));
  const fromBoxBuilds = box.length > 0 && st.boxBuilds !== "preset";
  /** Units in use that the box has no build of: the default build's, when builds come from the box. */
  const noBoxBuild = candidates.filter((id) => !boxIds.has(id)).length;
  const defaults = ticked.map((p) => p.label).join(" + ");
  const nOwn = Object.keys(marks.builds).length;
  const buildsSummary = [
    fromBoxBuilds ? (noBoxBuild ? `${props.boxName}, others ${defaults}` : props.boxName) : defaults,
    nOwn ? `${nOwn} with ${nOwn === 1 ? "its" : "their"} own` : "",
    included.length ? `${included.length} exact` : "",
    st.lowDeath ? "low-level death specials" : "",
    buildRules,
  ].filter(Boolean).join(" · ");
  const unitsSummary = [
    st.available === "box" ? props.boxName : "all units",
    `${LEVEL_NAMES[st.search].toLowerCase()} units`,
    `${total} to try`,
    mustIds.length ? `${mustIds.length} must use` : "",
    leftOut ? `${leftOut} left out` : "",
    st.supports ? "bench fillers" : "",
    st.previews && previewIds.length ? "preview units" : "",
  ].filter(Boolean).join(" · ");
  const stopSummary = [
    depthId === "custom" ? "Custom" : DEPTHS[depthId].label,
    timeFor(perRound, props.speed) ? `${timeFor(perRound, props.speed)} a round` : `up to ${perRound.toLocaleString()} battles a round`,
    targetSet ? (props.assault ? `stop at ${st.targetScore.toLocaleString()}` : `stop at ${st.targetPct}%`) : "",
  ].filter(Boolean).join(" · ");
  const gpSummary = gp ? [
    gpWhole ? "ranked by the whole GP" : "ranked by this match",
    gpOut ? `${gpOut} unit${gpOut === 1 ? "" : "s"} of your other teams left out` : "",
    props.gpSweepAt ? "best special time searched" : "",
  ].filter(Boolean).join(" · ") : "";

  return (
    <details className="card generator" open /* its own panel now (Battle | Win rate | Generator): open from the start */>
      <summary><h3>Team generator</h3><span className="muted small"> — finds the best team against the {opponent} above</span></summary>
      {props.warning && <p className="notice small warn-text" role="note">⚠ {props.warning}</p>}
      {gp && <GpGenDevNote />}
      {gp?.full && (
        <GenGpScope db={db} gp={gp} st={st} setSt={setSt} all={gpAll} speed={props.speed} />
      )}
      {gp && (
        <details className="gen-more gen-fold">
          <summary>Grand Party options <span className="muted small">{gpSummary}</span></summary>
          <div className="gen-group gen-more-body">
            {props.note && <p className="muted small">{props.note}</p>}
            {props.extra}
            <GenGpSection db={db} gp={gp} st={st} setSt={setSt} whole={gpWhole} ctx={gpCtx} />
          </div>
        </details>
      )}
      {!gp && props.note && <p className="muted small">{props.note}</p>}
      {!gp && props.extra}
      <details className="gen-more gen-fold gen-units-fold" open={unitsOpen} onToggle={(e) => { if (e.target === e.currentTarget) setUnitsOpen(e.currentTarget.open); }}>
        <summary>Which units <span className="muted small">{unitsSummary}</span></summary>
        <div className="gen-group gen-more-body">
        <UnitMarksPicker
          db={db} pool={baseCandidates} using={using} marks={marks} onMarks={setMarks} problem={mustWhy}
          box={st.available === "box" ? boxIds : undefined} previews={!!st.previews}
          start={<>
            <div className="ed-row um-base">
              <div className="seg" role="group" aria-label="The units to start with">
                <button className={st.available === "all" ? "on" : undefined} aria-pressed={st.available === "all"} title="Every unit in the game" onClick={() => setSt({ available: "all" })}>All units</button>
                <button className={st.available === "box" ? "on" : undefined} aria-pressed={st.available === "box"} disabled={!box.length && st.available !== "box"} title={box.length ? "Only the units in your box" : "Your box is empty"} onClick={() => setSt({ available: "box" })}>{props.boxName} ({box.length})</button>
              </div>
              <button className="link small" onClick={props.onEditBox} title="Open My Boxes: load your box from a video, change builds">{box.length ? "Edit box…" : "Add my box (optional)…"}</button>
            </div>
            <div className="ed-row" title="Of the available units, which ones the search tries">
              <div className="seg">
                {([
                  ["core", "The newest units, and the older ones that still see a lot of play: enough for most searches"],
                  ["wide", "Every unit with a chance: also every Rumble legend and Rumble rare recruit, and the bigger units of the last years. Best when you don't have many of the newest units"],
                  ["all", "Every unit with a Rumble special or ability"],
                ] as [UnitLevel, string][]).map(([k, title]) => (
                  <button key={k} className={st.search === k ? "on" : undefined} aria-pressed={st.search === k} onClick={() => setSt({ search: k })} title={title}>{LEVEL_NAMES[k]} ({inLevel[k].length.toLocaleString()})</button>
                ))}
              </div>
              {props.onTiers && <button className="link small" title="The units the site rates as useful, in tiers: which are used most in winning teams, what they're played with, and how hard they are to replace" onClick={props.onTiers}>Tier List</button>}
            </div>
            {db.all.some((u) => u.preview) && (
              <label className="check-row" title="The newest units. Their stats come from OPTC-DB and their Rumble kits were read from its text, before its full Rumble data for them is out, so teams with them are a best guess.">
                <input type="checkbox" checked={!!st.previews} onChange={(e) => setSt({ previews: e.target.checked })} />
                Include preview units ({previewIds.length}{st.available === "box" ? " in your box" : ""})
              </label>
            )}
            {st.available === "box" && st.search === "core" && inLevel.core.length < 40 && inLevel.wide.length > inLevel.core.length && (
              <p className="muted small gen-sub">Only {inLevel.core.length} of your box's units are in this pool. <button className="link small" onClick={() => setSt({ search: "wide" })}>Search the wider one</button></p>
            )}
          </>}
        />
        <label className="check-row" title={`Bench fillers: a bench place that rarely comes in can become a "?" filler, there for its HP${props.assault ? " (the life score)" : ""} and the team conditions it keeps (any unit with high HP that fits). Support recruits (cost-1 units with no Rumble special: Biblo, Fuga, Ronja...; ${supportIds.length} available) are among the fillers tried.`}>
          <input type="checkbox" checked={st.supports} onChange={(e) => setSt({ supports: e.target.checked })} />
          Also try support recruits and bench fillers
        </label>
        {st.supports && (
          <label className="ed-row gen-sub" title="A bench place whose unit comes in this often or less (in the runs that count) becomes a filler: any high-HP unit that keeps the team's conditions">
            <span>A bench place becomes a filler if it comes in ≤</span>
            <input type="number" className="num-input sm" min={0} max={100} step={5} value={fillerRate} onChange={(e) => setSt({ fillerRates: { ...st.fillerRates, [props.mode]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) } })} />%
          </label>
        )}
        </div>
      </details>
      <details className="gen-more gen-fold gen-built-fold" open={buildsOpen} onToggle={(e) => { if (e.target === e.currentTarget) setBuildsOpen(e.currentTarget.open); }}>
        <summary>How they're built <span className="muted small">{buildsSummary}</span></summary>
        <div className="gen-group gen-more-body">
        {box.length > 0 && (
          <div className="ed-row">
            <span>Take builds from</span>
            <div className="seg" role="group" aria-label="Take builds from">
              <button className={fromBoxBuilds ? "on" : undefined} aria-pressed={fromBoxBuilds} title="Units in your box use the builds saved there" onClick={() => setSt({ boxBuilds: "box" })}>{props.boxName}</button>
              <button className={fromBoxBuilds ? undefined : "on"} aria-pressed={!fromBoxBuilds} title="Every unit uses the default build, also those in your box" onClick={() => setSt({ boxBuilds: "preset" })}>A default build</button>
            </div>
          </div>
        )}
        {fromBoxBuilds && !noBoxBuild
          ? <p className="muted small gen-build-says">Every unit it may use has a build in your box.</p>
          : (
          <div className="ed-row gen-builds-row" title="Tick several to try each unit at each: the last ticked is its usual build, the others are tried in the improvement rounds for the units most likely to matter.">
            <span>{fromBoxBuilds ? `Units not in your box (${noBoxBuild.toLocaleString()})` : "Every unit at"}</span>
            <span className="gen-build-chips">
              {props.presets.map((p) => {
                const on = ticked.includes(p);
                return (
                  <label key={p.label} className={`gen-build-chip ${on ? "on" : ""}`}>
                    <input type="checkbox" checked={on} onChange={(e) => {
                      const cur = ticked.map((x) => x.label);
                      const next = e.target.checked ? [...cur, p.label] : cur.filter((x) => x !== p.label);
                      if (next.length) setSt({ buildsOn: props.presets.map((x) => x.label).filter((x) => next.includes(x)), preset: next.at(-1)! });
                    }} />
                    {p.label}
                  </label>
                );
              })}
            </span>
            {ticked.length === 1 && <p className="muted small gen-build-says"><PlainBuild p={ticked[0]!} /></p>}
            {ticked.length > 1 && <p className="muted small gen-build-says">Each unit is tried at {ticked.map((p) => p.label).join(" and ")}: rounds take up to about {ticked.length}× as long.</p>}
          </div>
        )}
        <div className="gen-own-builds"><SingleBuilds db={db} using={using} builds={marks.builds} presets={props.presets} onBuilds={(unitBuild) => setSt({ unitBuild })} /></div>
        <details className="gen-sub gen-build-rules" open={moreUnits} onToggle={(e) => { if (e.target === e.currentTarget) setMoreUnits(e.currentTarget.open); }}>
        <summary className="small">More build options <span className="muted">{[included.length ? `${included.length} exact` : "", st.lowDeath ? "low-level death specials" : "", buildRules].filter(Boolean).join(" · ") || "none"}</span></summary>
        <GenUnitLists
          db={db}
          maxCc={props.atk.maxCc}
          include={included}
          onInclude={(include) => setSt({ include })}
          defaultBuild={defaultBuild}
          presets={props.presets}
        />
        <label className="check-row" title={st.available === "box"
          ? "Units with a death special go down early on purpose. If your box has an extra copy of one at a lower level (or its 5★ form), that copy is tried too, with its own level and build."
          : "Units with a death special go down early on purpose: each is also tried at level 1 everything, with its Rumble special and ability maxed."}>
          <input type="checkbox" checked={st.lowDeath} onChange={(e) => setSt({ lowDeath: e.target.checked })} />
          Also try death-special units at low level<Term k="deathSpecial" />
        </label>
        <LowLevelLists
          db={db}
          on={st.lowDeath}
          box={st.available === "box"}
          exclude={st.lowExclude ?? []}
          include={st.lowInclude ?? []}
          tried={[...new Set(run.variantKeys.map((k) => parseFloat(k)))]}
          onExclude={(lowExclude) => setSt({ lowExclude })}
          onInclude={(lowInclude) => setSt({ lowInclude })}
        />
          <label className="ed-row" title="Raise every unit to at least this quick build, part by part (level, LLB, Limit Break, Rumble key, special / ability levels, potentials, sockets, cotton candy): nothing goes down. Builds set under Also use and the low-level death-special copies stay as they are.">
            <span>Every unit at least</span>
            <select value={st.floor ?? ""} onChange={(e) => setSt({ floor: e.target.value })}>
              <option value="">— as it is —</option>
              {props.presets.map((p, i) => <option key={i} value={p.label}>{p.label}</option>)}
            </select>
          </label>
          <label className="ed-row" title="Units of 5★ and below in their final form (a 5★ that evolves to 6★ doesn't count) use this quick build. A box unit whose build is known is only raised where it's below it, part by part: a maxed box unit stays maxed">
            <span>5★ and below</span>
            <select value={st.lowStar ?? ""} onChange={(e) => setSt({ lowStar: e.target.value })}>
              <option value="">— as usual —</option>
              {props.presets.map((p, i) => <option key={i} value={p.label}>{p.label}</option>)}
            </select>
          </label>
          <label className="ed-row" title="Free-to-play units of 5★ and below in their final form (farmed: Co-op, Pirate King Adventures, raids, story...) use this quick build instead of the one above. A box unit whose build is known is only raised where it's below it, part by part: a maxed box unit stays maxed">
            <span>Free-to-play 5★ and below</span>
            <select value={st.lowStarF2p ?? ""} onChange={(e) => setSt({ lowStarF2p: e.target.value })}>
              <option value="">— like 5★ and below —</option>
              {props.presets.map((p, i) => <option key={i} value={p.label}>{p.label}</option>)}
            </select>
          </label>
        </details>
        </div>
      </details>
      {props.assault && (
        <details className="gen-more gen-fold" open>
          <summary>What to aim for <span className="muted small">{aimText(aim)}</span></summary>
          <div className="gen-group gen-more-body">
          <div className="gen-aim-line">
            <span>Rank teams by the score I reach at least once in</span>
            <input type="number" className="num-input sm" min={1} max={100} value={st.tries ?? 1} title="The matches you'll play against this boss team, keeping your best score" onChange={(e) => setSt({ tries: Math.max(1, Math.min(100, Math.round(Number(e.target.value) || 1))) })} />
            <span>{aim.tries === 1 ? "match" : "matches"},</span>
            <input type="range" min={5} max={95} step={5} value={Math.round(aim.sure * 100)} title="How often: high = a steady team (rarely falls short), low = a high ceiling (can score more, often doesn't)" onChange={(e) => setSt({ sure: Number(e.target.value) / 100 })} />
            <b className="gen-aim-pct">{pctOf(aim.sure)}</b>
            <span>of the time.</span>
          </div>
          <div className="gen-aim-line muted small">
            <span>Matches:</span>
            {TRIES.map((t) => <button key={t} className={`small-btn ${aim.tries === t ? "on" : ""}`} onClick={() => setSt({ tries: t })}>{t}</button>)}
            <span className="gen-aim-sep">How often:</span>
            {[[0.9, "steady"], [0.5, "even odds"], [0.2, "high ceiling"]].map(([v, l]) => <button key={v} className={`small-btn ${aim.sure === v ? "on" : ""}`} onClick={() => setSt({ sure: v as number })}>{pctOf(v as number)} {l}</button>)}
          </div>
          <p className="muted small gen-aim">
            The same as the score a single match beats {pctOf(oneMatch(aim))} of the time: more matches or a lower % aim higher, a higher % picks a steadier team.
          </p>
          </div>
        </details>
      )}
      <p className="gen-optional">Fine as they are; change them if you like:</p>
      <details className="gen-more gen-fold">
        <summary>Search depth <span className="muted small">{stopSummary}</span></summary>
        <div className="gen-group gen-more-body">
        <div className="ed-row gen-depth-row" title="How long and how carefully it searches: each depth is the numbers below">
          <span>Depth</span>
          <div className="seg">
            {(Object.keys(DEPTHS) as (keyof typeof DEPTHS)[]).map((id) => (
              <button key={id} className={depthId === id ? "on" : undefined} title={DEPTHS[id].hint} onClick={() => setSt({ depth: id })}>{DEPTHS[id].label}</button>
            ))}
            <button className={depthId === "custom" ? "on" : undefined} title="Your own numbers (change any number below)" onClick={() => setSt({ depth: "custom", custom: { ...D, ...st.custom } })}>Custom</button>
          </div>
        </div>
        <p className="muted small gen-depth-text">{describeDepth(D, props.assault)}</p>
        <div className="gen-depth-nums">
          <label title="Battles each team plays in a round's first step: more is steadier, slower"><span>First step</span><input type="number" className="num-input sm" min={6} step={6} value={D.step} onChange={(e) => setNum("step", Number(e.target.value))} /><small>battles each</small></label>
          <label title="After each step the teams still in play this many times as many battles"><span>Then ×</span><input type="number" className="num-input sm" min={1.5} max={10} step={0.5} value={D.grow} onChange={(e) => setNum("grow", Number(e.target.value))} /><small>battles per step</small></label>
          <label title="At most this share of the teams goes on after each step. Teams clearly behind the leader drop out anyway; teams at or above your target stay."><span>Keep</span><input type="number" className="num-input sm" min={5} max={90} step={5} value={D.keep} onChange={(e) => setNum("keep", Number(e.target.value))} /><small>% each step</small></label>
          <label title="The most battles a team plays in one round"><span>Up to</span><input type="number" className="num-input sm" min={D.step} step={100} value={D.max} onChange={(e) => setNum("max", Number(e.target.value))} /><small>battles per team</small></label>
          <label title="Battles of the final check of the best teams (and of a team that reaches your target). Past ~500 a win rate hardly changes: builds a little off move it far more."><span>Final check</span><input type="number" className="num-input sm" min={50} step={100} value={D.final} onChange={(e) => setNum("final", Number(e.target.value))} /><small>battles</small></label>
          <label title="After the first result it tries bigger changes from the best teams and improves again. It stops after this many such rounds in a row find nothing better (0: stop at the first result; empty: never)."><span>Stop after</span><input type="number" className="num-input sm" min={0} value={Number.isFinite(D.patience) ? D.patience : ""} placeholder="∞" onChange={(e) => setNum("patience", e.target.value === "" ? Infinity : Number(e.target.value))} /><small>rounds with nothing better</small></label>
          <label title="The most rounds of bigger changes (empty: no limit)"><span>At most</span><input type="number" className="num-input sm" min={0} value={Number.isFinite(D.kicks) ? D.kicks : ""} placeholder="∞" onChange={(e) => setNum("kicks", e.target.value === "" ? Infinity : Number(e.target.value))} /><small>rounds of bigger changes</small></label>
          <label title="The most battles a team ever plays against the same setup (the same units, builds, opponent and rules), over every round, search and seed. Past it the result is known: it's reused, and the time goes to new teams."><span>Max runs</span><input type="number" className="num-input" min={100} step={500} value={D.maxRuns} onChange={(e) => setNum("maxRuns", Math.max(100, Math.round(Number(e.target.value) || DEPTHS.normal.maxRuns)))} /><small>per battle setup</small></label>
        </div>
        <p className="muted small">A round of single changes (~{roundTeams.toLocaleString()} teams) plays at most {perRound.toLocaleString()} battles{timeFor(perRound, props.speed) ? `, ${timeFor(perRound, props.speed)} on this device` : ""}. Easy opponents end sooner: a team that wins every battle, or reaches your target, ends the search.</p>
        <label className="check-row gen-target" title={`Stop as soon as a team reaches this, checked on the final check's ${D.final} battles. Teams at or above it stay in every round${gpWhole ? ". Not used when teams are ranked by the whole GP" : ""}`}>
          <input type="checkbox" checked={targetOn} onChange={(e) => setSt(props.assault ? { targetOnAssault: e.target.checked } : { targetOn: e.target.checked })} />
          <span>Stop once a team reaches</span>
          {props.assault
            ? <input type="number" className="num-input" min={0} step={1_000_000} value={st.targetScore} disabled={!targetOn} onChange={(e) => setSt({ targetScore: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
            : <><input type="number" className="num-input sm" min={1} max={100} value={st.targetPct} disabled={!targetOn} onChange={(e) => setSt({ targetPct: Math.max(1, Math.min(100, Number(e.target.value) || 90)) })} /><span>% win rate</span></>}
          {props.assault && <span className="muted small">(score, ranked as above)</span>}
        </label>
        </div>
      </details>
      <details className="gen-more gen-fold gen-builds">
        <summary>Build differences <span className="muted small">{gridSummary(grid, props.assault)}{varyAtk.length + varyDef.length ? " · steady teams" : ""}</span></summary>
        <div className="gen-group gen-more-body">
          <p className="muted small gen-builds-intro" title={`Vary: every team plays a third of its battles with the builds as entered and the rest with the varied parts changed (six seeded mixes: four near what's entered, two anywhere in range), so a team that only wins with the exact builds ranks lower than one that holds up${props.gpSweepAt ? " (not with the GP special timing search)" : ""}. After each final check, the top 3 teams play 6 more sets of 200 battles with changed builds; the range shows next to each team (green steady, yellow falls a bit, red falls a lot). Builds a little off can move win rates far more than the battles' own luck. The Rumble special and ability levels always stay as entered.`}>
            For each part: <b>Max</b> holds it at its maximum, <b>As entered</b> keeps it as the team has it, <b>Vary</b> changes it in about two thirds of the battles: usually near what's entered (a step or two, now and then more), sometimes anywhere in its range.
          </p>
          <table className="gen-build-grid small">
            <thead>
              <tr><th></th>{gridSides.map((side) => (
                <th key={side}>
                  {side === "atk" ? "Your team" : "Opponent"}
                  <span className="gen-grid-quick">
                    <button className="link small" onClick={() => setColumn(side, "entered")} title="Every part as entered">all as entered</button>
                    <button className="link small" onClick={() => setColumn(side, "max")} title="Every part at max">all max</button>
                  </span>
                </th>
              ))}</tr>
            </thead>
            <tbody>
              {GRID_PARTS.map((p) => {
                const top = props.mode !== "rumble" || !LOSS_OF[p] ? [] : partLeaders("atk", LOSS_OF[p]!).filter((x) => db.byId.has(x.id));
                const matters = top.length ? ` ${p === "potentials" ? "All at level 1" : "None at all"} costs the most on ${top.map((x) => `${shortUnit(db, x.id)} (${x.loss.toFixed(0)} points)`).join(", ")}.` : "";
                const help = `${GRID_NAMES[p]}. Vary: ${GRID_HELP[p].vary}, at random on each unit: usually near what's entered, sometimes anywhere. Max: ${GRID_HELP[p].max}.${PART_EFFECT[p] ? ` A step off on its own, it moved win rates by ${PART_EFFECT[p]!.toFixed(1)} points on average.` : ""}${matters}${(EXTRA_PARTS as readonly string[]).includes(p) ? " Players usually enter this, so varying it tests builds the opponent likely doesn't have." : ""}`;
                return (
                  <tr key={p}>
                    <th scope="row" title={help}>{GRID_NAMES[p]}{PART_EFFECT[p] ? <span className="muted"> ±{PART_EFFECT[p]!.toFixed(1)}</span> : null}</th>
                    {gridSides.map((side) => {
                      const c = grid[side][p] ?? "entered";
                      return (
                        <td key={side}>
                          <span className="seg" role="radiogroup" aria-label={`${GRID_NAMES[p]}, ${side === "atk" ? "your team" : "opponent"}`}>
                            {(["max", "entered", "vary"] as const).map((x) => (
                              <button key={x} role="radio" aria-checked={c === x} className={c === x ? "on" : undefined} onClick={() => setCell(side, p, x)}>{x === "max" ? "Max" : x === "entered" ? "As entered" : "Vary"}</button>
                            ))}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted small">{props.assault ? "The bosses keep the stats the game gives them (or the ones you built), so only your team's column is here. " : ""}Units with stats you typed in, and parts marked confirmed, always stay as entered (so do{props.assault ? "" : " bosses,"} bench fillers and level-1 copies).</p>
          {[...varyAtk, ...varyDef].some((p) => (EXTRA_PARTS as readonly string[]).includes(p)) && (
            <p className="warn-text small" role="note">
              ⚠ {[...new Set([...varyAtk, ...varyDef])].filter((p) => (EXTRA_PARTS as readonly string[]).includes(p)).map((p) => GRID_NAMES[p]).join(", ")} vary: players usually enter these, so varying them tests builds the opponent likely doesn't have. Win rates spread more and steady teams get harder to find.
            </p>
          )}
        </div>
      </details>
      <details className="gen-more gen-fold">
        <summary>Advanced <span className="muted small">{st.randomSeed === false ? "the app's seed" : "new battles each search"}</span></summary>
        <div className="gen-group gen-more-body">
          <label className="check-row" title="Each new search plays new random battles (Resume goes on with its own). Off: every search uses the app's seed, so the same search finds the same teams.">
            <input type="checkbox" checked={st.randomSeed !== false} onChange={(e) => setSt({ randomSeed: e.target.checked })} />
            New random battles for each search
          </label>
        </div>
      </details>
      {illegalNames.length > 0 && (
        <div className="warn-box small gen-illegal" role="note">
          <b>Generator using units with special customizations</b>{" "}
          <span className="muted" title="Units with special customizations (Extra customizability) cost 0 or their custom cost and skip the family rule, so its teams can go over the cost limit">({illegalNames.slice(0, 3).join(", ")}{illegalNames.length > 3 ? ` +${illegalNames.length - 3} more` : ""})</span>
          <label className="check-row" title="Count these units' real cost, so every team fits the game's 300 cost limit">
            <input type="checkbox" checked={!!st.enforceCost} onChange={(e) => setSt({ enforceCost: e.target.checked })} />
            Enforce cost limits?
          </label>
        </div>
      )}
      <div className="row-btns gen-actions">
        {running
          ? <button className="danger-btn big" onClick={stopRun} disabled={run.stopping}>{run.stopping ? "Pausing…" : fullStep ? "Stop" : "Pause"}</button>
          : gpAll
            ? <button className="primary big" disabled={!!gpAllBlock || total < 1} onClick={() => afterAccuracyNote(() => void fullGp())}
                title={gpAllBlock ?? "Search each unlocked team in turn (scored on the whole GP), then run the GP"}>
                ▶ Generate {unlocked === 3 ? "all 3 teams" : `the ${unlocked} unlocked team${unlocked === 1 ? "" : "s"}`}
              </button>
            : hasSaved
              ? <>
                  <button className="primary big" disabled={total < 1 || !!mustWhy} onClick={() => go("resume")} title="Go on from where it stopped. What you changed since (opponent, rules, units, builds) is measured anew; what still holds is reused.">▶ Resume search</button>
                  <button onClick={() => go("fresh")} disabled={total < 1 || !!mustWhy} title="Forget the search so far and start over">Restart search</button>
                  <button className="link small" onClick={() => void forgetSearch(props.mode)} title="Forget the saved search">Clear</button>
                </>
              : <button className="primary big" disabled={total < 1 || !!mustWhy} title={mustWhy ? `Must use: ${mustWhy}` : undefined} onClick={() => go("fresh")}>▶ Find the best team{gp ? ` for match ${gp.match + 1}` : ""} ({total} units)</button>}
        {fullStep && <span className="gen-full-step">Working on {fullStep}…</span>}
        {!gpAll && hasSaved && run.savedAt && <span className="muted small">Saved {ago(run.savedAt)}</span>}
        {gpAll && gpAllBlock && <span className="small warn-text">{gpAllBlock}</span>}
        {props.rulesInfo && <span className="muted small gen-rules" title={props.rulesInfo.title}>Rules: <b>{props.rulesInfo.label}</b></span>}
        <GenHow mode={props.mode} />
      </div>
      {total < 1 && <p className="small warn-text">No units left to try: bring some back under Which units.</p>}
      {mine && (running || run.progress || run.prep) && (
        <GenProgressView
          db={db} progress={run.progress} history={run.history} running={running || !!run.prep} stopping={run.stopping} prep={run.prep} ended={run.ended}
          battlesBefore={run.battlesBefore} fmt={fmtVal} fmtFit={fmtFit} assault={props.assault} variantKeys={variantKeys} fillerKeys={fillerKeys} fillerPool={run.fillerPool} fillerMaxRate={run.fillerMaxRate} maxCc={props.atk.maxCc} resumeNote={run.resumeNote}
        />
      )}
      {mine && run.error && <p className="error">{run.error}</p>}
      {mine && whatIf && (
        <div className="gen-whatif small">
          <b>What if your box were fully built?</b> {running ? "Searching with every box unit at its full build…" : "These teams use your box units at their full build, not your real builds."}
          {whatIf.fit !== undefined && <> Your best team with your builds: <b>{fmtVal(whatIf.fit)}</b>{list[0] && !running && <> · fully built: <b>{fmtVal(plainFit(list[0]))}</b></>}.</>}
          {!running && list[0] && (
            <InvestNeeds db={db} needs={list[0].team.members.filter((m): m is MemberConfig => !!m && canInvest(m) && boxMain.has(m.unitId)).map((m) => ({ unitId: m.unitId, parts: buildDiff(db.byId.get(m.unitId)!, boxMain.get(m.unitId)!, m, props.atk.maxCc) }))} />
          )}
          {!running && list[0] && props.onInvest && (
            <button className="small-btn" onClick={() => checkInvest({ ...plainTeam(list[0]!.team), members: list[0]!.team.members.map((m) => (m && boxMain.get(m.unitId)) ?? m) }, "the fully built box's best team (at your builds)")} title="This team with your real builds in the Investment Test: which of its steps matter most">Check investments</button>
          )}
          {!running && <button className="small-btn" onClick={() => go("fresh")} title="Search again with your box builds as they are">Back to my builds</button>}
        </div>
      )}
      {mine && !running && !whatIf && st.available === "box" && list.length > 0 && props.mode !== "gp" && (
        <p className="small gen-whatif-ask">
          <button className="small-btn" onClick={goWhatIf} title="Runs the same search again with every unit of your box fully built (LLB 5, Rumble key, Limit Break expansion, CC, potentials & skills maxed), then lists what the best team would need">What if my box were fully built?</button>
          <span className="muted"> Shows which teams better builds would open up, and what they'd take.</span>
        </p>
      )}
      {list.length > 0 && !running && <p className="small">Don't have one of these units? Tap it to search again without it.</p>}
      {list.length > 0 && (
        <p className="muted small gen-stable-note">
          {list.some((m) => m.stability) ? "The range next to Use: the result with slightly changed builds (green: steady, yellow: falls a bit, red: falls a lot). " : ""}
          A team may only win because of its exact builds, so check them on both sides.
          {theirNeeds.length > 0 && <> On the opponent's team, look at these first: <Needs db={db} needs={theirNeeds} /></>}
        </p>
      )}
      {list.length > 1 && (
        <div className="gen-share small" title="How many units two teams must share to be listed as one kind. A lower number puts more teams together, so the kinds differ more. Only changes how the results are listed, not the search.">
          <span>Group teams that share</span>
          <div className="seg" role="group" aria-label="Units teams share to be one kind">
            {SHARES.map((n) => <button key={n} className={kindShare === n ? "on" : undefined} aria-pressed={kindShare === n} onClick={() => setSt({ kindShare: n })}>{n}</button>)}
          </div>
          <span className="muted">{apart ? `units: every team on its own, the ${types.length} best` : `of 8 units: ${types.length} kind${types.length === 1 ? "" : "s"}`}</span>
        </div>
      )}
      {list.length > 0 && (
        <div className={`gen-types${apart ? " apart" : ""}`}>
          {types.map((g, gi) => {
            const open = openTypes.has(g.lead.key) || types.length === 1;
            const shown = open ? g.members : [g.lead];
            const nameOf = (id: number) => db.byId.get(id)?.name.split(" - ")[0] ?? `#${id}`;
            const core = coreUnits(g).slice(0, 3).map(nameOf);
            const shape = kindShape(g, kindShare);
            const leadIds = unitIds(g.lead.team);
            return (
              <section key={g.lead.key} className="gen-type">
                {types.length > 1 && !apart && (
                  <div className="gen-type-head small">
                    <b>{gi === 0 ? "Best kind of team" : `Kind ${gi + 1}`}</b>
                    {shape.some((id) => id != null) && (
                      <span className="kind-shape" title={`Built on ${shape.filter((id): id is number => id != null).map(nameOf).join(", ")}, at the places they hold most often; ? = a place the similar teams fill differently`}>
                        {shape.map((id, i) => {
                          const r = id == null ? undefined : db.byId.get(id);
                          return <span key={i} className={i === 5 ? "kind-slot bench-start" : "kind-slot"}>{r ? <UnitThumb id={r.id} size={24} colorClass={colorClass(r)} /> : <span className="kind-any">?</span>}</span>;
                        })}
                      </span>
                    )}
                    {shape.every((id) => id == null) && core.length > 0 && <span className="muted"> · built on {core.join(", ")}</span>}
                    {g.members.length > 1 && (
                      <button className="link small" onClick={() => setOpenTypes((o) => { const n = new Set(o); if (n.has(g.lead.key)) n.delete(g.lead.key); else n.add(g.lead.key); return n; })}>
                        {open ? "hide the similar teams" : `+ ${g.members.length - 1} similar team${g.members.length === 2 ? "" : "s"}`}
                      </button>
                    )}
                  </div>
                )}
                <ol className="gen-results">
                  {shown.map((m) => {
                    const alts = aimsOf(m);
                    const origin = m.origin.split("; ");
                    const mark = m === g.lead ? undefined : new Set([...unitIds(m.team)].filter((id) => !leadIds.has(id)));
                    return (
                      <li key={m.key} className={m === g.lead ? undefined : "gen-variant"}>
                        <span className="gen-fit" title={`${m.n} battles, 95% range. ${props.assault ? `Ranked by ${aimText(shownAim)}.` : "Win rate."}${run.robust ? " Builds a little off in two thirds of the battles." : ""}`}>{fmtFit(m)}<small className="muted"> · {m.n}</small></span>
                        <RangeBar m={m} winRate={!props.assault} scale={scale} fmt={fmtVal} />
                        <GenTeam db={db} m={m} mark={mark} variantKeys={variantKeys} fillerKeys={fillerKeys} fillerPool={run.fillerPool} fillerMaxRate={run.fillerMaxRate} maxCc={props.atk.maxCc} assault={props.assault}
                          onUnit={running ? undefined : (id) => setAsk(ask?.team === m.key && ask.id === id ? undefined : { team: m.key, id })} />
                        {ask?.team === m.key && !running && (
                          <span className="gen-unit-ask small">
                            <b>{nameOf(ask.id)}</b>
                            <button className="small-btn" onClick={() => markAgain(applyBrush({ ...marks, exclude: marks.exclude.filter((x) => x !== ask.id) }, ask.id, { kind: "no" }))}>I don't have it: search again</button>
                            {!marks.must.includes(ask.id) && <button className="small-btn" onClick={() => markAgain(applyBrush(marks, ask.id, { kind: "must" }))}>Must use it: search again</button>}
                            <span className="muted">or search with it at</span>
                            {props.presets.map((p) => <button key={p.label} className="small-btn" title={presetTitle(p)} onClick={() => markAgain({ ...marks, builds: { ...marks.builds, [ask.id]: p.label } })}>{p.label}</button>)}
                            <button className="link small" onClick={() => setAsk(undefined)}>Close</button>
                          </span>
                        )}
                        <span className="gen-origin muted small" title={m.origin}>{origin.slice(-1)[0]}{origin.length > 1 ? ` (from ${origin[0]})` : ""}</span>
                        {m.stability && <StableChip m={m} assault={props.assault} />}
                        <button className="small-btn" onClick={() => props.onUse(plainTeam(m.team), `Generated: ${origin[0]}`)}>Use</button>
                        <button className="small-btn" title="Save to Saved teams, with the opponent it was tested against" onClick={() => props.onSave(plainTeam(m.team), `Generated vs ${props.def.meta?.title ?? "opponent"}`, props.def)}>Save</button>
                        {m.timing && <GpTimingLine s={m.timing} at={m.team.gpLaunch} />}
                        {showNeeds && <NeedsLine db={db} needs={teamNeeds(db, m.team, "atk")} />}
                        {gi === 0 && m === g.lead && !running && !whatIf && props.mode !== "gp" && props.onInvest && (
                          <button className="small-btn" onClick={() => checkInvest(plainTeam(m.team), "the team generator's best team")} title="Which of this team's units are worth building further against this opponent (opens the Investment Test)">Check investments</button>
                        )}
                        {alts && (
                          <span className="gen-alts muted small" title={`The score this team reaches at least once in ${matches(shownAim.tries)}, at each chance, and its average for one match`}>
                            <span>In {matches(shownAim.tries)}:</span>
                            {alts.map((x) => <span key={x.v} className={x.v === shownAim.sure ? "on" : undefined}>{pctOf(x.v)} of the time ≥ {fmtVal(x.score)}</span>)}
                            <span>· one match on average {fmtVal(m.mean ?? 0)}</span>
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </section>
            );
          })}
        </div>
      )}
    </details>
  );
}

/** A quick build in plain words, under the build choice. */
function PlainBuild({ p }: { p: PresetDef }) {
  if (p.useAdvanced && p.advanced) return <>Your own quick build (Global Site Settings).</>;
  return (
    <>
      Level {p.level}, {p.maxSkills ? "special and ability maxed" : "special and ability at level 1"}
      , {p.lb === "none" ? "no Limit Break" : p.lb === "expanded" ? "the whole Limit Break" : "Limit Break done"}<Term k="limitBreak" />
      , {p.rumbleKey ? "a Rumble key" : "no Rumble key"}<Term k="rumbleKey" />
      , {p.cc === "none" ? "no cotton candy" : "max cotton candy"}<Term k="cc" />
    </>
  );
}

/** The steady-teams parts that lab run 3 measured per unit (src/engine/partLoss.ts). */
const LOSS_OF: Partial<Record<ShiftPart, LossPart>> = { potentials: "potentials", lb: "lb", cc: "cc", llb: "llb", key: "key" };
const shortUnit = (db: UnitDb, id: number) => db.byId.get(id)?.name.split(" - ")[0] ?? `#${id}`;

/** "Gunko Rumble key −10": the parts a team's result depends on most. */
function Needs(props: { db: UnitDb; needs: TeamNeed[] }) {
  return <>{props.needs.map((n, i) => <span key={`${n.id}${n.part}`}>{i ? " · " : ""}{shortUnit(props.db, n.id)} {LOSS_NAME[n.part]} <b>−{n.loss.toFixed(0)}</b></span>)}</>;
}
function NeedsLine(props: { db: UnitDb; needs: TeamNeed[] }) {
  if (!props.needs.length) return null;
  return (
    <span className="gen-needs muted small" title="About how many points of win rate strong teams lose without it: no Rumble key, level 99 (no LLB), or the special 3 levels lower. This team may differ.">
      Depends most on: <Needs db={props.db} needs={props.needs} />
    </span>
  );
}

/** A result's stability check (src/engine/genStable.ts): its range, colored by how far it falls. */
function StableChip(props: { m: Measured; assault: boolean }) {
  const t = stabilityText(props.m.stability!, props.assault);
  return <span className={`gen-stable-chip small fall-${t.level}`} title={t.title}>{t.short}</span>;
}

/**
 * Under "Also try death-special units at low level" (user, 2026-12-01): units left out of those low-level tries (while
 * the option is on; the last search's low-level units can be left out with one tap), and units also tried at low level
 * (any unit, option on or off).
 */
function LowLevelLists(props: {
  db: UnitDb; on: boolean; box: boolean; exclude: number[]; include: number[]; tried: number[];
  onExclude: (x: number[]) => void; onInclude: (x: number[]) => void;
}) {
  const { db } = props;
  const [adding, setAdding] = useState<"exclude" | "include">();
  const exRef = useRef<HTMLButtonElement>(null);
  const inRef = useRef<HTMLButtonElement>(null);
  const thumb = (id: number) => { const r = db.byId.get(id); return r ? <UnitThumb id={r.id} size={28} colorClass={colorClass(r)} /> : null; };
  const chips = (ids: number[], title: (n: string) => string, onRemove: (id: number) => void) => ids.map((id) => (
    <span key={id} className="gen-chip" title={title(db.byId.get(id)?.name ?? String(id))}>{thumb(id)}<button className="slot-x" title="Remove" onClick={() => onRemove(id)}>×</button></span>
  ));
  const suggest = props.on ? props.tried.filter((id) => !props.exclude.includes(id) && !props.include.includes(id)) : [];
  return (
    <div className="gen-lists gen-sub">
      {props.on && (
        <div className="ed-row" title="Death-special units NOT also tried at low level (they're still used at their usual build)">
          <span>Not at low level</span>
          <span className="gen-chips">
            {chips(props.exclude, (n) => `${n}: not tried at low level`, (id) => props.onExclude(props.exclude.filter((x) => x !== id)))}
            <button ref={exRef} className="small-btn" onClick={() => setAdding("exclude")}>+ Unit</button>
          </span>
        </div>
      )}
      {suggest.length > 0 && (
        <div className="ed-row" title="The last search tried these at low level: tap one to leave it out">
          <span className="muted">Last search</span>
          <span className="gen-chips">
            {suggest.map((id) => <button key={id} className="gen-chip-btn" title={`${db.byId.get(id)?.name}: leave it out of the low-level tries`} onClick={() => props.onExclude([...props.exclude, id])}>{thumb(id)}<small>−</small></button>)}
          </span>
        </div>
      )}
      <div className="ed-row" title={props.box ? "Also tried at low level: your box's lowest extra copy (or its 5★ form), else level 1" : "Also tried at level 1 with its Rumble special and ability maxed"}>
        <span>Also try at low level</span>
        <span className="gen-chips">
          {chips(props.include, (n) => `${n}: also tried at low level`, (id) => props.onInclude(props.include.filter((x) => x !== id)))}
          <button ref={inRef} className="small-btn" onClick={() => setAdding("include")}>+ Unit</button>
        </span>
      </div>
      {adding && (
        <FloatingPop anchor={adding === "exclude" ? exRef : inRef} offset={34}>
          <UnitSearch db={db} autoFocus onCancel={() => setAdding(undefined)} onPick={(u) => {
            setAdding(undefined);
            if (adding === "exclude") { if (!props.exclude.includes(u.id)) props.onExclude([...props.exclude, u.id]); }
            else { if (!props.include.includes(u.id)) props.onInclude([...props.include, u.id]); props.onExclude(props.exclude.filter((x) => x !== u.id)); }
          }} />
        </FloatingPop>
      )}
    </div>
  );
}

/**
 * Units to use whatever the filters say, each with a build set here: instead of the unit's usual build, or as one more
 * build of it to try. (Units to leave out: the unit picker, src/ui/UnitMarks.tsx.)
 */
function GenUnitLists(props: {
  db: UnitDb; maxCc?: TeamConfig["maxCc"]; include: { m: MemberConfig; mode: "replace" | "extra" }[];
  onInclude: (x: { m: MemberConfig; mode: "replace" | "extra" }[]) => void; defaultBuild?: PresetDef;
  presets: PresetDef[];
}) {
  const { db } = props;
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number>();
  const [, setLoaded] = useState(0);
  const inRef = useRef<HTMLButtonElement>(null);
  const thumb = (id: number) => { const r = db.byId.get(id); return r ? <UnitThumb id={r.id} size={28} colorClass={colorClass(r)} /> : null; };
  const ed = editing != null ? props.include[editing] : undefined;
  const edRec = ed ? db.byId.get(ed.m.unitId) : undefined;
  const setEd = (patch: Partial<{ m: MemberConfig; mode: "replace" | "extra" }>) => props.onInclude(props.include.map((x, i) => (i === editing ? { ...x, ...patch } : x)));
  return (
    <div className="gen-lists">
      <div className="ed-row" title="These units are tried whatever the filters say, with the exact build set here (click one to change it)">
        <span>Also try, with an exact build</span>
        <span className="gen-chips">
          {props.include.map((x, i) => (
            <span key={`${x.m.unitId}-${i}`} className={`gen-chip ${editing === i ? "on" : ""}`} title={`${db.byId.get(x.m.unitId)?.name}: ${x.mode === "replace" ? "this build instead of its usual one" : "this build as one more to try"}. Click to change it.`}>
              <button className="gen-chip-btn" onClick={() => { setEditing(editing === i ? undefined : i); void db.ensure([x.m.unitId]).then(() => setLoaded((n) => n + 1)); }}>
                {thumb(x.m.unitId)}<small>{x.m.level != null ? `Lv ${x.m.level}` : ""}{x.mode === "extra" ? " +" : ""}</small>
              </button>
              <button className="slot-x" title="Remove" onClick={() => { props.onInclude(props.include.filter((_, j) => j !== i)); setEditing(undefined); }}>×</button>
            </span>
          ))}
          <button ref={inRef} className="small-btn" onClick={() => setAdding(true)}>+ Unit</button>
        </span>
      </div>
      {adding && (
        <FloatingPop anchor={inRef} offset={34}>
          <UnitSearch
            db={db}
            autoFocus
            onCancel={() => setAdding(false)}
            onPick={(u) => {
              setAdding(false);
              void withDefaultBuild(db, u.id, props.defaultBuild).then((m) => { props.onInclude([...props.include, { m, mode: "replace" }]); setEditing(props.include.length); });
            }}
          />
        </FloatingPop>
      )}
      {ed && edRec && (
        <div className="gen-include-edit">
          <div className="row-btns small">
            <b>{edRec.name}</b>
            <label><input type="radio" checked={ed.mode === "replace"} onChange={() => setEd({ mode: "replace" })} /> use this build (instead of its usual one)</label>
            <label><input type="radio" checked={ed.mode === "extra"} onChange={() => setEd({ mode: "extra" })} /> also try this build</label>
            <label title="Set the whole build from a quick build preset, then change what you like below">
              Quick build{" "}
              <select value="" onChange={(e) => { const pr = props.presets.find((x) => x.label === e.target.value); if (pr) setEd({ m: applyPreset(edRec, { unitId: edRec.id }, pr) }); }}>
                <option value="">pick…</option>
                {props.presets.map((pr) => <option key={pr.label} value={pr.label}>{pr.label}</option>)}
              </select>
            </label>
            <button className="link small" onClick={() => setEditing(undefined)}>Done</button>
          </div>
          {db.hasDetail(edRec.id)
            ? <UnitSettings db={db} unit={edRec} member={ed.m} team={{ members: [], ...(props.maxCc ? { maxCc: props.maxCc } : {}) }} index={0} onChange={(m) => setEd({ m })} />
            : <p className="muted small">Loading…</p>}
        </div>
      )}
    </div>
  );
}

/**
 * The Grand Party generator is still being worked on (user 2026-12-01): a short warning, minimized to one line once
 * closed (kept in this browser).
 */
const GP_NOTE_KEY = "rumble-sim-gp-gen-note-min";
function GpGenDevNote() {
  const [min, setMin] = useState(() => { try { return localStorage.getItem(GP_NOTE_KEY) === "1"; } catch { return false; } });
  const set = (v: boolean) => { setMin(v); try { localStorage.setItem(GP_NOTE_KEY, v ? "1" : "0"); } catch { /* storage unavailable */ } };
  if (min) return <button className="link small gen-dev-chip" onClick={() => set(false)} title="Show the note again">⚠ Grand Party generator: still in development</button>;
  return (
    <div className="gen-dev-note small" role="note">
      <span>
        <b>⚠ Still in development.</b> The Grand Party team generator may not find the best teams, and it can take a
        long time to run, especially for all 3 teams. Use it at your own risk.
      </span>
      <button className="gen-dev-x" onClick={() => set(true)} aria-label="Minimize this note" title="Minimize">×</button>
    </div>
  );
}

/**
 * Grand Party: what to generate (user 2026-12-01: make optimizing all 3 teams clear): this match's team, or all 3 teams
 * one after another (each scored on the whole GP), with the ones to keep as they are.
 */
function GenGpScope(props: { db: UnitDb; gp: GenGpParty; st: GenSettings; setSt: (p: Partial<GenSettings>) => void; all: boolean; speed?: number }) {
  const { db, gp, st } = props;
  const locked = st.gpLocked ?? [false, false, false];
  const unlocked = locked.filter((x) => !x).length;
  const passes = st.gpPasses ?? 1;
  return (
    <div className="gen-scope">
      <div className="gen-scope-head">
        <span className="gen-scope-label">Generate</span>
        <div className="seg gen-scope-seg" role="radiogroup" aria-label="What to generate">
          <button role="radio" aria-checked={!props.all} className={!props.all ? "on" : undefined} onClick={() => props.setSt({ gpScope: "one" })}>Your team for match {gp.match + 1}</button>
          <button role="radio" aria-checked={props.all} className={props.all ? "on" : undefined} onClick={() => props.setSt({ gpScope: "all" })}>All 3 of your teams</button>
        </div>
      </div>
      {!props.all ? (
        <p className="muted small">
          Finds the best team for <b>match {gp.match + 1}</b> (the team in the editor above) against their team {gp.match + 1}. Pick
          another match in the Grand Party box, or switch to <b>All 3 of your teams</b> to optimize the whole party.
        </p>
      ) : (
        <>
          <p className="small">
            One search per team, one after another: each team is searched as its own match and ranked by your chance to
            win the <b>whole GP</b>, with your other teams as they are at that moment. The best one goes in, then the GP is run.
            Lock a team to keep it as it is.
          </p>
          <ol className="gen-gp-teams">
            {[0, 1, 2].map((k) => (
              <li key={k} className={locked[k] ? "locked" : ""}>
                <label className="check-row" title="A locked team stays as it is">
                  <input type="checkbox" checked={!!locked[k]} onChange={(e) => props.setSt({ gpLocked: [0, 1, 2].map((j) => (j === k ? e.target.checked : !!locked[j])) })} />
                  🔒 <span className="gen-gp-team-n">Team {k + 1}</span>
                </label>
                {gp.yours?.[k] && <MiniTeam db={db} team={gp.yours[k]!} leaderPlace={gp.leaderAt?.team === k ? gp.leaderAt.place : undefined} />}
                <span className="muted small">{locked[k] ? "kept" : "searched"}</span>
              </li>
            ))}
          </ol>
          <div className="small gen-gp-passes">
            <label title="Going over the unlocked teams again lets each one adjust to the others' changes">
              Go over them <select value={passes} onChange={(e) => props.setSt({ gpPasses: Number(e.target.value) })}>{[1, 2, 3].map((n) => <option key={n} value={n}>{n === 1 ? "once" : `${n} times`}</option>)}</select>
            </label>
            <span className="muted">
              {" "}{unlocked * passes} search{unlocked * passes === 1 ? "" : "es"} in all, each about as long as a one-match search plus ~{(1 + 3 * 1.5).toFixed(0)}×150 GP runs to score it
              {props.speed ? ` (that part about ${fmtTime((150 * 3 + 150 * 3 * 1.5) / props.speed)} each on this device)` : ""}.
            </span>
          </div>
        </>
      )}
    </div>
  );
}

/** Grand Party options: units of your other teams, the whole-GP score. */
function GenGpSection(props: { db: UnitDb; gp: GenGpParty; st: GenSettings; setSt: (p: Partial<GenSettings>) => void; whole: boolean; ctx?: GpMatchContext }) {
  const { db, gp, st } = props;
  const keep = new Set(st.gpKeep ?? []);
  const toggle = (id: number) => props.setSt({ gpKeep: keep.has(id) ? [...keep].filter((x) => x !== id) : [...keep, id] });
  const pct = (p: number) => `${Math.round(p * 100)}%`;
  return (
    <div className="gen-gp">
      <label className="check-row" title={gp.teams ? "Each battle counts as the chance it leaves you of winning the whole GP: its result, and how full your GP special is for the next match (charge carries over, at most 100%). With your other teams as they are." : "Needs all 3 matches playable (no empty or hidden-and-unguessed team)"}>
        <input type="checkbox" disabled={!gp.teams} checked={props.whole} onChange={(e) => props.setSt({ gpWhole: e.target.checked })} />
        Rank teams by the chance to win the whole GP (not just match {gp.match + 1})
      </label>
      {props.whole && props.ctx && (
        <p className="small muted">
          Last run: going into match {gp.match + 1} your special was {Math.round(props.ctx.inAtk)}% full, theirs {Math.round(props.ctx.inDef)}% (used for its battles).
          {gp.match > 0 && <> Wins before it: {props.ctx.before.map((q, w) => `${w}: ${pct(q)}`).join(", ")}.</>}{" "}
          A win here is worth {pct(props.ctx.table.win[0]!)}–{pct(props.ctx.table.win.at(-1)!)} of the GP (special empty → full at the end), a loss {pct(props.ctx.table.loss[0]!)}–{pct(props.ctx.table.loss.at(-1)!)}.
          The rate shown for a team is its chance to win the GP.
        </p>
      )}
      {gp.must && <p className="small muted">Your GP leader ({db.byId.get(gp.must.unitId)?.name ?? `#${gp.must.unitId}`}) is on this team: every team tried keeps it.</p>}
      {gp.others.length > 0 && (
        <div className="gen-gp-others">
          <div className="small">
            <b>Units on your other GP teams</b> <span className="muted">(a unit can only be on one team: crossed out ones are left out; click one to let the search use it anyway)</span>{" "}
            <button className="link" onClick={() => props.setSt({ gpKeep: [] })}>leave all out</button> · <button className="link" onClick={() => props.setSt({ gpKeep: gp.others.map((o) => o.m.unitId) })}>allow all</button>
          </div>
          <div className="gen-gp-units">
            {gp.others.map((o) => {
              const r = db.byId.get(o.m.unitId);
              if (!r) return null;
              const out = !keep.has(r.id);
              return (
                <button key={`${o.team}-${o.place}`} className={`mini-thumb gen-gp-unit ${out ? "out" : ""}`} onClick={() => toggle(r.id)} title={`${r.name} (team ${o.team + 1}): ${out ? "left out (click to let the search use it)" : "the search may use it (click to leave it out)"}`}>
                  <UnitThumb id={r.id} size={26} colorClass={colorClass(r)} />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
