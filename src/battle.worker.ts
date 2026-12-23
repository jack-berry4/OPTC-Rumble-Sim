/// <reference lib="webworker" />
/**
 * One battle with its replay, off the page's thread (2026-12-22: "Run battle" held the page for about half a second
 * while it played). The same engine and records as on the page, so the battle is the same. Its frames are compacted
 * here (src/sim/compactFrames.ts) and sent in parts of FRAMES_PER_PART, so the page never stops long to read them
 * (one 10 MB message took the page 150-250 ms to read; a part about 20 ms). Shared parts stay shared within a part.
 */
import type { UnitRecord } from "./data/schema";
import type { TeamConfig } from "./engine/types";
import type { Frame, SimOptions, SimResult } from "./sim/types";
import { compactFrames } from "./sim/compactFrames";
import { loadEngine, runBattle, setEngine, type EngineId } from "./sim/engine";

export type BattleRequest = { id: number; atk: TeamConfig; def: TeamConfig; opts: SimOptions; units: UnitRecord[]; engine?: EngineId };
export type BattleResponse =
  | { id: number; frames: Frame[] }
  /** The result without its frames (they came before, in order). */
  | { id: number; result: SimResult }
  | { id: number; error: string };

const FRAMES_PER_PART = 100;

self.onmessage = async (ev: MessageEvent<BattleRequest>) => {
  const { id, atk, def, opts, units, engine } = ev.data;
  try {
    await loadEngine(engine);
    setEngine(engine);
    const result = runBattle({ byId: new Map(units.map((u) => [u.id, u])) }, atk, def, opts);
    const frames = compactFrames(result.frames);
    for (let i = 0; i < frames.length; i += FRAMES_PER_PART) self.postMessage({ id, frames: frames.slice(i, i + FRAMES_PER_PART) } satisfies BattleResponse);
    self.postMessage({ id, result: { ...result, frames: [] } } satisfies BattleResponse);
  } catch (e) {
    self.postMessage({ id, error: String(e) } satisfies BattleResponse);
  }
};
