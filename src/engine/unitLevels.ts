/**
 * Which units a search tries, in three levels (user, 2026-12-18):
 * 1 "core": the most relevant ones, enough for most searches: every 5★+ unit since CORE_SINCE, plus the few older ones
 *   that still see a lot of play (PLAYED) or carry the meta run's best teams.
 * 2 "wide": every unit with a chance, for an account without many of the newest ones: also every Rumble legend and
 *   Rumble rare recruit, the bigger units of the last years, rare recruits since kits work with tags, and everything
 *   the meta run rated useful. No old legends, hardly any older rare recruits.
 * 3 "all": every unit with a Rumble kit (a Rumble special or ability).
 * Units released later join by themselves. How the lists were chosen: docs/UNIT_LEVELS.md.
 */
import type { UnitRecord } from "../data/schema";
import { META, metaUnit, metaUnits, type MetaSide } from "./meta";
import { sameUnit } from "./twins";

export type UnitLevel = "core" | "wide" | "all";
type Unit = UnitRecord & { released?: string; noKit?: boolean };
type Db = { all: UnitRecord[]; byId: Map<number, UnitRecord> };

/** Units from this day on are core. */
export const CORE_SINCE = "2026-06-01";
/** Legends, Sugo-Fest exclusives, anniversary and Treasure Map / Kizuna units from this day on are wide. */
export const WIDE_SINCE = "2024-01-01";
/** ...and rare recruits from this day on: since May 2025 most new kits work with tags ([Navy], [Straw Hat Pirates]...). */
export const TAG_KITS_SINCE = "2025-05-01";
/** Older units that still see a lot of play, however the simulator rates them (twins: the lowest id). */
export const PLAYED = [
  3360, // Rockstar
  3637, // Charlotte Smoothie
  4109, // S-Hawk
  4132, // S-Shark
  4217, // Fleet Admiral Sakazuki
  4248, // San Juan Wolf
  4267, // Kaido & King
  4268, // Big Mom & Katakuri
  4291, // Sabo
  4306, // Bartholomew Kuma
  4307, // Usopp & Dr. Vegapunk "Lilith the Evil"
  4321, // Kuzan
  4322, // Luffy & Lucci
  4369, // Tony Tony Chopper
  4431, // Jinbe
  4451, // St. Topman Warcury
  4453, // St. Marcus Mars
  4482, // Master Caesar Clown
  4490, // Luffy & Bonney
  4492, // Bartholomew Kuma
  4520, // Ulti & Page One
  4522, // Blackbeard & Kuzan
  4528, // Prince Grus
  4529.1, // Roronoa Zoro
  4541, // Rob Lucci
  4543, // Kaku
  4547, // Beckman & Yasopp
  4556, // Portgas D. Ace
  4557, // Monkey D. Luffy
  4559, // Red-Haired Shanks
  4561, // Blackbeard
  4563, // Buggy the Genius Jester
  4571, // Imu
  4575, // St. Ethanbaron V. Nusjuro
  4576, // St. Mars & St. Saturn
  4577, // St. Peter & St. Warcury
  4586, // Usopp
];
/** A unit in at least this share of the meta run's winning mix (Assault: of its boss teams' best teams) is core too. */
const CORE_MIX = { atk: 0.1, def: 0.1, assault: 0.04 } as const;

const STARS = new Set(["5", "5+", "6", "6+"]);
export const hasRumbleKit = (u: Unit) => (u.noKit !== undefined ? !u.noKit : u.kit ? u.kit.specials.length > 0 || u.kit.abilities.length > 0 : true);
const releasedOf = (u: Unit) => u.released ?? u.game?.released ?? "";

/** Share of the winning mix per unit id. */
function mixShare(side: MetaSide): Map<number, number> {
  const comps = side === "assault" ? META.assault.map((a) => ({ units: a.units, w: 1 })) : META.comps[side].map((c) => ({ units: c.units, w: c.weight ?? 0 }));
  const total = comps.reduce((s, c) => s + c.w, 0) || 1;
  const out = new Map<number, number>();
  for (const c of comps) for (const id of new Set(c.units.filter((k): k is string => !!k).map(metaUnit))) out.set(id, (out.get(id) ?? 0) + c.w / total);
  return out;
}

/** The units of a level for a side (each level holds the ones before it). */
export function unitsOfLevel(db: Db, level: UnitLevel, side: MetaSide): Set<number> {
  const real = (db.all as Unit[]).filter((u) => !u.name.startsWith("[") && u.id < 5013 && hasRumbleKit(u));
  if (level === "all") return new Set(real.map((u) => u.id));
  const same = sameUnit(db);
  const ids = new Set(PLAYED);
  const sides: MetaSide[] = side === "assault" ? ["atk", "def", "assault"] : ["atk", "def"];
  for (const s of sides) for (const [id, m] of mixShare(s)) if (m >= CORE_MIX[s]) ids.add(same(id));
  if (level === "wide") for (const s of sides) for (const id of metaUnits(s)) ids.add(same(id));
  const fits = (u: Unit) => {
    if (ids.has(same(u.id))) return true;
    if (!STARS.has(String(u.stars))) return false;
    const r = releasedOf(u);
    if (r >= CORE_SINCE) return true;
    if (level === "core") return false;
    if (u.keyGroup === "rumbleLegend" || u.keyGroup === "rumbleRR") return true;
    return r >= (u.keyGroup === "rr" ? TAG_KITS_SINCE : WIDE_SINCE);
  };
  const out = new Set(real.filter(fits).map((u) => u.id));
  // a VS unit: both halves
  for (const u of real) if (u.id % 1 && out.has(u.id)) for (const v of real) if (v.id % 1 && Math.floor(v.id) === Math.floor(u.id)) out.add(v.id);
  return out;
}
