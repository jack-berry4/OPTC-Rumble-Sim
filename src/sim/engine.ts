/**
 * Which battle engine plays the battles (Jack, 2026-12-21): "current" (battle.ts, the game's own timing) or "classic"
 * (battleClassic.ts, frozen as it was before the rebuild of 2026-12-20; re-evaluate by 1.2.0). Every battle on the site
 * goes through `runBattle`: single battles on the page, and win-rate runs, the team generator, Assault and Grand Party
 * in the workers (each request says which engine). The classic engine loads only when it is picked.
 */
import { simulateBattle } from "./battle";

export type EngineId = "current" | "classic";
export const ENGINES: readonly EngineId[] = ["current", "classic"];

type Sim = typeof simulateBattle;
let classic: Sim | undefined;
let engine: EngineId = "current";

/** Loads an engine's code (the classic one the first time it is picked). */
export async function loadEngine(e: EngineId | undefined): Promise<void> {
  if (e === "classic") classic ??= (await import("./battleClassic")).simulateBattle as unknown as Sim;
}
/** Picks the engine for the battles that follow; call it right before them, after `loadEngine` (a worker may get
 *  requests for both engines one after the other). */
export function setEngine(e: EngineId | undefined): void {
  engine = e === "classic" && classic ? "classic" : "current";
}
export const engineInUse = (): EngineId => engine;

/** One battle on the engine in use. */
export const runBattle: Sim = (...args) => (engine === "classic" && classic ? classic(...args) : simulateBattle(...args));
