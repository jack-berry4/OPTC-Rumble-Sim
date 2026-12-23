import type { EngineId } from "../sim/engine";

/** The Battle engine setting (Global Site Settings; src/sim/engine.ts). Read when a battle or a run starts. */
export const ENGINE_KEY = "rumble-sim-engine-v1";
export const ENGINE_CHOICES: readonly EngineId[] = ["current", "classic"];
/** The setting's buttons: value, label, hover text. */
export const ENGINE_OPTIONS: readonly [EngineId, string, string][] = [
  ["current", "Current", "Built from the game's battle code and captures of real battles. Recommended."],
  ["classic", "Classic", "The engine of version 1.0, built mostly from battle videos. Special effects added to the simulator after it don't work in it."],
];
export function engineChoice(): EngineId {
  try {
    return localStorage.getItem(ENGINE_KEY) === "classic" ? "classic" : "current";
  } catch {
    return "current";
  }
}
