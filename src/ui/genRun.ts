/**
 * The team generator's run, outside React (user, 2026-11-30): the search, its worker pool, its progress and its saved
 * state live here, so the generator's panel can be moved or remounted (another layout, a mobile tab) without
 * stopping a search, and a search survives reloads (src/ui/genStore.ts) until the user restarts it.
 *
 * Start: `startRun(prepare, "fresh" | "resume")`, where `prepare` (Generator.tsx) loads the units and builds the
 * search's options. Resume reuses what the saved search measured (src/engine/genState.ts `planResume`).
 *
 * Max runs per battle (user 2026-12-04): every search measures through one store of battle setups (`matchups`, kept
 * for the session and saved in the browser), so a setup already played the max number of times isn't played again, in
 * this search or the next. When a run ends or is stopped, its top team goes to the generated teams (src/ui/genTeams.ts)
 * unless that's turned off.
 */
import type { MemberConfig, TeamConfig } from "../engine/types";
import { useSyncExternalStore } from "react";
import { EARLIER, generate, type Aim, type GenOptions, type GenProgress, type Measured, type StopReason } from "../engine/generator";
import { buildHashes, Matchups, matchupKey, packEntries, planResume, type SavedSearch } from "../engine/genState";
import { clearSearch, loadMatchups, loadSearch, MATCHUP_BUDGET, SAVE_BUDGET, saveMatchups, saveSearch } from "./genStore";
import { addGenerated, autoAddGenerated, GENERATED_START, type GenInfo } from "./genTeams";
import { simPool, type Lane } from "./simPool";

/**
 * The search's measuring jobs: a lane of the page's shared worker pool (src/ui/simPool.ts), so a win rate running at
 * the same time shares the workers instead of doubling them.
 */
export type Pool = Lane;

/** One point of the progress chart. */
export interface GenPoint { battles: number; fit: number; se: number; stage: GenProgress["stage"]; round: number; better: boolean; tried: number; challenger?: number; current?: number }

/** What `prepare` hands the run: the search's options (without the run's own parts) and what identifies its battles. */
export interface RunSetup {
  mode: string;
  options: Omit<GenOptions, "evaluate" | "onProgress" | "signal" | "cache" | "matchups" | "stability">;
  /** Everything that changes the battles (src/engine/genState.ts `evalKeyOf`). */
  evalKey: string;
  /** The same without the seed: the battle setup's key (max runs per battle). */
  setupKey: string;
  /** Plays a team with changed builds (the stability check; unset: off). */
  makeStability?: (pool: Pool) => GenOptions["stability"];
  /** What the generated teams list notes about the top team (unset: it isn't added). */
  record?: Omit<GenInfo, "fit" | "n" | "stability" | "ended">;
  /** Measures teams with this worker pool. */
  makeEvaluate: (pool: Pool) => GenOptions["evaluate"];
  /** Grand Party: plays a team with every launch time of its GP special (the special timing search). */
  makeSweep?: (pool: Pool) => GenOptions["gpSweep"];
  variantKeys: string[];
  fillerKeys: string[];
  /** The bench fillers (the "?" tiles list them) and the bench rate they're for. */
  fillerPool: MemberConfig[];
  fillerMaxRate: number;
  /** Measured with builds a little off (src/engine/genStable.ts ROBUST_SLOTS). */
  robust?: boolean;
}

export interface RunState {
  /** The mode whose search this is. */
  mode?: string;
  running: boolean;
  /** Stop asked, finishing the current step. */
  stopping: boolean;
  /** Loading units / building the pool. */
  prep?: string;
  progress?: GenProgress;
  history: GenPoint[];
  results?: Measured[];
  error?: string;
  /** Battles of earlier sessions of this search (resumed). */
  battlesBefore: number;
  /** How the search ended (or was paused) last; undefined while running or before any. */
  ended?: StopReason;
  /** There is a saved search for this mode (Resume / Restart). */
  saved: boolean;
  /** When it was last saved. */
  savedAt?: number;
  /** What a resume reused, in a line. */
  resumeNote?: string;
  /** Badges: the low-level death-special copies and the bench fillers (member keys). */
  variantKeys: string[];
  fillerKeys: string[];
  fillerPool: MemberConfig[];
  fillerMaxRate: number;
  /** The aim the results were ranked by (Assault Rumble). */
  aim?: Aim;
  /** The run measured with builds a little off. */
  robust?: boolean;
}

let state: RunState = { running: false, stopping: false, history: [], battlesBefore: 0, saved: false, variantKeys: [], fillerKeys: [], fillerPool: [], fillerMaxRate: Infinity };
const listeners = new Set<() => void>();
const set = (p: Partial<RunState>) => { state = { ...state, ...p }; for (const l of listeners) l(); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const getRunState = () => state;
export const useGenRun = () => useSyncExternalStore(subscribe, getRunState, getRunState);

let pool: Lane | undefined;
let signal = { stopped: false };
let runId = 0;
/** The current run's setup (what a paused run adds to the generated teams). */
let lastSetup: RunSetup | undefined;
let lastSave = 0;
const SAVE_EVERY_MS = 8000;
/** The current run's live measurements and identity (for saving). */
let live: { mode: string; cache: Map<string, import("../engine/generator").BenchEntry>; evalKey: string; builds: Record<string, string>; variantKeys: string[]; fillerKeys: string[]; fillerPool: MemberConfig[]; fillerMaxRate: number; bench: () => number; generated: TeamConfig[]; seed?: number } | undefined;

/** The battle setups measured so far (see the module docs), loaded from the browser before the first run. */
const matchups = new Matchups();
let matchupsLoaded: Promise<void> | undefined;
const loadShared = () => (matchupsLoaded ??= loadMatchups().then((e) => matchups.load(e)).catch(() => undefined));
const saveShared = () => saveMatchups(matchups.pack(MATCHUP_BUDGET)).catch(() => false);
/** Stability checks' results by setup, changed builds and battles (this session): a setup is checked once. */
const stableSeen = new Map<string, number>();
const STABLE_SEEN_MAX = 20_000;
function cachedStability(sb: GenOptions["stability"], setupKey: string): GenOptions["stability"] {
  if (!sb) return sb;
  const keyOf = (team: TeamConfig, v: number, n: number) => `${matchupKey(setupKey, team)}|v${v}|${n}`;
  return {
    ...sb,
    known: (team, v, n) => stableSeen.has(keyOf(team, v, n)),
    run: async (team, v, n) => {
      const k = keyOf(team, v, n);
      const had = stableSeen.get(k);
      if (had != null) return had;
      const fit = await sb.run(team, v, n);
      if (stableSeen.size >= STABLE_SEEN_MAX) stableSeen.delete(stableSeen.keys().next().value!);
      stableSeen.set(k, fit);
      return fit;
    },
  };
}

const askBeforeLeaving = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };

/** The chart keeps at most this many points (every other one dropped when over). */
const HISTORY_MAX = 400;

function addPoint(h: GenPoint[], p: GenPoint): GenPoint[] {
  const last = h.at(-1);
  // a replayed (resumed) stretch reports many times without new battles: one point per battle count
  if (last && last.battles === p.battles) return [...h.slice(0, -1), { ...p, better: p.better || last.better }];
  const next = [...h, p];
  return next.length > HISTORY_MAX ? next.filter((_, i) => i % 2 === 0 || i === next.length - 1) : next;
}

async function persist(final: boolean, stopReason?: StopReason) {
  if (!live) return;
  const now = Date.now();
  if (!final && now - lastSave < SAVE_EVERY_MS) return;
  lastSave = now;
  const results = state.results ?? state.progress?.best ?? [];
  const keep = new Set(results.map((m) => m.key));
  const saved: SavedSearch = {
    v: 1, savedAt: now, evalKey: live.evalKey, builds: live.builds,
    entries: packEntries(live.cache, SAVE_BUDGET, keep),
    results, battles: state.battlesBefore + live.bench(), ...(stopReason ? { stopReason } : {}),
    variantKeys: live.variantKeys, fillerKeys: live.fillerKeys, fillerPool: live.fillerPool, fillerMaxRate: Number.isFinite(live.fillerMaxRate) ? live.fillerMaxRate : undefined,
    generated: live.generated, ...(live.seed != null ? { seed: live.seed } : {}),
    ui: { history: state.history, progress: state.progress ? { ...state.progress, best: [] } : undefined, aim: state.aim },
  };
  try {
    if (await saveSearch(live.mode, saved)) set({ saved: true, savedAt: now });
  } catch { /* storage unavailable: the search just won't survive a reload */ }
  if (final) await saveShared();
}

/** Shows the saved search of a mode (after a reload, or switching mode), unless a run of that mode is going on. */
export async function showSaved(mode: string): Promise<void> {
  if (state.running && state.mode === mode) return;
  const s = await loadSearch(mode).catch(() => undefined);
  if (state.running && state.mode === mode) return;
  const ui = (s?.ui ?? {}) as { history?: GenPoint[]; progress?: GenProgress; aim?: Aim };
  set({
    mode, running: false, stopping: false, prep: undefined, error: undefined, resumeNote: undefined,
    saved: !!s, savedAt: s?.savedAt, results: s?.results.length ? s.results : undefined, history: ui.history ?? [],
    progress: ui.progress ? { ...ui.progress, best: s?.results ?? [] } : undefined, battlesBefore: s?.battles ?? 0,
    ended: s ? s.stopReason ?? "stopped" : undefined, variantKeys: s?.variantKeys ?? [], fillerKeys: s?.fillerKeys ?? [], fillerPool: s?.fillerPool ?? [], fillerMaxRate: s?.fillerMaxRate ?? Infinity, ...(ui.aim ? { aim: ui.aim } : {}),
  });
}

/**
 * Pauses the run at once (user 2026-12-12: no waiting for the battles being played): the battles in progress are
 * dropped (their workers stop), everything measured before them is kept, and Resume plays them again.
 */
export function stopRun() {
  if (!state.running) return;
  signal.stopped = true;
  set({ stopping: true });
  pool?.stop();
}

/** Stops a run of another mode at once (the app switched game mode): saved as it is, then shows `mode`'s search. */
export async function switchMode(mode: string) {
  if (state.mode === mode) return;
  if (state.running) {
    runId++;
    signal.stopped = true;
    pool?.stop();
    pool = undefined;
    window.removeEventListener("beforeunload", askBeforeLeaving);
    await persist(true, "stopped");
    live = undefined;
  }
  await showSaved(mode);
}

/** Forgets the saved search of a mode (Restart). */
export async function forgetSearch(mode: string) {
  await clearSearch(mode).catch(() => undefined);
  if (state.mode === mode && !state.running) set({ saved: false, savedAt: undefined, results: undefined, history: [], progress: undefined, ended: undefined, battlesBefore: 0, resumeNote: undefined });
}

const fmtN = (n: number) => n.toLocaleString();

/**
 * Runs a search. "resume": reuses the saved search's measurements as far as they are still valid (see
 * src/engine/genState.ts); "fresh": forgets it first.
 */
export async function startRun(prepare: (setPrep: (s: string | undefined) => void, seed?: number) => Promise<RunSetup>, how: "fresh" | "resume", mode: string, aim?: Aim, randomSeed = false) {
  if (state.running) return;
  const id = ++runId;
  signal = { stopped: false };
  set({ mode, running: true, stopping: false, error: undefined, prep: "Getting units ready…", resumeNote: undefined, ended: undefined, ...(aim ? { aim } : { aim: undefined }) });
  window.addEventListener("beforeunload", askBeforeLeaving);
  try {
    // the battles' seed: a new one for each new search (user 2026-12-12, unless turned off: then the app's), the saved
    // search's own when resuming
    const before = how === "resume" ? await loadSearch(mode).catch(() => undefined) : undefined;
    const seed = before?.seed ?? (randomSeed && !before ? (Math.random() * 2 ** 31) >>> 0 : undefined);
    const setup = await prepare((p) => { if (id === runId) set({ prep: p }); }, seed);
    await loadShared();
    if (id !== runId) return;
    const o = setup.options;
    lastSetup = setup;
    const builds = buildHashes([...o.pool, ...(o.variants ?? []), ...(o.builds ?? []), ...(o.fillers ?? [])]);
    let cache = new Map<string, import("../engine/generator").BenchEntry>();
    let teams = o.teams;
    let battlesBefore = 0;
    let history: GenPoint[] = [];
    let resumeNote: string | undefined;
    if (how === "resume") {
      const saved = before;
      if (saved) {
        const plan = planResume(saved, setup.evalKey, builds);
        cache = plan.cache;
        // nothing changed: the search replays to where it stopped (extra starting teams would change its path);
        // other battles or units: the best teams found before (still possible) are starting teams too
        const added = Object.keys(builds).some((k) => !(k in saved.builds));
        if (plan.opponentChanged || plan.dropped > 0 || plan.changedUnits > 0 || added) teams = [...plan.earlier.map((team) => ({ title: EARLIER, team })), ...o.teams];
        // nothing changed: the generated teams it started from are the same as then (this run's own top team, added
        // when it was paused, would change its path), in the same place
        else if (saved.generated) {
          const at = Math.max(0, o.teams.findIndex((t) => t.kind === "generated"));
          const rest = o.teams.filter((t) => t.kind !== "generated");
          teams = [...rest.slice(0, at), ...saved.generated.map((team) => ({ title: GENERATED_START, team, kind: "generated" as const })), ...rest.slice(at)];
        }
        battlesBefore = plan.opponentChanged ? 0 : saved.battles;
        history = plan.opponentChanged ? [] : ((saved.ui as { history?: GenPoint[] } | undefined)?.history ?? []);
        resumeNote = plan.opponentChanged
          ? `The opponent, rules or battle settings changed: the ${plan.earlier.length} best teams found before are measured again as starting teams.`
          : `Reusing ${fmtN(plan.kept)} measured teams${plan.dropped ? ` (${fmtN(plan.dropped)} dropped: ${plan.changedUnits} unit${plan.changedUnits === 1 ? "" : "s"} changed or left out)` : ""}; only what's new is measured.`;
      }
    } else {
      await clearSearch(mode).catch(() => undefined);
    }
    if (id !== runId) return;
    live = { mode, cache, evalKey: setup.evalKey, builds, variantKeys: setup.variantKeys, fillerKeys: setup.fillerKeys, fillerPool: setup.fillerPool, fillerMaxRate: setup.fillerMaxRate, bench: () => 0, generated: teams.filter((t) => t.kind === "generated").map((t) => t.team), ...(o.seed != null ? { seed: o.seed } : {}) };
    set({ prep: undefined, results: undefined, progress: undefined, history, battlesBefore, resumeNote, robust: !!setup.robust, variantKeys: setup.variantKeys, fillerKeys: setup.fillerKeys, fillerPool: setup.fillerPool, fillerMaxRate: setup.fillerMaxRate, saved: how === "resume" && state.saved });
    pool?.stop();
    pool = simPool().lane("generator");
    const p = pool;
    let newBattles = 0;
    live.bench = () => newBattles;
    const res = await generate({
      ...o, teams, cache, signal, evaluate: setup.makeEvaluate(p), ...(setup.makeSweep ? { gpSweep: setup.makeSweep(p) } : {}),
      matchups: { store: matchups, keyOf: (t) => matchupKey(setup.setupKey, t) },
      ...(setup.makeStability ? { stability: cachedStability(setup.makeStability(p), setup.setupKey) } : {}),
      onProgress: (pr) => {
        if (id !== runId) return;
        newBattles = pr.battles;
        const b = pr.best[0];
        const total = battlesBefore + pr.battles;
        set({
          progress: pr,
          ...(b ? { history: addPoint(state.history, { battles: total, fit: b.fit, se: b.se, stage: pr.stage, round: pr.round, better: !!pr.better, tried: pr.tested, ...(pr.challenger ? { challenger: pr.challenger.fit, current: pr.current?.fit } : {}) }) } : {}),
        });
        void persist(false);
      },
    });
    if (id !== runId) return;
    const ended = state.progress?.stopReason ?? (signal.stopped ? "stopped" : "done");
    set({ results: res, ended });
    // the top team goes to the generated teams (Global Site Settings can turn it off)
    if (res[0] && setup.record && autoAddGenerated()) addGenerated(res[0], { ...setup.record, ended });
    await persist(true, ended);
  } catch (e) {
    if (id === runId && signal.stopped && live) {
      // paused at once (stopRun): what it found so far is the result, saved as a paused search
      const results = state.progress?.best ?? [];
      set({ results: results.length ? results : undefined, ended: "stopped", progress: state.progress ? { ...state.progress, stopReason: "stopped", pausedIn: state.progress.phase === "done" ? undefined : state.progress.phase } : undefined });
      const rec = lastSetup?.record;
      if (results[0] && rec && autoAddGenerated()) addGenerated(results[0], { ...rec, ended: "stopped" });
      await persist(true, "stopped");
    } else if (id === runId && !signal.stopped) set({ error: String(e instanceof Error ? e.message : e) });
  } finally {
    if (id === runId) {
      pool?.stop();
      pool = undefined;
      window.removeEventListener("beforeunload", askBeforeLeaving);
      set({ running: false, stopping: false, prep: undefined, ...(state.ended ? {} : { ended: "stopped" as StopReason }) });
    }
  }
}

