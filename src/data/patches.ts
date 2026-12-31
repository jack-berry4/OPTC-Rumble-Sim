import { GP_PATCHES } from "./gpPatches";
import type { ResolvedRumbleKit } from "./schema";

/**
 * Corrections to the optc-db Rumble data, from the game itself (user's screenshots / in-game text). Applied to both the
 * resolved kit and the LLB kit of a unit id when the database is built.
 *
 * History: Kizaru 3704's Shooter HP up was once patched in here; it is in the data already, in his LLB ability (he is
 * LLB 4 in test run 6, so the LLB ability and special are active: KIZARU_ATTACKERS.llbLevel).
 */
export const KIT_PATCHES: Record<number, (kit: ResolvedRumbleKit) => void> = {
  // 4114 / 4115: the site's "When there is 6 or remaining crew members remaining" (data: comparator "remaining", i.e.
  // 6 or fewer) is "6 or MORE crew members remaining"; in game: "if the current team is 6 teammates or more" (user,
  // 2026-11-13). 4114 (the same unit before evolving) has the same text and data.
  4114: (kit) => sixOrMoreRemaining(kit),
  4115: (kit) => sixOrMoreRemaining(kit),
  // "after receiving healing, up to N times": the game's trigger 16 (being healed), which optc-db writes as the
  // "heal" trigger (= this unit heals; the game's 15). Every "heal" trigger of these units is a 16 in the game data
  // (audit 2026-12-14, docs/AUDIT_ABILITIES.md; Crocodile's text says "when healing" but his data is 16).
  // Ace 4556: the game's resistance has "reduce fixed damage by 70%" (ArenaAbility::DamageFixedReduction 0.7), which
  // optc-db leaves out (audit 2026-12-14; his other form 4558 has it)
  4556: (kit) => { if (!kit.resilience.some((r) => "attribute" in r && (r.attribute as string) === "Fixed Damage")) kit.resilience.push({ attribute: "Fixed Damage", percentage: 70, type: "dmgtype" } as unknown as (typeof kit.resilience)[number]); },
  // Buggy 4563 / 4564 (audit 2026-12-14, docs/AUDIT_ABILITIES.md / AUDIT_SPECIALS.md): ability "when remaining time
  // is 90 s or more, when appearing on the field, self Special CT 50% reduction" = the first 10 s (optc-db: first 90;
  // game data {"type": 2, "value_greater_than_or_equal_to": 90}; Jack checked in game: no 50% entering after 10 s);
  // special "when remaining time is more than 30 s, ... ATK Up, SPD Up, Special CT Speed Up (100 s)" = the first 70 s
  // (optc-db: first 30)
  4563: (kit) => { firstSeconds(kit, 90, 100 - 90); firstSeconds(kit, 30, 100 - 30); },
  4564: (kit) => { firstSeconds(kit, 90, 100 - 90); firstSeconds(kit, 30, 100 - 30); },
  // Dorry & Broggy 4436: ability "when remaining time is more than 40 s, self DEF Up, Special CT Speed Up" = the first
  // 60 s (optc-db: first 40; game data 2026-12-30)
  4436: (kit) => firstSeconds(kit, 40, 100 - 40),
  // Atlas 4487: "after 40 s, Cerebral/Free Spirit class [Straw Hat Pirates] [Vegapunk] [Bonney Pirates] [Paramythia-type]
  // teammates": the class goes with all four tags (optc-db: only with the first; game data 2026-12-30)
  4487: (kit) => {
    for (const e of kit.abilities.flat()) if (e.targeting?.targets.some((t) => (t as string) === "Cerebral/Free Spirit [Straw Hat Pirates]"))
      e.targeting = { ...e.targeting, targets: e.targeting.targets.map((t) => (t.startsWith("[") ? `Cerebral/Free Spirit ${t}` : t)) as typeof e.targeting.targets };
  },
  // From the game's own ability data (audit 2026-12-31), where OPTC-DB says something else:
  // Law 1580 / 1581: no Special Bind resistance
  ...Object.fromEntries([1580, 1581].map((id) => [id, (kit: ResolvedRumbleKit) => { kit.resilience = kit.resilience.filter((r) => (r as { attribute?: string }).attribute !== "Special Bind"); }])),
  // Kaido 3134.1 / 3135.1: all four boosts are for himself
  ...Object.fromEntries([3134.1, 3135.1].map((id) => [id, (kit: ResolvedRumbleKit) => { for (const e of kit.abilities.flat()) if (e.targeting) e.targeting = { ...e.targeting, targets: ["self"] }; }])),
  // Shanks 3354.2 / 3355.2: DEF up below 50% HP (not 30%)
  ...Object.fromEntries([3354.2, 3355.2].map((id) => [id, (kit: ResolvedRumbleKit) => {
    for (const e of kit.abilities.flat()) { const c = e.condition as { type?: string; stat?: string; count?: number } | undefined; if (c?.type === "stat" && c.stat === "HP" && c.count === 30) e.condition = { ...c, count: 50 } as typeof e.condition; }
  }])),
  // Special CT amounts per ability level (OPTC-DB rounds them down)
  ...Object.fromEntries([3636, 3637, 3771, 3772].map((id) => [id, (kit: ResolvedRumbleKit) => ctAmounts(kit, [10, 12.5, 15, 17.5, 20])])),
  4319: (kit) => ctAmounts(kit, [3.5, 4.5, 5.5, 6.5, 7.5]),
  // Yamato 3787.2 / 3788.2: the enemies' debuffs only in the first 30 s
  ...Object.fromEntries([3787.2, 3788.2].map((id) => [id, (kit: ResolvedRumbleKit) => {
    for (const e of kit.abilities.flat()) if (e.effect === "debuff" && !e.condition) e.condition = { type: "time", comparator: "first", count: 30, whole: true } as unknown as typeof e.condition;
  }])),
  // Hancock & sisters 4506: with "Monkey D. Luffy" as an ENEMY
  4506: (kit) => { for (const e of kit.abilities.flat()) if ((e.condition as { type?: string } | undefined)?.type === "character") e.condition = { ...e.condition, team: "enemies" } as typeof e.condition; },
  // Gin 4178: Don Krieg is called "Krieg" in the family list
  4178: (kit) => {
    for (const e of kit.abilities.flat()) { const c = e.condition as { families?: string[] } | undefined; if (c?.families?.includes("Don Krieg")) e.condition = { ...c, families: [...c.families, "Krieg"] } as typeof e.condition; }
  },
  // Luffy & Law 4475: a lost bracket ("Straw Hat Pirates]")
  4475: (kit) => { for (const e of allEffects(kit)) if (e.targeting?.targets) e.targeting = { ...e.targeting, targets: e.targeting.targets.map((t) => ((t as string) === "Straw Hat Pirates]" ? "[Straw Hat Pirates]" : t)) as typeof e.targeting.targets }; },
  4685: (kit) => { ctAmounts(kit, [1, 1.5, 2, 2.5, 3]); },
  ...Object.fromEntries([3482, 3483, 4274, 4571, 4647].map((id) => [id, (kit: ResolvedRumbleKit) => receivesHealing(kit)])),
};

// Grand Party corrections from the game's GP text (src/data/gpPatches.ts), after a unit's own patch
for (const [id, gp] of Object.entries(GP_PATCHES)) {
  const own = KIT_PATCHES[Number(id)];
  KIT_PATCHES[Number(id)] = own ? (kit) => { own(kit); gp(kit); } : gp;
}

/** Corrections to the LLB kit alone, from the game's data (audit 2026-12-31). */
export const LLB_PATCHES: Record<number, (kit: ResolvedRumbleKit) => void> = {
  // charge times at LLB 4
  459: (kit) => { for (const s of kit.specials) s.cooldown = 39; },
  1707: (kit) => { for (const s of kit.specials) s.cooldown = 40; },
  2357: (kit) => { for (const s of kit.specials) s.cooldown = 35; },
  // Hancock & Nami & Robin's GP special at LLB 2: "After receiving damage 12 times"
  3613: (kit) => { kit.gpConditions = [{ type: "hitreceived", count: 12 } as unknown as NonNullable<ResolvedRumbleKit["gpConditions"]>[number]]; },
  // SPD / HP Lv.1 at ability level 1
  2074: (kit) => { for (const e of kit.abilities[0] ?? []) if (e.attributes?.includes("SPD")) e.level = 1; },
};

/** Corrections to the kit without LLB alone: Nami 2940 raises SPD, Usopp 2942 Accuracy (OPTC-DB has them swapped). */
export const BASE_PATCHES: Record<number, (kit: ResolvedRumbleKit) => void> = {
  2940: (kit) => swapAttribute(kit, "Accuracy", "SPD"),
  2942: (kit) => swapAttribute(kit, "SPD", "Accuracy"),
};

/**
 * Units before their last evolution that OPTC-DB gives the evolved form's LLB kit: in the game Level Limit Break changes
 * nothing in their Rumble kit (docs/AUDIT_ABILITIES.md; rechecked 2026-12-31).
 */
export const NO_LLB_KIT = new Set([
  458, 577, 719, 869, 1034, 1120, 1403, 1750, 1762, 1793, 1831, 1950, 2073, 2098, 2112, 2298, 2329, 2361, 2671, 2775,
  2937, 2939, 2941, 2943, 2945, 2947, 2949, 2951, 2959, 3306, 3337, 3453, 3471, 3612, 3754,
]);

/** Tags that OPTC-DB lacks or has too many of, for multi-character units (the game's list; audit 2026-12-31). */
const WARLORDS = "Former / Seven Warlords of the Sea", ROGER = "Former / Roger Pirates";
export const TAG_PATCHES: Record<number, { add?: string[]; remove?: string[] }> = {
  2399: { add: ["Great Prison Impel Down Arc", "Logia-type / Devil Fruit User", "Paramythia-type / Devil Fruit User"] },
  2867: { add: ["Buggy Pirates", "East Blue Arc", "Paramythia-type / Devil Fruit User"] },
  2532: { add: ["Straw Hat Pirates", "Mokomo Dukedom", "Whole Cake Island Arc", "Mink", "Zoan-type / Devil Fruit User"] },
  2552: { add: ["Former / Navy", "Navy Vice Admiral", "Navy Admiral"] },
  2534: { remove: [WARLORDS] }, 3971: { remove: [WARLORDS] }, 4550: { remove: [WARLORDS] },
  2862: { remove: [ROGER] }, 3845: { remove: [ROGER] },
};
export const patchedTags = (id: number, tags: string[]): string[] => {
  const p = TAG_PATCHES[id];
  return p ? [...new Set([...tags.filter((t) => !p.remove?.includes(t)), ...(p.add ?? [])])] : tags;
};

/** Units whose regular attacks go for the highest HP, not the nearest (the game's target rule; audit 2026-12-31). */
const HIGHEST_HP = new Set([669]);
export function patchTarget(id: number, kit: ResolvedRumbleKit) {
  if (HIGHEST_HP.has(id)) kit.target = { comparator: "highest", criteria: "HP" };
}

/** Special CT amounts of the triggered effects, per ability level. */
function ctAmounts(kit: ResolvedRumbleKit, by: number[]) {
  kit.abilities.forEach((level, i) => {
    for (const e of level) if ((e.effect === "recharge" || e.effect === "hinderance") && (e.condition as { type?: string } | undefined)?.type === "trigger") e.amount = by[i] ?? e.amount;
  });
}

function swapAttribute(kit: ResolvedRumbleKit, from: string, to: string) {
  for (const e of kit.abilities.flat()) if (e.attributes) e.attributes = e.attributes.map((a) => (a === from ? to : a)) as typeof e.attributes;
}

function allEffects(kit: ResolvedRumbleKit) {
  return [
    ...kit.abilities.flat(), ...kit.specials.flatMap((s) => s.effects), ...(kit.superSpecial?.effects ?? []),
    ...(kit.gpAbilities ?? []).flat(), ...(kit.gpSpecials ?? []).flatMap((s) => s.effects),
  ];
}

function sixOrMoreRemaining(kit: ResolvedRumbleKit) {
  for (const e of allEffects(kit)) {
    const c = e.condition as { type?: string; comparator?: string; count?: number } | undefined;
    if (c?.type === "crew" && c.comparator === "remaining" && c.count === 6) e.condition = { ...c, comparator: "more" } as typeof e.condition;
  }
}

function receivesHealing(kit: ResolvedRumbleKit) {
  for (const e of allEffects(kit)) {
    const c = e.condition as { type?: string; stat?: string } | undefined;
    if (c?.type === "trigger" && c.stat === "heal") e.condition = { ...c, stat: "receives healing" } as unknown as typeof e.condition;
  }
}

function firstSeconds(kit: ResolvedRumbleKit, from: number, to: number) {
  for (const e of allEffects(kit)) {
    const c = e.condition as { type?: string; comparator?: string; count?: number } | undefined;
    if (c?.type === "time" && c.comparator === "first" && c.count === from) e.condition = { ...c, count: to } as typeof e.condition;
  }
}
