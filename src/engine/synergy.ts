/**
 * Which units work well together (lab run 4, docs/LAB_RUNS_PLAN.md): 4 million random teams a side of ~195 strong units,
 * all at MAX, fitted with what each unit adds and what each pair adds beyond its two units. synergy.json
 * (scripts/meta/exportSynergy.ts) has per side and unit its own worth and its best partners, in points of win rate. A
 * unit under two ids (twins.ts) is one unit there, under the lowest id.
 */
import file from "./synergy.json";

/** Per unit: its own worth, then its partners as [id, points the pair adds], biggest first. */
export type SynergySide = Record<string, [number, [number, number][]]>;
export interface SynergyFile { atk: SynergySide; def: SynergySide }
const FILE = file as unknown as SynergyFile;

export interface Synergy {
  /** Points of win rate a random team gains with it, whoever it's with. */
  alone: number;
  partners: { id: number; lift: number }[];
  /** The partner it needs: most of its worth comes from playing next to it. */
  relies?: { id: number; lift: number };
}

/** A partner counts as needed when the pair adds at least this much, and at least this many times the unit's own worth. */
const RELIES_MIN = 10, RELIES_TIMES = 2;

/** A unit's synergy on a side; `id` is the one it's counted under (twins.ts sameUnit). Undefined: not measured there. */
export function synergy(side: "atk" | "def", id: number): Synergy | undefined {
  const v = FILE[side][String(id)];
  if (!v) return undefined;
  const partners = v[1].map(([p, lift]) => ({ id: p, lift }));
  const top = partners[0];
  return { alone: v[0], partners, ...(top && top.lift >= RELIES_MIN && top.lift >= RELIES_TIMES * Math.max(0, v[0]) ? { relies: top } : {}) };
}
