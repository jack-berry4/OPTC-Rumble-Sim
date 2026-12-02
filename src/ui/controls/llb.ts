import type { UnitRecord } from "../../data/schema";
import { canLimitBreak, llbTiersOf, maxLevelFor } from "../../engine/stats";
import type { SegOption } from "./Segmented";

/** What the Rumble kit gains at exactly this LLB level ("ability", "special", ...), for units with LLB upgrades. */
export function llbGains(unit: Pick<UnitRecord, "llbKit" | "llbTiers">, llb: number): string[] {
  if (!unit.llbKit) return [];
  const t = llbTiersOf(unit as UnitRecord);
  const parts: [string, number][] = [["ability", t.ability], ["special", t.special], ["resistances", t.resilience]];
  if (unit.llbKit.superSpecial) parts.push(["super special", t.superSpecial]);
  return parts.filter(([, at]) => at === llb).map(([n]) => n);
}

/**
 * The LLB picker's buttons, 0-5: each says the highest level it allows and what it upgrades in the Rumble kit.
 * A unit that can't be Level Limit Broken (max level under 99) only has 0.
 */
export function llbOptions(unit: UnitRecord, custom = false): SegOption<number>[] {
  const can = custom || canLimitBreak(unit);
  return [0, 1, 2, 3, 4, 5].map((i) => {
    const gains = llbGains(unit, i);
    const lv = custom ? Math.max(unit.maxLevel, 99) + [0, 6, 11, 21, 31, 51][i]! : maxLevelFor(unit, i);
    return {
      value: i,
      disabled: !can && i > 0,
      mark: gains.length > 0,
      title: !can && i > 0 ? "Only units with max level 99 can be Level Limit Broken" : `LLB ${i}: max level ${lv}${gains.length ? `. Upgrades the Rumble ${gains.join(", ")}` : ""}`,
    };
  });
}
