/**
 * Is a unit worth getting? (lab run H3, docs/RUNS_2026-12-22.md; scripts/meta/exportBoxValue.ts). For sampled player
 * boxes, smaller and bigger, with builds as accounts have them: how much the best team the box can make gains when the
 * unit (at MAX) is added, in points of win rate against the box's frontier (the league teams and single matches its
 * first best team beats 10-90% of the time: the opponents where a better team shows); a unit the box would bench adds
 * 0. Also how often a box that owns it puts it in its best team. A unit under two ids (twins.ts) is one unit, under the lowest id.
 */
import file from "./box-value.json";

/** Per unit: [gain for smaller boxes, gain for bigger boxes, boxes measured, share of owning boxes' best teams with it (-1: none owned)]. */
type Row = [number, number, number, number];
interface BoxValueFile { generated: string; atk: Record<string, Row>; def: Record<string, Row> }
const FILE = file as unknown as BoxValueFile;

export interface BoxValue { small: number; big: number; boxes: number; inBest?: number }

export function boxValue(side: "atk" | "def", id: number): BoxValue | undefined {
  const v = FILE[side]?.[String(id)];
  if (!v) return undefined;
  return { small: v[0], big: v[1], boxes: v[2], ...(v[3] >= 0 ? { inBest: v[3] } : {}) };
}

export const hasBoxValues = () => Object.keys(FILE.atk ?? {}).length > 0;
