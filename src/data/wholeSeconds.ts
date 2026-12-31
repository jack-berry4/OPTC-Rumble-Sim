import type { ResolvedRumbleKit } from "./schema";

/**
 * Abilities whose "first N s of battle" lasts through second N (until N + 1), and whose "after N s" starts at N + 1:
 * the game counts whole seconds, and its data says "N or less" / "more than N" for these units and "less than N" /
 * "N or more" for the others; its text, and OPTC-DB, say the same for both (2026-12-30).
 */
const BASE = new Set([
  1925, 1926, 2160, 2161, 2699, 2700, 2933, 3240, 3252.1, 3252.2, 3253.1, 3253.2, 3277, 3278, 3281, 3282, 3284,
  3286, 3292, 3332, 3356, 3357, 3362, 3365, 3366, 3367, 3370, 3371, 3372, 3393, 3409, 3416, 3610, 3611, 3675,
  3676, 3677, 3703, 3779, 3780, 3805, 3808, 3809, 3816, 3828, 3992, 3993, 4033, 4038, 4039, 4080, 4101, 4102,
  4107, 4108, 4128, 4151, 4185, 4217, 4218.1, 4219.1, 4220, 4221, 4256, 4257, 4264, 4288, 4291, 4292, 4307, 4321,
  4322, 4366, 4379, 4380, 4392, 4410, 4432, 4483, 4487, 4505, 4511, 4563, 4564, 4579, 4611, 4613, 4629, 4630,
  4635, 4636, 4640, 4663,
]);
const LLB = new Set([
  870, 1663, 1751, 1794, 1816, 1922, 2034, 2074, 2195, 2363, 2444, 2814, 3061, 3062, 3063, 3125, 3130, 3206,
  3240, 3292, 3393, 3409, 3448, 3703, 3805, 3828, 4080, 4217, 4256, 4257, 4288, 4307, 4321, 4322, 4410, 4505,
  4613, 4635,
]);

export function wholeSeconds(id: number, kit: ResolvedRumbleKit, llb: boolean) {
  if (!(llb ? LLB : BASE).has(id)) return;
  for (const e of kit.abilities.flat()) {
    const c = e.condition;
    if (c?.type === "time" && (c.comparator === "first" || c.comparator === "after")) e.condition = { ...c, whole: true };
  }
}
