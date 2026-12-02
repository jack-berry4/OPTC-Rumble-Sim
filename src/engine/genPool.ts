/**
 * The team generator's units (docs/PLAN_MODES.md section 3, user 2026-11-30): which copy of a box unit it uses, the
 * low-level copies of death-special units it also tries, support recruits, and bench fillers.
 *
 * - A box can hold several copies of a unit (each scan entry is its own box entry, with its own build). The search uses
 *   the strongest copy whose build is known as the unit's build.
 * - Death-special units go down early on purpose (their special fires on death), so a low-level copy can beat the
 *   built one. With all units: the unit at level 1 everything with its Rumble special / ability maxed. With your box:
 *   an extra copy at a lower level, or a copy of its 5★ form (`sixStarForm`), with that copy's real level and build.
 * - Support recruits: the game's support-only characters (MstCharacter_.isSupportOnly_ -> `game.supportOnly`: Biblo,
 *   Fuga, Ronja... 12 units in 2026-11). They don't do much in battle, but cost 1 and bring their full HP to Assault
 *   Rumble's life score while on the bench. Units without game data: cost 1, 5★ and up, no Rumble special.
 */
import type { UnitRecord } from "../data/schema";
import { fillerHp, memberKey } from "./generator";
import { memberCost } from "./stats";
import type { MemberConfig, TeamConfig } from "./types";

type Db = { byId: Map<number, UnitRecord> };

/** The build fields that make a box entry's build known (not just its unit). */
export const BUILD_KEYS: (keyof MemberConfig)[] = ["level", "llbLevel", "llb", "lbNodes", "lbKey", "rumbleKey", "ccMode", "cc", "potentials", "potentialLevels", "sockets", "specialLevel", "abilityLevel", "mainSpecialLevel", "exact", "illegal"];
export const knownBuild = (m: MemberConfig) => BUILD_KEYS.some((k) => m[k] !== undefined);

/** A known level (undefined: the unit's max). */
const levelOf = (m: MemberConfig) => m.level ?? Infinity;

/** How strong a copy's build is, roughly: level first, then LLB, Limit Break, Rumble key, potentials, sockets. */
export function buildRank(m: MemberConfig): number {
  const lv = Math.min(levelOf(m), 999);
  return lv * 1e7 + (m.llbLevel ?? (m.llb ? 5 : 0)) * 1e6 + (m.lbNodes ?? 99) * 1e4 + (m.rumbleKey ? 5e3 : 0) + (m.potentials ?? 15) * 100 + (m.sockets ?? 25);
}

/** Per unit, the box's strongest copy whose build is known (the one the search uses as the unit's build). */
export function mainCopies(box: MemberConfig[]): Map<number, MemberConfig> {
  const out = new Map<number, MemberConfig>();
  for (const m of box) {
    if (m.boss || !knownBuild(m)) continue;
    const had = out.get(m.unitId);
    if (!had || buildRank(m) > buildRank(had)) out.set(m.unitId, m);
  }
  return out;
}

/** A unit's death-special build without a box: level 1 everything, its Rumble special and ability maxed. */
export const lowBuild = (unitId: number): MemberConfig => ({
  unitId, level: 1, llbLevel: 0, lbNodes: 0, lbKey: false, rumbleKey: false, ccMode: "none", potentials: 0, potentialLevels: [],
  sockets: 0, mainSpecialLevel: 1, specialLevel: 10, abilityLevel: 5,
});

/** Does the unit have a death special ("On Death" in its ability, LLB kit included)? Needs the unit's details. */
export function hasDeathSpecial(db: Db, id: number): boolean {
  const r = db.byId.get(id);
  return !!r?.kit && [r.kit, r.llbKit].some((k) => k?.abilities.some((lv) => lv.some((e) => e.effect === "boon" && (e.attributes as string[] | undefined)?.includes("On Death"))));
}

/**
 * The low-level builds of death-special units to try too (see the module docs). `ids`: the units the search may use;
 * `main`: the copy each uses (box: `mainCopies`). Box: per unit, its lowest-level other copy (a lower level than the
 * main copy's), or else a copy of its 5★ form, if that has a death special too; none: no low build for that unit.
 */
/**
 * `force` (user 2026-12-01, "Also try at low level"): units tried at low level whether or not they have a death
 * special; with the box and no lower copy, at level 1 (the user asked for it).
 */
export function deathSpecialVariants(db: Db, ids: number[], o: { available: "all" | "box"; box: MemberConfig[]; main: Map<number, MemberConfig>; force?: Set<number> }): MemberConfig[] {
  const out: MemberConfig[] = [];
  const seen = new Set<string>();
  const add = (m: MemberConfig) => { const k = JSON.stringify(m); if (!seen.has(k)) { seen.add(k); out.push(m); } };
  for (const id of ids) {
    const forced = !!o.force?.has(id);
    if (!forced && !hasDeathSpecial(db, id)) continue;
    if (o.available === "all") { add(lowBuild(id)); continue; }
    const main = o.main.get(id);
    const own = o.box.filter((m) => !m.boss && m.unitId === id && m !== main && m.level != null && m.level < levelOf(main ?? { unitId: id }));
    const fiveStar = o.box.filter((m) => !m.boss && m.unitId !== id && db.byId.get(m.unitId)?.sixStarForm === id && m.level != null && m !== o.main.get(m.unitId) && hasDeathSpecial(db, m.unitId));
    const pick = (l: MemberConfig[]) => [...l].sort((a, b) => levelOf(a) - levelOf(b))[0];
    const low = pick(own) ?? pick(fiveStar);
    if (low) add(low);
    else if (forced) add(lowBuild(id));
  }
  return out;
}

/** A support recruit (see the module docs) by its light record: cost 1, 5★ and up. Confirm with `isSupportRecruit`. */
export const maybeSupportRecruit = (r: Pick<UnitRecord, "cost" | "stars" | "name">) => r.cost === 1 && parseInt(String(r.stars), 10) >= 5 && !r.name.startsWith("[");
/** A support recruit, with its details loaded: no Rumble special in the game's data (or in its kit). */
export function isSupportRecruit(r: UnitRecord | undefined): boolean {
  if (!r || !maybeSupportRecruit(r)) return false;
  if (r.game) return !!r.game.supportOnly; // the game's own flag (MstCharacter_.isSupportOnly_: 12 units in 2026-11)
  return !!r.kit && r.kit.specials.length === 0;
}

/**
 * Bench fillers for the search: the support recruits given, and (Assault Rumble) the pool's highest-HP units in each
 * cost band (any cost, FILLER_BANDS): a team that spends its cost on the field places can only fit cheap ones on the
 * bench, so each budget has some (`fromPool` in all), highest HP first.
 */
export const FILLER_BANDS = [Infinity, 25, 10, 3];
export function pickFillers(db: Db, pool: MemberConfig[], supports: MemberConfig[], fromPool: number, maxCc?: TeamConfig["maxCc"]): MemberConfig[] {
  const hp = (m: MemberConfig) => fillerHp(db, m, maxCc);
  const byHp = [...pool].sort((a, b) => hp(b) - hp(a));
  const each = Math.ceil(fromPool / FILLER_BANDS.length);
  const top = fromPool > 0 ? FILLER_BANDS.flatMap((max) => byHp.filter((m) => memberCost(db.byId.get(m.unitId), m) <= max).slice(0, each)) : [];
  const keys = new Set<string>();
  return [...supports, ...top].filter((m) => { const k = memberKey(m); if (keys.has(k)) return false; keys.add(k); return true; }).sort((a, b) => hp(b) - hp(a));
}
