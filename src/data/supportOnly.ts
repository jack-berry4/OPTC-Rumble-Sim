/**
 * Supporters: characters the game marks as support-only (MstCharacter_.isSupportOnly_; Dragon 4567, Garling 4568, Ronja,
 * Biblo ...). They can only be equipped as a support in the main game and can't be put on a Rumble team at all (user
 * 2026-12-30). So they aren't in `db.all`: no search, list, box, generator pool or tier list has them. `db.byId` keeps
 * them for the one place they matter, Assault Rumble's trusty characters (owning one multiplies the score).
 */
import type { UnitRecord } from "./schema";

export function isSupportOnly(r: Pick<UnitRecord, "id"> | undefined): boolean {
  const x = r as { supportOnly?: boolean; game?: { supportOnly?: boolean } } | undefined;
  return !!(x?.supportOnly ?? x?.game?.supportOnly);
}

type Db = { byId: Map<number, UnitRecord> };

/** A list of units without the supporters (the same list when it has none). */
export function noSupporters<M extends { unitId: number }>(db: Db, units: M[]): M[] {
  return units.some((m) => isSupportOnly(db.byId.get(m.unitId))) ? units.filter((m) => !isSupportOnly(db.byId.get(m.unitId))) : units;
}

/** A team with the supporters' places emptied (the same team when it has none). */
export function teamWithoutSupporters<T extends { members: ({ unitId: number } | null)[] }>(db: Db, team: T): T {
  const bad = (m: { unitId: number } | null) => !!m && isSupportOnly(db.byId.get(m.unitId));
  return team.members.some(bad) ? { ...team, members: team.members.map((m) => (bad(m) ? null : m)) } : team;
}
