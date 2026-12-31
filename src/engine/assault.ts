/**
 * Assault Rumble (docs/PLAN_MODES.md section 2; user, 2026-11-22). Always at the max assault level: a boss at 0 HP
 * stays on the field and keeps acting as before ("Break!"), and can't be healed above 0 again. Whether it then takes
 * more damage is unknown (`zeroTakenPct`, default 0 since 2026-12-01: the videos' Damage over Time ticks on broken
 * bosses are exact with no increase, and the one comparable hit fits none; docs/ASSAULT_RUNS.md). All damage dealt to the bosses counts, past 0 HP too. The battle runs its 100 s
 * unless your team is wiped out (you still get a score then).
 *
 * Score = (damage score + life score) x every modifier that applies, multiplied together. Damage score: all damage
 * dealt to the bosses. Life score: HP left on your units, a bench unit that never came in at its full HP, a KO'd unit 0;
 * at the max Assault Lv each HP counts x2.9 (lifeScore).
 */

export interface AssaultModifier {
  id: string;
  label: string;
  mult: number;
  enabled: boolean;
  /** "defeat": only when every boss is at 0 HP at the end; "always": whenever it's on. */
  when: "defeat" | "always";
  /** The defeat bonus worked out from when the first boss broke (defeatBonus), instead of `mult`. */
  byTime?: boolean;
}

/**
 * The defeat bonus from the battle time (s) the first boss broke (went to 0 HP, or down below the max level): x2.00
 * within 10 s, then 0.05 less per 5 s (2.10 - 0.01 x t, rounded down to 0.05; at least x1). Fitted to the user's two
 * Lv 10 videos (2026-12-01): every boss broken at 19 s -> x1.90, Blackbeard at 24 s -> x1.85; the x2.00 of an earlier
 * Lv 7 result fits too. Only two timed results: the slope and the steps are a best fit, not the game's own numbers.
 */
export function defeatBonus(firstBreakAt: number): number {
  const v = Math.floor((2.1 - firstBreakAt / 100) * 20 + 1e-9) / 20;
  return Math.max(1, Math.min(2, v));
}

/** The OPTC level's Assault score boost (game data: the "Trecru" level, MstTrecruLevelEffect_; user 2026-12-01: the game calls it OPTC level, apart from Pirate Level): [level, multiplier]. */
export const RECRUIT_BOOSTS: [number, number][] = [[58, 1.05], [61, 1.1], [73, 1.15], [85, 1.2], [97, 1.4]];

/** The Assault Lv's score multiplier: 1 + 0.125 per level above 1, x2.5 at Lv 10 (the max). */
export const assaultLevelMult = (level: number) => (level >= 10 ? 2.5 : 1 + 0.125 * (Math.max(1, level) - 1));

/**
 * What an HP left is worth at the max Assault Lv. Measured on the user's two Lv 10 videos (season 22; 2026-12-30): the
 * Akainu fight ended with all eight units at full HP, 142,768 with their HP Up levels, for a life score of 414,028 =
 * x2.9 rounded up; the Blackbeard fight's HP bars add up to ~98,100 for 286,085 (x2.92, as fine as the bars read).
 */
export const LIFE_MULT_MAX = 2.9;

/** The life score for the HP left. Below the max Assault Lv it is taken as the HP itself: not measured. */
export const lifeScore = (hp: number, maxLevel: boolean) => (maxLevel && hp > 0 ? Math.ceil(hp * LIFE_MULT_MAX - 1e-6) : hp);

/** The owned trusty characters of a season (ticked in the game boss loader) and their multipliers multiplied together. */
export interface TrustyPick {
  /** The season they were picked for (a new season starts from the box again). */
  season?: number;
  owned: number[];
  mult: number;
}

export interface AssaultSettings {
  /** Max Assault Lv (10): bosses stay at 0 HP (below it they go down like any unit). Custom only; else from `level`. */
  immortal: boolean;
  /** Extra damage a boss at 0 HP ("Break!") takes, in % (50 = x1.5; default 0: unknown whether there is any). */
  zeroTakenPct: number;
  /** Settings version: 2 = the Break damage default went from +50% to 0; 3 = multipliers from the selections
   *  (2026-12-01). */
  v?: number;
  /** The loaded boss team's Assault Lv (1-10; 10 = max). */
  level: number;
  /** The OPTC level bonus picked (1 = below level 58; RECRUIT_BOOSTS). */
  recruit: number;
  /** The season's owned trusty characters. */
  trusty: TrustyPick;
  /** Use the editable `modifiers` table instead of the multipliers worked out from the selections (user 2026-12-01). */
  custom?: boolean;
  /** The custom multipliers (only with `custom`). */
  modifiers: AssaultModifier[];
}

/**
 * Defaults from the user's results screens of the 2026-11 season (event 22: Blackbeard / Whitebeard / Akainu; and the
 * two Lv 10 videos, 2026-12-01): score = (damage + life) x Assault Lv x Defeat x Trusty x 1.40. All five come out
 * exact with x1.4000 left over, while the results show "Trusty x1.00" (no trusty characters owned: user 2026-12-01).
 * That x1.40 is the account's OPTC level bonus (game data: x1.40 from level 97; RECRUIT_BOOSTS), confirmed by another
 * player's three results (a video of 2026-03-30: x1.15 left over each, the level 73 bonus).
 * Trusty: each owned trusty character's multiplier, multiplied together (two x1.4 = x1.96; user 2026-12-01). The
 * Assault Lv multiplier is the fought level's (the results show the next level): fought at 4 / 5 / 6 = x1.375 / 1.5 /
 * 1.625 (shown rounded down), so 1 + 0.125 per level above 1, and x2.5 at Lv 10 (user).
 * Defeat: from when the first boss broke (defeatBonus).
 * Without `custom` these come only from the selections (boss team's Assault Lv, trusty ticks, OPTC level; user
 * 2026-12-01); `modifiers` is the custom table.
 */
export const DEFAULT_ASSAULT: AssaultSettings = {
  immortal: true,
  zeroTakenPct: 0,
  v: 3,
  level: 10,
  recruit: 1.4,
  trusty: { owned: [], mult: 1 },
  modifiers: [
    { id: "level", label: "Assault Lv 10 (max)", mult: 2.5, enabled: true, when: "always" },
    { id: "defeat", label: "Defeat the boss team (by when the first boss broke)", mult: 1.9, enabled: true, when: "defeat", byTime: true },
    { id: "trusty", label: "Trusty characters you own (each multiplies)", mult: 1, enabled: true, when: "always" },
    { id: "recruit", label: "OPTC level bonus (not shown on the results screen)", mult: 1.4, enabled: true, when: "always" },
  ],
};

/** Settings saved by an older version: the first defaults (before the user's results) become the current ones. */
export function migrateAssault(s: Partial<AssaultSettings> & { modifiers?: AssaultModifier[] } | undefined): AssaultSettings {
  if (!s) return DEFAULT_ASSAULT;
  const ids = (s.modifiers ?? []).map((m) => m.id);
  // the first defaults, and the Lv 6 default before max became the default (2026-11-22)
  const def = (id: string) => DEFAULT_ASSAULT.modifiers.find((m) => m.id === id)!;
  const modifiers = !ids.includes("level") ? DEFAULT_ASSAULT.modifiers
    : s.modifiers!.map((m) => (m.id === "level" && m.label.startsWith("Assault Lv 6 (x1 + 0.125") ? def("level")
      // 2026-12-01: the defeat bonus goes by the first break; the old "owned" x1.4 was the OPTC level bonus, and
      // the trusty modifier is now the owned trusty characters
      : m.id === "defeat" && m.byTime === undefined && m.label.startsWith("Defeat the boss team (seen") ? def("defeat")
      : m.id === "owned" ? def("recruit")
      : m.id === "trusty" && m.label === "Trusty characters on the team" ? { ...def("trusty"), enabled: m.enabled } : m));
  // before v2 the Break damage default was +50%: a saved 50 was almost always that default, so it becomes 0
  const zeroTakenPct = !s.v && s.zeroTakenPct === 50 ? 0 : s.zeroTakenPct ?? 0;
  // before v3 the multipliers were only the table: the selections are read back from it
  const mod = (id: string) => modifiers.find((m) => m.id === id);
  const levelMult = mod("level")?.mult ?? 2.5;
  const level = s.level ?? ([10, 1, 2, 3, 4, 5, 6, 7, 8, 9].find((l) => Math.abs(assaultLevelMult(l) - levelMult) < 1e-9) ?? 10);
  const rec = mod("recruit");
  const recruit = s.recruit ?? (rec ? (rec.enabled ? rec.mult : 1) : 1.4);
  const trusty = s.trusty ?? { owned: [], mult: mod("trusty")?.enabled ? mod("trusty")!.mult : 1 };
  return { ...DEFAULT_ASSAULT, ...s, immortal: s.immortal ?? true, modifiers, zeroTakenPct, level, recruit, trusty, v: 3 } as AssaultSettings;
}

/** One part of the score's multiplier, for showing it. */
export interface ScorePart { label: string; mult: number }

/** The multipliers that apply to an outcome: from the selections, or the custom table. */
export function scoreParts(o: AssaultOutcome, s: AssaultSettings): ScorePart[] {
  if (s.custom) return s.modifiers.filter((x) => x.enabled && (x.when === "always" || o.defeated)).map((x) => ({ label: x.label, mult: modifierMult(x, o) }));
  const parts: ScorePart[] = [{ label: `Assault Lv ${s.level}${s.level >= 10 ? " (max)" : ""}`, mult: assaultLevelMult(s.level) }];
  // the defeat bonus by when the first boss broke (a defeat with no break time recorded: the middle of what's been seen)
  if (o.defeated) parts.push({ label: "Defeat", mult: o.firstBreakAt !== undefined ? defeatBonus(o.firstBreakAt) : 1.9 });
  parts.push({ label: "Trusty", mult: s.trusty.mult > 0 ? s.trusty.mult : 1 });
  parts.push({ label: "OPTC level", mult: s.recruit > 0 ? s.recruit : 1 });
  return parts;
}

/** Whether bosses stay at 0 HP: the max Assault Lv, or the custom setting. */
export const assaultImmortal = (s: AssaultSettings) => (s.custom ? s.immortal : s.level >= 10);

/** The custom table filled in with what the selections give now (ticking "custom" starts from these). */
export function customFromSelections(s: AssaultSettings): AssaultModifier[] {
  return [
    { id: "level", label: `Assault Lv ${s.level}${s.level >= 10 ? " (max)" : ""}`, mult: assaultLevelMult(s.level), enabled: true, when: "always" },
    { id: "defeat", label: "Defeat the boss team (by when the first boss broke)", mult: 1.9, enabled: true, when: "defeat", byTime: true },
    { id: "trusty", label: "Trusty characters you own (each multiplies)", mult: s.trusty.mult, enabled: true, when: "always" },
    { id: "recruit", label: "OPTC level bonus (not shown on the results screen)", mult: s.recruit, enabled: true, when: "always" },
  ];
}

/** What a battle gives toward the score (SimResult.assault). */
export interface AssaultOutcome {
  /** All damage dealt to the bosses (past 0 HP too). */
  damage: number;
  /** The life score: HP left on your units (bench at full, KO'd 0), x2.9 at the max level (lifeScore). */
  life: number;
  /** Every boss is at 0 HP (max level) or KO'd. */
  defeated: boolean;
  /** Battle time (s) the first boss broke (0 HP at the max level, else KO'd). */
  firstBreakAt?: number;
}

/** The modifiers that apply to an outcome, multiplied together. */
export function assaultMultiplier(o: AssaultOutcome, s: AssaultSettings): number {
  return scoreParts(o, s).reduce((m, p) => m * p.mult, 1);
}

/** A modifier's multiplier for an outcome: the defeat bonus by break time, else its own number. */
export function modifierMult(x: AssaultModifier, o: AssaultOutcome): number {
  if (x.byTime && o.firstBreakAt !== undefined) return defeatBonus(o.firstBreakAt);
  return Number.isFinite(x.mult) && x.mult > 0 ? x.mult : 1;
}

export function assaultScore(o: AssaultOutcome, s: AssaultSettings): number {
  return Math.floor((o.damage + o.life) * assaultMultiplier(o, s));
}
