/** Small field helpers the replay shares with the animated-units layer (src/ui/FieldBattleCanvas.tsx). */
import type { UnitDb } from "../data/unitDb";

/** What a unit is receiving now (the replay's flash / ring), 0-1 through it. */
export type Receiving = Map<string, { kind: "up" | "down" | "hit"; p: number }>;

/** The unit's sprite-animation asset id (MstCharacter_.serverId_), from the unit index. */
export const serverIdOf = (db: UnitDb, unitId: number): number | undefined =>
  (db.byId.get(unitId) as unknown as { serverId?: number } | undefined)?.serverId;

/** The shake a hit gives a unit (the portrait card's, so both move alike). */
export const hitShake = (p: number) => Math.sin(p * Math.PI * 6) * 5 * (1 - p);
