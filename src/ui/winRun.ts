/**
 * The win rate run, outside React (2026-12-01), like the generator's (src/ui/genRun.ts): switching panels or pages
 * unmounts the win rate's view without stopping the run, and its progress shows on the panel tab.
 *
 * The battles are cut into shares (share k runs battles k, k + M, k + 2M, ...) that queue on the page's worker pool
 * (src/ui/simPool.ts), so a team generator running at the same time gets its fair share of the workers. The shares are
 * small, so the pool can switch between the two often. The view gets the merged result at most every UPDATE_MS.
 */
import { useSyncExternalStore } from "react";
import type { WinRateSummary } from "../sim/simulate";
import { simPool, STOPPED, type Lane, type SimRequest } from "./simPool";

export interface WinState {
  /** The game mode it is for. */
  mode?: string;
  running: boolean;
  /** Battles finished so far, of `total`. */
  done: number;
  total: number;
  summary?: WinRateSummary;
  /** The rate after each update (battles, rate), for the live trace: at most HISTORY_MAX points. */
  history: { n: number; p: number }[];
  /** Stopped early at this many battles. */
  stopped?: { done: number; total: number };
  error?: string;
}

// every key spelled out: set() merges, so a key left out would keep the last run's value (the close button kept the result)
const EMPTY: WinState = { mode: undefined, running: false, done: 0, total: 0, summary: undefined, history: [], stopped: undefined, error: undefined };
let state: WinState = EMPTY;
const listeners = new Set<() => void>();
const set = (p: Partial<WinState>) => { state = { ...state, ...p }; for (const l of listeners) l(); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const getWinState = () => state;
export const useWinRun = () => useSyncExternalStore(subscribe, getWinState, getWinState);

/** Battles per share, roughly (a share takes a second or two on a desktop core). */
export const SHARE_BATTLES = 200;
const UPDATE_MS = 150;
export const HISTORY_MAX = 400;

/** How many shares a run of `battles` is cut into: enough for every worker, about SHARE_BATTLES battles each. */
export function shareCount(battles: number, workers: number): number {
  return Math.max(1, Math.min(battles, Math.max(Math.ceil(battles / SHARE_BATTLES), Math.min(workers, Math.ceil(battles / 50)))));
}

/** The trace keeps at most HISTORY_MAX points (every other one dropped when over; the last always kept). */
export function addHistory(h: { n: number; p: number }[], pt: { n: number; p: number }) {
  const next = [...h, pt];
  return next.length > HISTORY_MAX ? next.filter((_, i) => i % 2 === 0 || i === next.length - 1) : next;
}

let lane: Lane | undefined;
let runId = 0;

/** Starts a run (any run going is stopped first). `merge` comes with the simulator chunk (src/sim/simulate.ts). */
export function startWin(mode: string, req: Omit<SimRequest, "start" | "step">, merge: (a: WinRateSummary, b: WinRateSummary) => WinRateSummary) {
  lane?.stop();
  const id = ++runId;
  const pool = simPool();
  const l = pool.lane("win rate");
  lane = l;
  const total = req.battles;
  const m = shareCount(total, pool.size);
  let base: WinRateSummary | undefined;
  const partial = new Map<number, WinRateSummary>();
  let finished = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  set({ ...EMPTY, mode, running: true, total });
  const show = () => {
    timer = undefined;
    if (id !== runId) return;
    let merged = base;
    for (const s of partial.values()) merged = merged ? merge(merged, s) : s;
    if (!merged) return;
    const end = finished === m;
    set({ summary: merged, done: merged.battles, history: addHistory(state.history, { n: merged.battles, p: merged.winRate }), ...(end ? { running: false } : {}) });
    if (end && lane === l) lane = undefined;
  };
  const soon = () => { if (!timer) timer = setTimeout(show, UPDATE_MS); };
  for (let k = 0; k < m; k++) {
    l.run({ ...req, start: k, step: m }, (s) => { if (id === runId) { partial.set(k, s); soon(); } }).then(
      (s) => {
        if (id !== runId) return;
        partial.delete(k);
        base = base ? merge(base, s) : s;
        finished++;
        if (finished === m) { if (timer) clearTimeout(timer); show(); } else soon();
      },
      (e: Error) => {
        if (id !== runId || e.message === STOPPED) return;
        l.stop();
        if (lane === l) lane = undefined;
        set({ running: false, error: e.message });
      },
    );
  }
}

/** Stops early: keeps the battles finished so far (the last update). */
export function stopWin() {
  if (!state.running) return;
  runId++;
  lane?.stop();
  lane = undefined;
  set({ running: false, ...(state.summary ? { stopped: { done: state.summary.battles, total: state.total } } : {}) });
}

/** Stops and forgets the run (another game mode). */
export function clearWin() {
  runId++;
  lane?.stop();
  lane = undefined;
  set(EMPTY);
}
