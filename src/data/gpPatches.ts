import type { Condition, Effect, ResolvedRumbleKit } from "./schema";

/**
 * Grand Party corrections to the OPTC-DB data, from the game's own GP text (MstPiratesGpAbility_ /
 * MstPiratesGpAbilityEffect_, checked 2026-11-30 with scripts/check-gp.ts). Only differences the game's text states
 * plainly are fixed: burst uses, burst conditions, target counts, levels / chances / amounts per level. Each patch
 * replaces the parts it changes (never edits shared objects in place), so running it twice changes nothing more.
 */
type Patch = (kit: ResolvedRumbleKit) => void;

/** Burst uses at every level. */
const uses = (n: number): Patch => (kit) => { kit.gpSpecials = kit.gpSpecials?.map((s) => ({ ...s, uses: n })); };
/** The burst condition, changed. */
const cond = (patch: Partial<Condition> & Record<string, unknown>): Patch => (kit) => {
  kit.gpConditions = kit.gpConditions?.map((c, i) => (i === 0 ? ({ ...c, ...patch } as Condition) : c));
};
/** One burst effect (by its place in the list), changed at each level (`f` gets the level 1-5). */
const burstPart = (index: number, f: (e: Effect, level: number) => Effect): Patch => (kit) => {
  kit.gpSpecials = kit.gpSpecials?.map((s, lv) => ({ ...s, effects: s.effects.map((e, i) => (i === index ? f(e, lv + 1) : e)) }));
};
/** The burst effects, rebuilt at each level. */
const burst = (f: (effects: Effect[], level: number) => Effect[]): Patch => (kit) => {
  kit.gpSpecials = kit.gpSpecials?.map((s, lv) => ({ ...s, effects: f(s.effects, lv + 1) }));
};
const per = (values: number[]) => (level: number) => values[Math.min(values.length, level) - 1]!;
const all = (...ps: Patch[]): Patch => (kit) => { for (const p of ps) p(kit); };

const PATCHES: [number[], Patch][] = [
  // burst uses (game: burstLimit_ at every level)
  [[3721], uses(2)], // Uta - Demon King Calling Song: 2 (data 1)
  [[3705, 3706], uses(2)], // Luffy - A Friend's Promise: 2 (data 1)
  [[3791, 3792], all(uses(3), // Nico Robin - Demonio: 3 (data 2); "targets 3 enemies for Leader base ATK x 5 damage 2 times"
    burstPart(1, (e) => ({ ...e, repeat: 2, targeting: { ...e.targeting!, count: 3 } })))],
  [[3744, 3745], uses(2)], // Kin'emon & Denjiro & Ashura Doji & Dogstorm: 2 (data 1)
  // Kizaru & Fujitora: 4 uses (data 2); GP ability level 2: INT Special CT up Lv.1 (data 2)
  [[3994, 3995], all(uses(4), (kit) => {
    kit.gpAbilities = kit.gpAbilities?.map((lv, i) => (i === 1 ? lv.map((e) => (e.effect === "buff" && e.attributes?.length === 1 && e.attributes[0] === "Special CT" ? { ...e, level: 1 } : e)) : lv));
  })],
  // burst conditions
  [[3810, 3811], cond({ count: 5 })], // Rayleigh & Gaban: "When team uses Rumble Special 5 times" (data 6)
  // Shanks & Buggy: "After dealing 55,000 damage" (data 50,000); PSY / INT ATK, DEF down for 12-20 s (data 22-30 s)
  [[3909, 3910], all(cond({ count: 55000 }), burstPart(1, (e, lv) => ({ ...e, duration: per([12, 14, 16, 18, 20])(lv) })))],
  // Blackbeard: "After 40 s of battle" (data 50); Haste 60-100% (data 60% at every level)
  [[4099, 4100], all(cond({ count: 40 }), burstPart(2, (e, lv) => ({ ...e, chance: per([60, 70, 80, 90, 100])(lv) })))],
  [[3608, 3609], cond({ attack: "Power" })], // "After 5 power attacks" (data: Full attacks)
  [[3877, 3878], cond({ attack: "Power" })], // "After 5 power attacks" (data: Full attacks)
  [[3895, 3896], cond({ team: "enemies" })], // "When enemy uses Rumble Special 7 times" (data: the crew's)
  // Shanks - Impeding Savior: "After 15 normal attacks" (data: any non-special attack); Paralysis on 3 low-HP enemies (data 1)
  [[3694, 3695], all(cond({ attack: "Normal" }), burstPart(1, (e) => ({ ...e, targeting: { ...e.targeting!, count: 3 } })))],
  // Robin & Koala: "When 4 teammates are defeated" (data: enemies); Paralysis on all enemies (data 2); DEF down on
  // Free Spirit / Driven (data: Free Spirit only)
  [[3921, 3922], all(cond({ team: "crew" }),
    burstPart(1, (e) => ({ ...e, targeting: { targets: ["enemies"] } })),
    burstPart(2, (e) => ({ ...e, targeting: { ...e.targeting!, targets: ["Free Spirit", "Driven"] } })))],
  // Zoro & Sanji: the team's DEF up has no condition in the game, and "targets 2 enemies for Leader base ATK x 1-5
  // damage" is missing from the data
  [[4061, 4062], burst((effects, lv) => {
    const [def, ...rest] = effects;
    if (!def || rest.some((e) => e.effect === "damage" && e.leader)) return effects;
    const { condition: _c, ...plain } = def;
    void _c;
    return [plain, { effect: "damage", type: "atkbase", leader: true, amount: lv, targeting: { targets: ["enemies"], count: 2 } }, ...rest];
  })],
  // Vegapunk "Lilith": Cerebral / Shooter ATK, SPD up Lv.3-7 (data 3, 3, 4, 5, 6)
  [[4081, 4082], burstPart(2, (e, lv) => ({ ...e, level: per([3, 4, 5, 6, 7])(lv) }))],
  // Buggy & Crocodile & Mihawk: Haste 60-100% (data 60% at every level)
  [[4110, 4111], burstPart(1, (e, lv) => ({ ...e, chance: per([60, 70, 80, 90, 100])(lv) }))],
  // Luffy - Memories: damage to 3 enemies with high Special CT (data 1)
  [[4162], burstPart(0, (e) => ({ ...e, targeting: { ...e.targeting!, count: 3 } }))],
  // Nami - Memories: ATK up on 3 teammates (data 1)
  [[4186], burstPart(0, (e) => ({ ...e, targeting: { ...e.targeting!, count: 3 } }))],
  // Nico Robin - Memories: Special CT 10-30% delay (data 6-10%)
  [[4187], burstPart(3, (e, lv) => ({ ...e, amount: per([10, 15, 20, 25, 30])(lv) }))],
  // Gunko (Imu Possessed): Ability Bind on "enemies with Confusion" (data: with Confusion Evasion)
  [[4663], burstPart(0, (e) => ({ ...e, targeting: { ...e.targeting!, status: ["Confusion"] } as Effect["targeting"] }))],
  // VS units (the game's one GP kit has a part per side, "A/B"): Kaido VS Yamato's second part hits "3 high DEF
  // enemies" (data: highest ATK); Shanks VS Kid's second part fills "When team uses Rumble Special 6 times" (data: enemy)
  [[3787.2, 3788.2], burstPart(0, (e) => ({ ...e, targeting: { ...e.targeting!, stat: "DEF" } }))],
  [[4230.2, 4231.2], cond({ team: "crew" })],
  // St. Shamrock: the Leader base ATK x 4-12 spread damage is under "When remaining time is more than 40 s", like the
  // HP cut (data: always)
  [[4611], burstPart(1, (e) => ({ ...e, condition: { type: "time", comparator: "first", count: 60 } as Condition }))],
  // Luffy & Straw Hat Pirates: GP ability level 1, Free Spirit ATK, RCV, SPD up Lv.1 (data 2)
  [[3514, 3515], (kit) => {
    kit.gpAbilities = kit.gpAbilities?.map((lv, i) => (i === 0 ? lv.map((e) => ((e.targeting?.targets as string[] | undefined)?.includes("Free Spirit") && e.effect === "buff" ? { ...e, level: 1 } : e)) : lv));
  }],
];

export const GP_PATCHES: Record<number, Patch> = Object.fromEntries(PATCHES.flatMap(([ids, p]) => ids.map((id) => [id, p])));
