/**
 * Full Grand Party runs (src/sim/gpRun.ts) outside React, like the win rate's (src/ui/winRun.ts): shares of the runs
 * queue on the page's worker pool in their own lane, and the view gets the merged result as it comes in.
 */
import { useSyncExternalStore } from "react";
import type { WinRateSummary } from "../sim/simulate";
import { simPool, STOPPED, type Lane, type SimRequest } from "./simPool";

export interface GpRunState {
  running: boolean;
  done: number;
  total: number;
  summary?: WinRateSummary;
  /** The setup's fingerprint the result is for (it's shown as out of date once the teams change). */
  key?: string;
  error?: string;
  /** When it started (ms): the time left is worked out from it. */
  t0?: number;
}

const EMPTY: GpRunState = { running: false, done: 0, total: 0 };
let state: GpRunState = EMPTY;
const listeners = new Set<() => void>();
const set = (p: Partial<GpRunState>) => { state = { ...state, ...p }; for (const l of listeners) l(); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const get = () => state;
export const useGpRun = () => useSyncExternalStore(subscribe, get, get);

let lane: Lane | undefined;
let runId = 0;
/** GP runs per share (a run is 3-18 battles). */
const SHARE_RUNS = 25;

export function startGpRun(key: string, req: Omit<SimRequest, "start" | "step">, merge: (a: WinRateSummary, b: WinRateSummary) => WinRateSummary) {
  lane?.stop();
  const id = ++runId;
  const pool = simPool();
  const l = pool.lane("grand party");
  lane = l;
  const total = req.battles;
  const m = Math.max(1, Math.min(total, Math.max(Math.ceil(total / SHARE_RUNS), pool.size)));
  let base: WinRateSummary | undefined;
  const partial = new Map<number, WinRateSummary>();
  let finished = 0;
  set({ ...EMPTY, running: true, total, key, t0: performance.now() });
  const show = () => {
    if (id !== runId) return;
    let merged = base;
    for (const s of partial.values()) merged = merged ? merge(merged, s) : s;
    if (merged) set({ summary: merged, done: merged.battles, ...(finished === m ? { running: false } : {}) });
    if (finished === m && lane === l) lane = undefined;
  };
  for (let k = 0; k < m; k++) {
    l.run({ ...req, start: k, step: m }, (s) => { if (id === runId) { partial.set(k, s); show(); } }).then(
      (s) => { if (id !== runId) return; partial.delete(k); base = base ? merge(base, s) : s; finished++; show(); },
      (e: Error) => { if (id !== runId || e.message === STOPPED) return; l.stop(); if (lane === l) lane = undefined; set({ running: false, error: e.message }); },
    );
  }
}

export function stopGpRun() {
  if (!state.running) return;
  runId++;
  lane?.stop();
  lane = undefined;
  set({ running: false });
}

export function clearGpRun() { runId++; lane?.stop(); lane = undefined; set(EMPTY); }
