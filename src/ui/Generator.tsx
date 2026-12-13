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
import { aimQuantile, MAX_RUNS, memberKey, quantileStats, type Aim, type GenOptions, type Measured } from "../engine/generator";
import { mergeSweeps } from "../engine/gpSweep";
import { deathSpecialVariants, isSupportRecruit, mainCopies, maybeSupportRecruit, pickFillers } from "../engine/genPool";
import { evalKeyOf } from "../engine/genState";
import { variantTeams } from "../engine/genStable";
import { GENERATED_START, generatedStarts, plainTeam, stabilityText } from "./genTeams";

import { META_SINCE, metaScore, metaTemplates, metaUnits, newerThanMeta } from "../engine/meta";
import type { GlobalRule } from "../engine/rules";
import { applyPreset, atLeastPreset, type PresetDef } from "../engine/stats";
import type { SavedTeam } from "../engine/teamCode";
import type { GpAt, MemberConfig, TeamConfig } from "../engine/types";
import type { RunModeOptions, WinRateSummary } from "../sim/simulate";
import { GenHow, GenProgressView, GenTeam } from "./GenProgress";
import { forgetSearch, getRunState, showSaved, startRun, stopRun, switchMode, useGenRun, type Pool, type RunSetup } from "./genRun";
import type { GpSeasonRules } from "../engine/gp";
import { simPool } from "./simPool";
import { gpMatchContext, type GpMatchContext } from "./gpTables";
import { fmtTime, MiniTeam } from "./GpParty";
import { GpTimingLine } from "./GpPanel";
import { colorClass, DefaultBuild, FloatingPop, UnitSearch, UnitSettings, withDefaultBuild } from "./TeamEditor";
import { UnitThumb } from "./UnitThumb";

const GEN_KEY = "rumble-sim-generator-v2";
/**
 * available: every unit, or only My box; search: every available unit, or only the relevant ones; preset: the quick
 * build (by name) for units whose build isn't known ("" = the default build); lowDeath: also try death-special units at
 * a low level (all units: level 1; box: an extra low-level copy, with its real build: genPool.ts).
 */
interface GenSettings {
  available: "all" | "box"; search: "all" | "meta"; preset: string; lowDeath: boolean; step: number; final: number;
  /** Illegal units count their real cost (they cost 0 otherwise: user 2026-12-09, shown only when some are used). */
  enforceCost?: boolean;
  /** Units never used, even in the box or among the relevant ones (user, 2026-11-24). */
  exclude: number[];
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
  /** Bench fillers (src/engine/fillers.ts), support recruits (cost 1, no Rumble special) among them: only when ticked
   *  (user, 2026-11-30 / 2026-12-01). */
  supports: boolean;
  /** Assault Rumble: a bench place gets fillers when its unit came in at most this % of the counted runs; kept per
   *  game mode (user, 2026-12-01: default ~20%). */
  fillerRates: Record<string, number>;
  /** Stop once a team reaches the target (user, 2026-11-30): win rate in %, Assault score. */
  targetOn: boolean;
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
  /** Max runs per battle (user 2026-12-04): the most battles any team plays against one setup, over every search. */
  maxRuns?: number;
  /** Check the top teams with slightly changed builds (user 2026-12-04; default on). */
  stable?: boolean;
  /** With units from My box: the stability check keeps your units' builds as they are (only the opponent's change). */
  stableKeepBox?: boolean;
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
const DEFAULT_GEN: GenSettings = {
  available: "all", search: "meta", preset: "", lowDeath: true, step: 24, final: 400, exclude: [], include: [], tries: 1, sure: 0.5,
  floor: "", lowStar: "", lowStarF2p: "", effort: "more", supports: false, fillerRates: {}, targetOn: false, targetPct: 90, targetScore: 0,
  maxRuns: MAX_RUNS, stable: true,
};
/** Kicks after the first result per effort setting (src/engine/generator.ts). */
const KICKS: Record<GenSettings["effort"], number> = { quick: 0, more: 4, until: Infinity };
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
/** Searching every unit: the relevant ones, the teams' and this many more (newest first), so the run stays practical. */
const ALL_UNITS_EXTRA = 200;
const load = <T,>(k: string, d: T): T => { try { const r = localStorage.getItem(k); return r ? { ...d, ...JSON.parse(r) } as T : d; } catch { return d; } };
/** Saved settings from before: "only those on Nydato's sheet" is now "only the relevant ones". */
const loadGen = (): GenSettings => { const g = load(GEN_KEY, DEFAULT_GEN); return (g.search as string) === "sheet" ? { ...g, search: "meta" } : g; };
const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

export function GeneratorPanel(props: {
  db: UnitDb;
  /** Your team (the generator replaces it), the opponent / bosses. */
  atk: TeamConfig;
  def: TeamConfig;
  rules: GlobalRule[];
  modeOpts: RunModeOptions;
  assault: boolean;
  seed: number;
  presets: PresetDef[];
  saved: SavedTeam[];
  recent: MemberConfig[];
  onUse: (t: TeamConfig, title: string) => void;
  /** `vs`: the opponent it was tested against (kept with the saved team). */
  onSave: (t: TeamConfig, title: string, vs?: TeamConfig) => void;
  /** The box in use (My Boxes) and its name. */
  box: MemberConfig[];
  boxName: string;
  /** Open My Boxes. */
  onEditBox: () => void;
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
  const run = useGenRun();
  const mine = run.mode === props.mode;
  const running = mine && run.running;
  const { onRunning } = props;
  useEffect(() => onRunning?.(running), [running, onRunning]);
  // this mode's saved search (after a reload, or another game mode: the app asked first; a run of the other mode stops)
  useEffect(() => { void (run.mode == null ? showSaved(props.mode) : switchMode(props.mode)); }, [props.mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const defaultBuild = useContext(DefaultBuild);
  const preset = props.presets.find((p) => p.label === st.preset) ?? defaultBuild ?? props.presets.at(-1);
  // the relevant units for this mode (a VS unit: both halves), and every unit released since the site's ratings
  const side = props.assault ? "assault" : "atk";
  const newer = useMemo(() => db.all.filter((u) => newerThanMeta(u)).map((u) => u.id), [db]);
  const listed = useMemo(() => new Set([...[...metaUnits(side)].flatMap((id) => vsHalves(db, id)), ...newer]), [db, newer, side]);
  const newerIds = useMemo(() => new Set(newer), [newer]);
  /** The units it may use (available, then the search filter), with how many the filter leaves out. */
  const { candidates: baseCandidates, left, capped } = useMemo(() => {
    const avail = st.available === "box"
      ? [...new Set(box.filter((m) => !m.boss).map((m) => m.unitId))]
      : db.all.filter((u) => !u.name.startsWith("[") && u.id < 5013).map((u) => u.id);
    const searched = st.search === "meta" ? avail.filter((id) => listed.has(id)) : avail;
    // every unit: the relevant ones and the teams' first, then the newest
    if (st.available === "all" && st.search === "all") {
      const first = new Set([...listed, ...props.saved.flatMap((s) => s.team.members.map((m) => m?.unitId)), ...props.atk.members.map((m) => m?.unitId)].filter((x): x is number => x != null));
      const rest = searched.filter((id) => !first.has(id)).sort((a, b) => b - a).slice(0, ALL_UNITS_EXTRA);
      return { candidates: [...searched.filter((id) => first.has(id)), ...rest], left: avail.length - searched.length, capped: searched.length - first.size - rest.length };
    }
    return { candidates: searched, left: avail.length - searched.length, capped: 0 };
  }, [st.available, st.search, box, db, listed, props.saved, props.atk]);
  // left out / also used units (whatever the filters above say)
  // the full GP: units of your other teams are left out unless kept (their own list, user 2026-12-01)
  const gpKeep = useMemo(() => new Set(st.gpKeep ?? []), [st.gpKeep]);
  const gpOthers = props.gpParty?.others;
  const excluded = useMemo(() => new Set([...(st.exclude ?? []), ...(gpOthers ?? []).filter((o) => !gpKeep.has(o.m.unitId)).map((o) => o.m.unitId)]), [st.exclude, gpOthers, gpKeep]);
  const gpWhole = !!props.gpParty?.teams && st.gpWhole !== false;
  const [gpCtx, setGpCtx] = useState<GpMatchContext>();
  const included = st.include ?? [];
  const candidates = useMemo(() => [
    ...baseCandidates.filter((id) => !excluded.has(id)),
    ...included.filter((x) => x.mode === "replace" && !baseCandidates.includes(x.m.unitId) && !excluded.has(x.m.unitId)).map((x) => x.m.unitId),
  ], [baseCandidates, excluded, included]);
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
  const costed = (m: MemberConfig): MemberConfig => (st.enforceCost && m.illegal ? { ...m, realCost: true } : m);

  const aim: Aim = { tries: Math.max(1, Math.round(st.tries ?? 1)), sure: st.sure ?? 0.5 };
  /** Units, builds and the search's options (genRun.ts runs it). */
  const prepare = async (setPrep: (s: string | undefined) => void): Promise<RunSetup> => {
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
    const buildOf = (id: number): MemberConfig => {
      const set = setBy.get(id);
      if (set) return set;
      const rec = db.byId.get(id)!;
      const known = main.get(id);
      // free-to-play 5★-and-below units: their own build if set, else the 5★-and-below one
      const lp = lowStarUnit(rec) ? (rec.farmable && lowF2pP ? lowF2pP : lowP) : undefined;
      let m = lp
        ? (known ? atLeastPreset(rec, known, lp, props.atk.maxCc) : applyPreset(rec, { unitId: id }, lp))
        : known ?? (preset ? applyPreset(rec, { unitId: id }, preset) : { unitId: id });
      if (floorP) m = atLeastPreset(rec, m, floorP, props.atk.maxCc);
      return m;
    };
    const members = ids.map(buildOf).map(costed);
    const lowOff = new Set(st.lowExclude ?? []);
    const lowOpts = { available: st.available, box: box.filter((m) => !m.boss), main };
    const lowForce = (st.lowInclude ?? []).filter((id) => !excluded.has(id));
    const lowCopies = [
      ...(st.lowDeath ? deathSpecialVariants(db, ids, lowOpts).filter((m) => !lowOff.has(m.unitId) && !lowOff.has(db.byId.get(m.unitId)?.sixStarForm ?? -1)) : []),
      ...deathSpecialVariants(db, lowForce, { ...lowOpts, force: new Set(lowForce) }),
    ].filter((m, i, a) => a.findIndex((x) => memberKey(x) === memberKey(m)) === i);
    const variants = [...lowCopies, ...included.filter((x) => x.mode === "extra" && !excluded.has(x.m.unitId)).map((x) => x.m)].map(costed);
    const supports = supportIds.filter((id) => isSupportRecruit(db.byId.get(id))).map(buildOf).map(costed);
    // bench fillers only with "support recruits and bench fillers" ticked (user 2026-12-01)
    const fillers = st.supports ? pickFillers(db, members, supports, POOL_FILLERS, props.atk.maxCc) : [];
    // the opponent's and both leaders' records go to every job; each team adds its own
    const fixedRecs = [...props.def.members.filter((m): m is MemberConfig => !!m).map((m) => m.unitId), ...(props.atk.leader ? [props.atk.leader.member.unitId] : []), ...(props.def.leader ? [props.def.leader.member.unitId] : [])]
      .map((id) => db.byId.get(id)).filter((r) => !!r);
    const { atk, rules, seed } = props;
    let { def } = props;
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
    const recsOf = (...ts: TeamConfig[]) => [...fixedRecs, ...ts.flatMap((t) => t.members.filter((m): m is MemberConfig => !!m).map((m) => db.byId.get(m.unitId)!))];
    // the battle setup without the seed (max runs per battle: the same setup on another seed counts too)
    const setupParts = { mode: props.mode, def, rules, modeOpts, leader: atk.leader ?? null, maxCc: atk.maxCc ?? null, assault: props.assault };
    return {
      mode: props.mode,
      evalKey: evalKeyOf({ ...setupParts, seed }),
      setupKey: evalKeyOf(setupParts),
      record: {
        mode: props.mode, assault: props.assault, fromBox: st.available === "box", ...(st.available === "box" ? { boxName: props.boxName } : {}),
        opponent: def.meta?.title || def.members.find((m) => m?.boss)?.boss?.name || (props.assault ? "boss team" : "opponent"),
        vs: plainTeam(def),
      },
      // the stability check: the team and the opponent with slightly changed builds (src/engine/genStable.ts)
      ...(st.stable !== false ? {
        makeStability: (p: Pool): GenOptions["stability"] => ({
          run: async (t, v, n) => {
            // box builds as they are: your box units stay, a support recruit (not yours) still changes
            const keep = st.available === "box" && st.stableKeepBox !== false ? (m: MemberConfig) => !isSupportRecruit(db.byId.get(m.unitId)) : undefined;
            const vt = variantTeams(db, atk.leader ? { ...t, leader: atk.leader } : t, def, v, keep);
            const s = await p.run({ atk: vt.atk, def: vt.def, battles: n, seed, rules, vary: "all", start: 0, step: 1, units: recsOf(vt.atk), modeOpts });
            return fitOf(s).fit;
          },
        }),
      } : {}),
      variantKeys: lowCopies.map(memberKey),
      fillerKeys: fillers.map(memberKey),
      fillerPool: fillers,
      fillerMaxRate: fillerRate / 100,
      options: {
        db,
        pool: members,
        variants,
        fillers,
        // the base teams, the ones these units can field first; the shortlist by the site's unit ratings (units newer
        // than the ratings first: they couldn't be rated)
        templates: metaTemplates(side, new Set(members.map((m) => m.unitId)), 40, def.members.map((m) => m?.boss?.name ?? "")),
        templateSource: "base team",
        rank: (m: MemberConfig) => metaScore(side, m.unitId) ?? (newerIds.has(m.unitId) ? 1 : -1),
        kicks: KICKS[st.effort ?? "more"],
        teams: [
          { title: "your team", team: atk },
          // teams found by earlier runs (generated teams of the same kind: from the box or from every unit)
          ...generatedStarts(st.available === "box", props.mode).map((g) => ({ title: GENERATED_START, team: g.team, kind: "generated" as const })),
          ...props.saved.filter((s) => !s.team.members.some((m) => m?.boss)).slice(0, 30).map((s) => ({ title: s.title || "saved team", team: s.team })),
        ],
        maxCc: atk.maxCc,
        maxRuns: st.maxRuns ?? MAX_RUNS,
        seed,
        step: st.step,
        final: st.final,
        winRate: !props.assault,
        ...(props.assault ? { aim } : {}),
        fillerMaxRate: fillerRate / 100,
        ...(st.targetOn && !ctx ? { target: props.assault ? st.targetScore : st.targetPct / 100 } : {}),
        ...(gpp?.must ? { must: [gpp.must] } : {}),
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
      // `at`: a measurement shared from a search on another seed goes on with its own
      makeEvaluate: (p) => (teams, from, count, at) => Promise.all(teams.map(async (t) => {
        const team = atk.leader ? { ...t, leader: atk.leader } : t;
        const s = await p.run({ atk: team, def, battles: from + count, seed: at ?? seed, rules, vary: "all", start: from, step: 1, units: recsOf(t), modeOpts });
        return fitOf(s);
      })),
    };
  };
  const go = (how: "fresh" | "resume") => afterAccuracyNote(() => void startRun(prepare, how, props.mode, props.assault ? aim : undefined));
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
          await startRun(latest.current.prepare, "fresh", props.mode);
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
  const variantKeys = useMemo(() => new Set(run.variantKeys), [run.variantKeys]);
  const fillerKeys = useMemo(() => new Set(run.fillerKeys), [run.fillerKeys]);
  // a win rate's 95% range never shows as 0 (at 0% or 100% the spread of so few battles is still ~1/n)
  const fmtFit = (m: Measured) => {
    if (props.assault) return `${Math.round(m.fit).toLocaleString()} ± ${Math.round(1.96 * m.se).toLocaleString()}`;
    const p = Math.min(1, Math.max(0, m.fit));
    return `${(p * 100).toFixed(1)}% ± ${(1.96 * Math.sqrt(Math.max(p * (1 - p), 1 / Math.max(1, m.n)) / Math.max(1, m.n)) * 100).toFixed(1)}%`;
  };
  const fmtVal = (v: number) => (props.assault ? Math.round(v).toLocaleString() : `${(v * 100).toFixed(1)}%`);
  /** Assault: the same team under the three aims (and its average), so the steadiness / ceiling trade is visible. */
  const aimsOf = (m: Measured) => {
    if (!props.assault || !m.samples?.length) return undefined;
    const shown = [...new Set([...SURE_SHOWN, shownAim.sure])].sort((a, b) => b - a);
    return shown.map((v) => ({ v, score: quantileStats(m.samples!, aimQuantile({ tries: shownAim.tries, sure: v })).fit }));
  };
  const opponent = props.assault ? "boss team" : "opponent";
  const buildSummary = [preset?.label ?? "default", st.floor && `at least ${st.floor}`, st.lowStar && `5★: ${st.lowStar}`, st.lowStarF2p && `F2P 5★: ${st.lowStarF2p}`].filter(Boolean).join(" · ");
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
  const unitsSummary = [
    st.available === "box" ? props.boxName : "all units",
    st.search === "meta" ? "relevant ones" : "every one",
    `${total} to try`,
    excluded.size ? `${excluded.size} left out` : "",
    included.length ? `${included.length} also used` : "",
    st.lowDeath ? "low-level death specials" : "",
    st.supports ? "bench fillers" : "",
  ].filter(Boolean).join(" · ");
  const stopSummary = [
    { quick: "stop at the first result", more: "a while longer", until: "until you stop" }[st.effort ?? "more"],
    st.targetOn ? (props.assault ? `stop at ${st.targetScore.toLocaleString()}` : `stop at ${st.targetPct}%`) : "",
  ].filter(Boolean).join(" · ");
  const gpSummary = gp ? [
    gpWhole ? "ranked by the whole GP" : "ranked by this match",
    gpOut ? `${gpOut} unit${gpOut === 1 ? "" : "s"} of your other teams left out` : "",
    props.gpSweepAt ? "best special time searched" : "",
  ].filter(Boolean).join(" · ") : "";

  return (
    <details className="card generator" open /* its own panel now (Battle | Win rate | Generator): open from the start */>
      <summary><h3>Team generator</h3><span className="muted small"> — the best team from your units against this {opponent}</span></summary>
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
      <details className="gen-more gen-fold">
        <summary>Units <span className="muted small">{unitsSummary}</span></summary>
        <div className="gen-group gen-more-body">
        <div className="ed-row" title="Which units the team may have">
          <span>Available</span>
          <div className="seg">
            <button className={st.available === "all" ? "on" : undefined} onClick={() => setSt({ available: "all" })}>All units</button>
            <button className={st.available === "box" ? "on" : undefined} onClick={() => setSt({ available: "box" })}>{props.boxName} ({box.length})</button>
          </div>
          <button className="link small" onClick={props.onEditBox} title="Open My Boxes: load your box from a video, change builds">Edit box…</button>
        </div>
        <div className="ed-row" title="Of the available units, which ones the search tries">
          <span>Search</span>
          <div className="seg">
            <button className={st.search === "all" ? "on" : undefined} onClick={() => setSt({ search: "all" })}>All available</button>
            <button className={st.search === "meta" ? "on" : undefined} onClick={() => setSt({ search: "meta" })} title={`The ${listed.size - newer.length} units the site rates as useful for ${props.assault ? "Assault Rumble" : "Rumble attack"} (those in its base teams and their subs among them), and the ${newer.length} released since ${META_SINCE}`}>Only relevant ones, or newer</button>
          </div>
        </div>
        <GenUnitLists
          db={db}
          maxCc={props.atk.maxCc}
          exclude={st.exclude ?? []}
          include={included}
          onExclude={(exclude) => setSt({ exclude })}
          onInclude={(include) => setSt({ include })}
          defaultBuild={defaultBuild}
          presets={props.presets}
        />
        <label className="check-row" title={st.available === "box"
          ? "Units with a death special go down early on purpose. If your box has an extra copy of one at a lower level (or its 5★ form), that copy is tried too, with its own level and build."
          : "Units with a death special go down early on purpose: each is also tried at level 1 everything, with its Rumble special and ability maxed."}>
          <input type="checkbox" checked={st.lowDeath} onChange={(e) => setSt({ lowDeath: e.target.checked })} />
          Also try death-special units at low level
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
        {(st.search === "meta" && left > 0) || capped > 0 ? (
          <p className="muted small gen-pool-note">
            {st.search === "meta" && left > 0 && <span title={`Only the units the site rates as useful, or released since ${META_SINCE}, are tried`}>{left.toLocaleString()} available unit{left === 1 ? " is" : "s are"} not relevant: left out. </span>}
            {capped > 0 && <span title="Searching every unit: the relevant ones and your teams' units first, then the newest ones">{capped.toLocaleString()} older units are not tried.</span>}
          </p>
        ) : null}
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
      <details className="gen-more gen-fold">
        <summary>When to stop <span className="muted small">{stopSummary}</span></summary>
        <div className="gen-group gen-more-body">
        <div className="ed-row" title="After the first result, the search can keep going: from the best team it tries bigger changes and improves again. The best team found stays on top.">
          <span>Keep improving</span>
          <div className="seg">
            <button className={st.effort === "quick" ? "on" : undefined} onClick={() => setSt({ effort: "quick" })}>Stop at the first result</button>
            <button className={(st.effort ?? "more") === "more" ? "on" : undefined} onClick={() => setSt({ effort: "more" })}>A while longer</button>
            <button className={st.effort === "until" ? "on" : undefined} onClick={() => setSt({ effort: "until" })}>Until I stop</button>
          </div>
        </div>
        <label className="check-row gen-target" title={`Stop as soon as a team reaches this, checked on the final check's ${st.final} battles${gpWhole ? ". Not used when teams are ranked by the whole GP" : ""}`}>
          <input type="checkbox" checked={st.targetOn} onChange={(e) => setSt({ targetOn: e.target.checked })} />
          <span>Stop once a team reaches</span>
          {props.assault
            ? <input type="number" className="num-input" min={0} step={1_000_000} value={st.targetScore} disabled={!st.targetOn} onChange={(e) => setSt({ targetScore: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
            : <><input type="number" className="num-input sm" min={1} max={100} value={st.targetPct} disabled={!st.targetOn} onChange={(e) => setSt({ targetPct: Math.max(1, Math.min(100, Number(e.target.value) || 90)) })} /><span>% win rate</span></>}
          {props.assault && <span className="muted small">(score, ranked as above)</span>}
        </label>
        </div>
      </details>
      <details className="gen-more gen-fold">
        <summary>Builds <span className="muted small">{buildSummary}</span></summary>
        <div className="gen-group gen-more-body">
          <label className="ed-row" title="The build every unit uses, except box units whose build is known (added from a team or Recent units, or set in the box)">
            <span>Build</span>
            <select value={preset?.label ?? ""} onChange={(e) => setSt({ preset: e.target.value })}>{props.presets.map((p, i) => <option key={i} value={p.label}>{p.label}</option>)}</select>
          </label>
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
        </div>
      </details>
      <details className="gen-more gen-fold">
        <summary>Advanced <span className="muted small">{st.step} battles per step · final check {st.final} · max {(st.maxRuns ?? MAX_RUNS).toLocaleString()} per battle{st.stable === false ? "" : " · stability check"}</span></summary>
        <div className="gen-group gen-more-body">
          <label className="ed-row" title="Battles each team plays in the first step of a round: more is steadier, slower"><span>Battles per step</span><input type="number" className="num-input sm" min={6} step={6} value={st.step} onChange={(e) => setSt({ step: Math.max(6, Number(e.target.value) || 24) })} /></label>
          <label className="ed-row" title="Battles for the final check of the best teams (and of a team that reaches your target)"><span>Final check</span><input type="number" className="num-input sm" min={50} step={100} value={st.final} onChange={(e) => setSt({ final: Math.max(50, Number(e.target.value) || 400) })} /></label>
          <label className="ed-row" title="The most battles a team plays against the same setup (the same units, builds, opponent and rules), over every search and seed. Past it the win rate is known: the result is reused, and the time goes to new teams."><span>Max runs per battle</span><input type="number" className="num-input" min={100} step={500} value={st.maxRuns ?? MAX_RUNS} onChange={(e) => setSt({ maxRuns: Math.max(100, Math.round(Number(e.target.value) || MAX_RUNS)) })} /></label>
          <label className="check-row" title="After each final check, the top 3 teams play again with slightly changed builds on both sides (potentials, Limit Break, special level, cotton candy; level, LLB, sockets, Rumble keys, parts marked confirmed and level-1 units stay as they are): 6 sets of 200 battles each. The range shows next to each team: green steady, yellow falls a bit, red falls a lot.">
            <input type="checkbox" checked={st.stable !== false} onChange={(e) => setSt({ stable: e.target.checked })} />
            Check how steady the top teams are (slightly changed builds)
          </label>
          {st.available === "box" && st.stable !== false && (
            <label className="check-row gen-sub-check" title="Your box has your real builds: the check keeps your units' Limit Break, potentials and special levels as they are, and only changes the opponent's. Support recruits still change.">
              <input type="checkbox" checked={st.stableKeepBox !== false} onChange={(e) => setSt({ stableKeepBox: e.target.checked })} />
              Keep my box units' builds as they are (only the opponent's change)
            </label>
          )}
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
                  <button className="primary big" disabled={total < 1} onClick={() => go("resume")} title="Go on from where it stopped. What you changed since (opponent, rules, units, builds) is measured anew; what still holds is reused.">▶ Resume search</button>
                  <button onClick={() => go("fresh")} disabled={total < 1} title="Forget the search so far and start over">Restart search</button>
                  <button className="link small" onClick={() => void forgetSearch(props.mode)} title="Forget the saved search">Clear</button>
                </>
              : <button className="primary big" disabled={total < 1} onClick={() => go("fresh")}>▶ Find the best team{gp ? ` for match ${gp.match + 1}` : ""} ({total} units)</button>}
        {fullStep && <span className="gen-full-step">Working on {fullStep}…</span>}
        {!gpAll && hasSaved && run.savedAt && <span className="muted small">Saved {ago(run.savedAt)}</span>}
        {gpAll && gpAllBlock && <span className="small warn-text">{gpAllBlock}</span>}
        <GenHow mode={props.mode} />
      </div>
      {mine && (running || run.progress || run.prep) && (
        <GenProgressView
          db={db} progress={run.progress} history={run.history} running={running || !!run.prep} stopping={run.stopping} prep={run.prep} ended={run.ended}
          battlesBefore={run.battlesBefore} fmt={fmtVal} fmtFit={fmtFit} assault={props.assault} variantKeys={variantKeys} fillerKeys={fillerKeys} fillerPool={run.fillerPool} fillerMaxRate={run.fillerMaxRate} maxCc={props.atk.maxCc} resumeNote={run.resumeNote}
        />
      )}
      {mine && run.error && <p className="error">{run.error}</p>}
      {list.length > 0 && (
        <p className="muted small gen-stable-note">
          {list.some((m) => m.stability) ? "The range next to Use: the result with slightly changed builds (green: steady, yellow: falls a bit, red: falls a lot). " : ""}
          A team may only win because of its exact builds, so check them on both sides.
        </p>
      )}
      {list.length > 0 && (
        <ol className="gen-results">
          {list.map((m) => {
            const alts = aimsOf(m);
            const origin = m.origin.split("; ");
            return (
              <li key={m.key}>
                <span className="gen-fit" title={`${m.n} battles, 95% range. ${props.assault ? `Ranked by ${aimText(shownAim)}.` : "Win rate."}`}>{fmtFit(m)}<small className="muted"> · {m.n}</small></span>
                <GenTeam db={db} m={m} variantKeys={variantKeys} fillerKeys={fillerKeys} fillerPool={run.fillerPool} fillerMaxRate={run.fillerMaxRate} maxCc={props.atk.maxCc} assault={props.assault} />
                <span className="gen-origin muted small" title={m.origin}>{origin.slice(-1)[0]}{origin.length > 1 ? ` (from ${origin[0]})` : ""}</span>
                {m.stability && <StableChip m={m} assault={props.assault} />}
                <button className="small-btn" onClick={() => props.onUse(plainTeam(m.team), `Generated: ${origin[0]}`)}>Use</button>
                <button className="small-btn" title="Save to Saved teams, with the opponent it was tested against" onClick={() => props.onSave(plainTeam(m.team), `Generated vs ${props.def.meta?.title ?? "opponent"}`, props.def)}>Save</button>
                {m.timing && <GpTimingLine s={m.timing} at={m.team.gpLaunch} />}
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
      )}
    </details>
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
 * Units to leave out of the search (never used, even in the box or among the relevant ones) and units to use whatever the filters
 * say, each with a build set here: instead of the unit's usual build, or as one more build of it to try.
 */
function GenUnitLists(props: {
  db: UnitDb; maxCc?: TeamConfig["maxCc"]; exclude: number[]; include: { m: MemberConfig; mode: "replace" | "extra" }[];
  onExclude: (x: number[]) => void; onInclude: (x: { m: MemberConfig; mode: "replace" | "extra" }[]) => void; defaultBuild?: PresetDef;
  presets: PresetDef[];
}) {
  const { db } = props;
  const [adding, setAdding] = useState<"exclude" | "include">();
  const [editing, setEditing] = useState<number>();
  const [, setLoaded] = useState(0);
  const exRef = useRef<HTMLButtonElement>(null);
  const inRef = useRef<HTMLButtonElement>(null);
  const thumb = (id: number) => { const r = db.byId.get(id); return r ? <UnitThumb id={r.id} size={28} colorClass={colorClass(r)} /> : null; };
  const ed = editing != null ? props.include[editing] : undefined;
  const edRec = ed ? db.byId.get(ed.m.unitId) : undefined;
  const setEd = (patch: Partial<{ m: MemberConfig; mode: "replace" | "extra" }>) => props.onInclude(props.include.map((x, i) => (i === editing ? { ...x, ...patch } : x)));
  return (
    <div className="gen-lists">
      <div className="ed-row" title="These units are never used, even when they're in the box or among the relevant ones">
        <span>Leave out</span>
        <span className="gen-chips">
          {props.exclude.map((id) => (
            <span key={id} className="gen-chip" title={db.byId.get(id)?.name}>{thumb(id)}<button className="slot-x" title="Use it again" onClick={() => props.onExclude(props.exclude.filter((x) => x !== id))}>×</button></span>
          ))}
          <button ref={exRef} className="small-btn" onClick={() => setAdding("exclude")}>+ Unit</button>
        </span>
      </div>
      <div className="ed-row" title="These units are used whatever the filters say, with the build set here (click one to change it)">
        <span>Also use</span>
        <span className="gen-chips">
          {props.include.map((x, i) => (
            <span key={`${x.m.unitId}-${i}`} className={`gen-chip ${editing === i ? "on" : ""}`} title={`${db.byId.get(x.m.unitId)?.name}: ${x.mode === "replace" ? "this build instead of its usual one" : "this build as one more to try"}. Click to change it.`}>
              <button className="gen-chip-btn" onClick={() => { setEditing(editing === i ? undefined : i); void db.ensure([x.m.unitId]).then(() => setLoaded((n) => n + 1)); }}>
                {thumb(x.m.unitId)}<small>{x.m.level != null ? `Lv ${x.m.level}` : ""}{x.mode === "extra" ? " +" : ""}</small>
              </button>
              <button className="slot-x" title="Remove" onClick={() => { props.onInclude(props.include.filter((_, j) => j !== i)); setEditing(undefined); }}>×</button>
            </span>
          ))}
          <button ref={inRef} className="small-btn" onClick={() => setAdding("include")}>+ Unit</button>
        </span>
      </div>
      {adding && (
        <FloatingPop anchor={adding === "exclude" ? exRef : inRef} offset={34}>
          <UnitSearch
            db={db}
            autoFocus
            onCancel={() => setAdding(undefined)}
            onPick={(u) => {
              if (adding === "exclude") { if (!props.exclude.includes(u.id)) props.onExclude([...props.exclude, u.id]); setAdding(undefined); return; }
              setAdding(undefined);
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
