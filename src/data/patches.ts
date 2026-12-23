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
  ...Object.fromEntries([3482, 3483, 4274, 4571, 4647].map((id) => [id, (kit: ResolvedRumbleKit) => receivesHealing(kit)])),
};

// Grand Party corrections from the game's GP text (src/data/gpPatches.ts), after a unit's own patch
for (const [id, gp] of Object.entries(GP_PATCHES)) {
  const own = KIT_PATCHES[Number(id)];
  KIT_PATCHES[Number(id)] = own ? (kit) => { own(kit); gp(kit); } : gp;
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
