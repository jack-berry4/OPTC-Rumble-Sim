/**
 * The Tier List's "New units" tab (user 2026-12-23): a write-up on units announced but not out yet (the preview units,
 * src/data/custom, docs/PREVIEW_UNITS.md): the official artwork and Rumble kit text, and what the site's simulated
 * battles suggest about them. Not part of the tiers. Findings in words only (no run numbers; a rough "+X" at most).
 */

export interface KitPart { title: string; lines: string[] }
/** `units`: places 1-5 start, 6-8 the bench; null = an empty place (cost limit). */
export interface ExampleTeam { title: string; units: (number | null)[]; note?: string }
export interface NewUnitWriteup {
  id: number;
  /** Official artwork, public/preview/art-<id>.jpg. */
  art: string;
  /** One line: the verdict. */
  headline: string;
  /** How it did on each side, in words. */
  atk: string;
  def: string;
  /** Thoughts: how to use it, what it needs. */
  notes: string[];
  /** Units that go well with it (ids). */
  partners: number[];
  /** Its best team on each side in an all-maxed meta (2026-12-24: every unit at MAX on both sides, death-special
   *  units also at Lv 1; searched on the lab PCs, .cache/nu/bestfit). */
  teams: ExampleTeam[];
  kit: KitPart[];
}

export const NEW_UNITS_TITLE = "Announced December 2026: three Super Sugo-Fest units and an end-of-month legend";
export const NEW_UNITS_SOURCE = "Stats and kits from OPTC-DB's listing of 2026-12-25; they may still change when the units come out.";

export const NEW_UNITS: NewUnitWriteup[] = [
  {
    id: 4698, art: "preview/art-4698.jpg",
    headline: "The standout of the four: one of the strongest units in Rumble on both attack and defense.",
    atk: "Adds about +20 win rate to an attack team on a typical account, more than any attacker out now. It can't share a team with other Straw Hat characters, so it usually takes Luffy & Bonney's place rather than joining them.",
    def: "Even stronger here: about +30, roughly twice what today's best defenders add. In a fully maxed meta it still adds about +13 on defense and +18 on attack.",
    notes: [
      "Its special and ability boost STR, Striker / Fighter, [Elbaph Arc] and Devil Fruit User teammates, which covers most of today's top teams, so it slots in without building around it.",
      "100% resistance to Special CT Delay and Special Bind, plus 30% less damage from DEX, make it hard to slow down.",
    ],
    partners: [4576, 4571, 4482, 4640, 4268, 4663, 4608, 4579],
    teams: [
      { title: "Attack, all maxed", units: [4482, 4698, 4219.1, 4571, 4441, 4543, 4640, 4695] },
      { title: "Defense, all maxed", units: [4343, 4698, 4675, 4482, 4571, 4543, 4579, 4576] },
    ],
    kit: [
      { title: "Rumble Special (Lv.10), CT 27", lines: [
        "Targets STR-type, Striker / Fighter class, [Elbaph Arc], and [Devil Fruit User] teammates for ATK Up Lv.6 (20 s), 100% chance to evade Special CT Delay (20 s)",
        "Performs the following 2 times: Targets 2 enemies for DEF Down Lv.5 (20 s), and targets 2 low DEF enemies for ATK x 3.5 damage",
        "Targets all enemies for ATK x 12 spread damage",
      ] },
      { title: "Rumble Ability (Lv.5)", lines: [
        "Targets STR-type, Striker / Fighter class, [Elbaph Arc], and [Devil Fruit User] teammates for DEF Up Lv.7, Special CT Speed Up Lv.3",
        "When dealing damage, targets 2 enemies with high Special CT for Special CT 10% delay up to 10 times",
        "When taking damage, targets [Elbaph Arc] and [Devil Fruit User] teammates for Special CT 10% reduction up to 5 times",
        "When an enemy is defeated, recovers HP of team by 2x RCV up to 5 times",
        "When a teammate is defeated, targets [Elbaph Arc] and [Devil Fruit User] teammates for 100% chance of Haste up to 1 time",
      ] },
      { title: "GP Burst (Lv.5): after teammates' Rumble Special activates 6 times", lines: [
        "Targets all enemies for 6,000 damage",
        "Targets 3 enemies with low current HP ignoring DEF for Leader base ATK x 2.5 damage",
        "Targets team for HP 30% healing and Special CT 30% reduction",
      ] },
      { title: "GP Leader (Lv.5)", lines: [
        "Targets STR-type, [Elbaph Arc], and [Straw Hat Pirates] teammates for HP Up Lv.6, DEF Up Lv.4",
        "Targets Striker / Fighter class, [Devil Fruit User], [Straw Hat Pirates], and [Four Emperors] teammates for SPD Up Lv.6, Special CT Speed Up Lv.3",
        "When remaining time is 90 s or less, targets DEX-type and Slasher / Shooter class enemies for Special CT 20% delay",
        "When remaining time is 50 s or less, targets all enemies for Special CT 30% delay",
        "When an enemy is defeated, targets 2 [Straw Hat Pirates], [Elbaph Arc], [Devil Fruit User], and/or [Four Emperors] teammates with high Special CT for 100% chance of Haste up to 3 times",
      ] },
    ],
  },
  {
    id: 4701, art: "preview/art-4701.jpg",
    headline: "A strong attacker on nearly any account, and a solid defender.",
    atk: "Adds about +18 on attack and helped on almost every sample account, close behind the Straw Hats. It can't share a team with Saintess Gunko (same character), whom it often replaces.",
    def: "About +10 on defense, helping on most accounts. In a fully maxed meta it adds about +10 on defense and +5 on attack.",
    notes: [
      "Its kit is built around Striker / Driven and [World Government] teammates: St. Mars & St. Saturn and Imu teams are natural homes, and with 4 or more [World Government] units its special also turns on.",
      "Damage Reflect on its team and Halve DEF on DEF-style enemies make it good at breaking defenses.",
      "We read its special's charge-time cut and Haste as hitting the enemy's ATK-style units, as the announcement words it (OPTC-DB reads it the same way). That might still be a misreading (it could be meant for its own team), so take this one's results with that in mind.",
    ],
    partners: [4576, 4571, 4482, 4640, 4579, 4268, 4441],
    teams: [
      { title: "Attack, all maxed", units: [4268, 4482, 4571, 4576, 4701, 4695, 4543, 4579] },
      { title: "Defense, all maxed", units: [4576, 4579, 4675, 4571, 4482, 4701, 4696, 4695], note: "it starts on the bench" },
    ],
    kit: [
      { title: "Rumble Special (Lv.10), CT 35", lines: [
        "Targets Striker / Driven class and [World Government] teammates for ATK Up Lv.6 (20 s), Damage Reflect status to reduce damage by 70% and reflect x 1.5 the damage reduced (10 s)",
        "Targets all enemies ignoring DEF for ATK x 1.5 damage",
        "Targets DEF Style enemies for 100% chance of Halve DEF (15 s)",
        "Targets all enemies for ATK x 12 spread damage",
        "When 4 or more [World Government] characters are on the team, targets ATK Style enemies with Special CT of 70% or above for Special CT 30% reduction and 100% chance of Haste",
      ] },
      { title: "Rumble Ability (Lv.5)", lines: [
        "Targets Striker / Driven class and [World Government] teammates for ATK Up Lv.6, SPD Up Lv.6, HP Up Lv.12",
        "When taking damage, targets [World Government] teammates for HP 5% healing, and targets ATK Style enemies for ATK Down Lv.1, up to 8 times",
        "When dealing damage, targets [World Government] teammates for HP 5% healing, and targets DEF Style enemies for DEF Down Lv.1, up to 8 times",
        "Revives [World Government] teammates up to 1 time at 100% HP",
      ] },
      { title: "GP Burst (Lv.5): after dealing 50,000 damage", lines: [
        "More characters left than the enemy: Striker / Driven class, [World Government], and [Elbaph Arc] teammates get Damage Reflect (70% less damage, x 0.5 reflected, 25 s)",
        "As many left as the enemy: the same with 60% less damage, x 1 reflected (20 s)",
        "Fewer left than the enemy: the same with 50% less damage, x 1.5 reflected (15 s)",
        "Targets all enemies ignoring DEF for Leader base ATK x 2 damage",
      ] },
      { title: "GP Leader (Lv.5)", lines: [
        "Targets STR / QCK-type, [World Government], and [Elbaph Arc] teammates for SPD, HP Up Lv.6, DEF Up Lv.4",
        "Targets Striker / Driven class, [World Government], and [Elbaph Arc] teammates for ATK, SPD, HP Up Lv.6",
        "If the difference between remaining team and remaining enemies is 1 or more, targets STR / QCK-type, Striker / Driven class, [World Government], and [Elbaph Arc] teammates for DEF Up Lv.4, Special CT Speed Up Lv.6",
      ] },
    ],
  },
  {
    id: 4702, art: "preview/art-4702.jpg",
    headline: "A defender first: hit-or-miss on attack, a good pick on defense.",
    atk: "A small gain on average (about +3), but it swings a lot: a big step up on accounts with several Giants, a step down on others.",
    def: "About +11 on defense, helping on most accounts. In a fully maxed meta the existing defenders are still a little better.",
    notes: [
      "Much of its special needs 2, 3 or 4 [Elbaph Arc] / [Giant] teammates: with Dorry, Beardhill Jarul, Saul and other Giants it does far more.",
      "It gets stronger as it takes hits (ATK, SPD and charge each time), which suits a front-line defender.",
      "Its best teams are built to turn all of that on (4+ [Elbaph Arc] / [Giant] units). On a fully built account that costs more than it gives on attack, where it falls well behind.",
    ],
    partners: [4663, 4608, 4622, 4664, 4665, 4640, 4579],
    teams: [
      { title: "Attack, all maxed", units: [4268, 4664, 4702, 4663, 4640, 4490, null, null], note: "its best fit, but well below the best maxed team without it" },
      { title: "Defense, all maxed", units: [4702, 4482, 4608, 4219.1, 4663, 4673, 4622, 4321], note: "a little below the best maxed team without it" },
    ],
    kit: [
      { title: "Rumble Special (Lv.10), CT 32", lines: [
        "When 4 or more [Elbaph Arc] and/or [Giant] characters are on the team, targets 1 enemy with high current HP for 100% chance of Forced Out (10 s)",
        "When 3 or more [Elbaph Arc] and/or [Giant] characters are on the team, targets enemies within large range for HP 35% reduction",
        "When 2 or more [Elbaph Arc] and/or [Giant] characters are on the team, targets 2 enemies with low current HP ignoring DEF for ATK x 2.5 damage",
        "Targets all enemies for ATK x 15 spread damage",
      ] },
      { title: "Rumble Ability (Lv.5)", lines: [
        "Targets PSY-type, Striker class, [Elbaph Arc] and [Giant] teammates for HP Up Lv.7, DEF Up Lv.7",
        "When 4 or more [Elbaph Arc] and/or [Giant] characters are on the team, targets self for HP Up Lv.10, DEF Up Lv.10",
        "When taking damage, targets self for ATK Up Lv.2, SPD Up Lv.1, DEF Down Lv.1, Special CT 10% reduction, up to 10 times",
        "When HP is 50% or below, after appearing on the field, targets Striker class and [Giant] teammates for 100% chance of Haste 1 time",
      ] },
      { title: "GP Burst (Lv.5): after receiving damage 20 times", lines: [
        "Targets teammates for reduced Action Bind and Confusion duration (20 s)",
        "Targets all enemies ignoring DEF for Leader base ATK x 2.5 damage",
        "Targets [World Government] enemies ignoring DEF for Leader base ATK x 1.5 damage",
        "Targets all enemies for Leader base ATK x 15 spread damage",
      ] },
      { title: "GP Leader (Lv.5)", lines: [
        "Targets PSY-type, [Elbaph Arc], and [Giant] teammates for RCV, HP Up Lv.6, DEF Up Lv.4",
        "Targets Striker / Driven class and [Giant] teammates for ATK, SPD Up Lv.6, and Special CT Speed Up Lv.3",
        "When remaining time is 90 / 80 / 50 s or less, targets [Giant] (then [Elbaph Arc] and [Giant]) teammates for Special CT 10% / 15% / 20% reduction",
      ] },
    ],
  },
  {
    id: 4703, art: "preview/art-4703.jpg",
    headline: "A defensive option; not one for attack.",
    atk: "No gain on average.",
    def: "A small gain (about +4) on most accounts, best next to Saintess Gunko.",
    notes: [
      "A DBF unit: charge delays, DEF Down and damage over time, stronger once its super special takes over with 50 s or less left.",
      "It can't share a team with St. Sommers (the same character), who is in the best fully built teams on both sides. That is a big part of why it falls behind on an account with everything.",
    ],
    partners: [4663, 4343, 4248],
    teams: [
      { title: "Attack, all maxed", units: [4703, 4663, 4522, 4268, 4490, 4640, null, null], note: "its best fit, but well below the best maxed team without it" },
      { title: "Defense, all maxed", units: [4663, 4219.1, 4482, 4343, 3752, 4703, 4543, 4490], note: "it starts on the bench; below the best maxed team without it" },
    ],
    kit: [
      { title: "Rumble Special (Lv.10), CT 29", lines: [
        "Targets all enemies for Special CT 10% delay",
        "Targets RCV Style / DBF Style enemies for DEF Down Lv.5 (20 s), Special CT 20% delay, Damage Over Time Lv.3 (30 s)",
        "When 4 or more [World Government] characters are on the team, targets all enemies for 60% chance of Paralysis (30 s), Damage Over Time Lv.3 (30 s)",
        "Targets 1 enemy for ATK x 5 damage",
        "If the difference between remaining team and remaining enemies is 1 or more, targets enemies within large range for ATK x 15 spread damage",
      ] },
      { title: "Rumble Super Special: 50 s or less left (60 s at LLB 5)", lines: [
        "Stronger versions of the special: Special CT 15% (20%) delay for all enemies; DEF Down Lv.6 (7), Special CT 25% (30%) delay and Damage Over Time on RCV / DBF Style enemies",
        "With 4 or more [World Government]: 70% (80%) chance of Paralysis on all enemies",
        "ATK x 5.5 damage 2 times (x 6, 3 times); ATK x 18 (x 20) spread damage within large range if the numbers left differ by 1 or more",
      ] },
      { title: "Rumble Ability (Lv.5)", lines: [
        "Targets Driven / Striker class and [World Government] teammates for HP Up Lv.6, DEF Up Lv.4",
        "When taking damage, targets RCV Style / DBF Style enemies for Special CT Speed Down Lv.1 up to 10 times",
        "If the difference between remaining team and remaining enemies is 1 or more, targets self for Special CT Speed Up Lv.6",
      ] },
    ],
  },
];
