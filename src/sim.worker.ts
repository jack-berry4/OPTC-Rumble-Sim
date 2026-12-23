/// <reference lib="webworker" />
import type { UnitRecord } from "./data/schema";
import { mergeSummaries, simulateGpMany, simulateMany, type RunModeOptions, type Vary, type WinRateSummary } from "./sim/simulate";
import type { GpRunSetup } from "./sim/gpRun";
import type { GlobalRule } from "./engine/rules";
import type { TeamConfig } from "./engine/types";
import { loadEngine, setEngine, type EngineId } from "./sim/engine";

/** One worker's share of a win-rate run: battles start, start + step, start + 2 x step, ... (several workers in parallel). */
export type WorkerRequest = {
  id: number; atk: TeamConfig; def: TeamConfig; battles: number; seed: number; rules: GlobalRule[];
  vary: Vary; start: number; step: number;
  /** Game mode settings (Grand Party / Assault Rumble) and the Assault Rumble scoring. */
  modeOpts?: RunModeOptions;
  /** Just the records of the units in the two teams (workers don't load the whole database). */
  units: UnitRecord[];
  /** Full Grand Party runs instead of battles (`battles` = GP runs; atk / def unused). */
  gpRun?: GpRunSetup;
  /** The Battle engine setting (src/sim/engine.ts); current when left out. */
  engine?: EngineId;
  /** Send progress messages (false: nobody shows this job's progress, so it only sends the result). Default true. */
  progress?: boolean;
};
export type WorkerResponse =
  | { id: number; type: "progress"; done: number; summary: WinRateSummary }
  | { id: number; type: "done"; summary: WinRateSummary }
  | { id: number; type: "error"; message: string };

/** Progress goes out at most every UPDATE_MS, so the page shows the win rate live. */
const UPDATE_MS = 100;

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const { id, atk, def, battles, seed, rules, vary, start, step, units, modeOpts, gpRun, engine, progress = true } = ev.data;
  const db = { byId: new Map(units.map((u) => [u.id, u])) };
  try {
    await loadEngine(engine);
    setEngine(engine); // the battles below run without a break, so no other request can switch it meanwhile
    let merged: WinRateSummary | undefined;
    let last = 0;
    let done = 0;
    for (let i = start; i < battles; i += step) {
      const s = gpRun ? simulateGpMany(db, gpRun, rules, seed, [i]) : simulateMany(db, atk, def, 1, i, rules, seed, vary, modeOpts);
      merged = merged ? mergeSummaries(merged, s) : s;
      done++;
      if (!progress) continue;
      const now = performance.now();
      if (now - last >= UPDATE_MS) {
        last = now;
        self.postMessage({ id, type: "progress", done, summary: merged } satisfies WorkerResponse);
      }
    }
    if (merged) self.postMessage({ id, type: "done", summary: merged } satisfies WorkerResponse);
    else self.postMessage({ id, type: "done", summary: simulateMany(db, atk, def, 0, 0, rules, seed, vary, modeOpts) } satisfies WorkerResponse);
  } catch (e) {
    self.postMessage({ id, type: "error", message: String(e) } satisfies WorkerResponse);
  }
};
