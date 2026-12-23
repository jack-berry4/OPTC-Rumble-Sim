/**
 * The Rumble key of each origin group, for the Tier List (user 2026-12-23: "show the boosts you would get from that key
 * and the resource cost"). From the game's own data (MstPiratesLimitBreak_ and MstPiratesLimitBreakRecipe_, read
 * 2026-12-23): per key tier the stat boosts, the level it needs and what it costs. The key ability's damage numbers
 * are per group (KEY_BONUS, src/engine/stats.ts); whom they apply to differs per unit.
 */
import type { KeyGroup } from "../data/schema";
import { KEY_BONUS } from "./stats";

export interface KeyCost {
  /** The key item and how many: "Guiding Key: Rainbow" ×2 etc. */
  key: string; keys: number;
  /** Guiding Stone Jewels (of the unit's color) and Training Drink L. */
  jewels: number; drinks: number;
  minLevel: number;
}

const RAINBOW = "Guiding Key: Rainbow", GOLD = "Guiding Key", SILVER = "Guiding Key: Silver";
/** The game's key tiers (serverId) and their recipes. */
const TIER_COST: Record<number, KeyCost> = {
  1000: { key: RAINBOW, keys: 2, jewels: 100, drinks: 40, minLevel: 120 },
  1010: { key: RAINBOW, keys: 2, jewels: 100, drinks: 40, minLevel: 120 },
  1020: { key: RAINBOW, keys: 1, jewels: 80, drinks: 30, minLevel: 120 },
  1030: { key: RAINBOW, keys: 1, jewels: 80, drinks: 30, minLevel: 120 },
  1040: { key: RAINBOW, keys: 1, jewels: 60, drinks: 20, minLevel: 120 },
  1050: { key: RAINBOW, keys: 1, jewels: 60, drinks: 20, minLevel: 120 },
  2010: { key: GOLD, keys: 1, jewels: 40, drinks: 15, minLevel: 120 },
  2020: { key: SILVER, keys: 1, jewels: 20, drinks: 10, minLevel: 120 },
  100000: { key: SILVER, keys: 1, jewels: 20, drinks: 10, minLevel: 99 },
};
/** Each group's usual key tier (most of its units; a few units of a group have another one). */
const GROUP_TIER: Record<KeyGroup, number> = {
  super: 1000, anni: 1010, rumbleLegend: 1030, legend: 1040, tmKizuna: 1050, rumbleRR: 2010, rr: 2020,
};

export interface GroupKey { cost: KeyCost; boosts: string[]; ability: string }

const pct = (x: number) => Math.round(x * 100);
/** The usual Rumble key of a group: its boosts in words and its cost. */
export function groupKey(g: KeyGroup): GroupKey {
  const b = KEY_BONUS[g];
  const boosts = [`HP +${pct(b.hp)}%`, `ATK +${pct(b.atk)}%`, `RCV +${pct(b.rcv)}%`, `DEF +${pct(b.def)}%`, `SPD +${pct(b.spd)}%`];
  if (b.ct) boosts.push(`special charges ${pct(b.ct)}% faster`);
  const parts = [b.taken ? `${pct(b.taken)}% less damage taken` : "", b.dealt ? `${pct(b.dealt)}% more damage dealt` : ""].filter(Boolean);
  return { cost: TIER_COST[GROUP_TIER[g]]!, boosts, ability: parts.length ? `${parts.join(" and ")}, against the colors or classes its key names` : "" };
}
