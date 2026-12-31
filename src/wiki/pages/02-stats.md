# Stats

| Stat | What it does |
|---|---|
| HP | Health. At 0 the unit is KO'd. |
| ATK | The damage of regular attacks and ATK-based specials. |
| RCV | How much the unit heals. |
| DEF | Cuts the damage the unit takes, on a curve (see [Hits and damage](#damage)). |
| SPD | How fast the unit's turn gauge fills (see [Turn order](#turn-order)). |

## HP, ATK and RCV

They are built in four steps.

1. **Level.** The unit's stats at its level, on the game's growth curve. Above level 99 (Level Limit Break) a stat is
   its max-level value x (1 + 0.5 x (1 - (150 - level) / 51)), so x1.5 at level 150. Level stats are whole numbers,
   rounded down, as the game's screens show them.
2. **Limit Break and cotton candy.** The Limit Break nodes add their boosts, and cotton candy adds **+5 HP, +2 ATK,
   +1 RCV per point**, up to 200 per stat. This gives the stats on the character screen.
3. **Rumble multiplier.** Potentials and sockets raise the stats in Rumble:
   HP x (1 + {{m:1.5%}} x f), ATK x (1 + {{m:0.75%}} x f), RCV x (1 + {{m:0.25%}} x f), where f = (potential levels +
   socket levels) x main special level / max main special level. A full build has 40 levels (3 potentials x 5, 5
   sockets x 5): HP x1.6, ATK x1.3, RCV x1.1. It uses the **main game's** special level, not the Rumble one. Units with
   no Rumble special get no multiplier.
4. **Rumble key** (below).

Every stat is a whole number, {{g:rounded up}} after step 3 and again after the key. The exact damage numbers in
recordings of gameplay come out this way.

## DEF and SPD

DEF and SPD are **fixed per unit**: level, Limit Break, cotton candy and sockets don't change them. Only the Rumble
key and buffs do. However many debuffs, DEF never falls below {{g:1}}.

## Cotton candy

Each account has a cotton candy maximum per stat, set by that stat's monument: 100 to 200, in the monument's fixed
steps. On this site an account's maximum is 180 per stat until you set it (Settings). A unit either follows its
account's maximum or has its own amounts (at most 200 per stat).

## Potentials and sockets

A unit has up to 3 potential abilities, each unlocked at a node of its Limit Break and then at level 1 to 5. Sockets go
up to level 5 each; some units unlock extra socket slots along their Limit Break. Only the levels count for stats.

## Rumble key

A unit at level 120 (a few units: 99) can take a Rumble key. It multiplies the unit's stats, shortens its special's
charge time, and makes it take less damage from, and deal more damage to, **one color or class pair** (the one the
key names). Against everyone else it changes no damage. The charge time is rounded down to whole seconds: 32 s with
-10% is 28 s.

| Key tier | HP | ATK | RCV | DEF | SPD | Charge time | Damage taken | Damage dealt |
|---|---|---|---|---|---|---|---|---|
| Super Sugo-Fest exclusives | +50% | +30% | +30% | +20% | +30% | -10% | -20% | +20% |
| Anniversary units, shop / exchange legends | +40% | +25% | +25% | +15% | +25% | -10% | -20% | +15% |
| Rumble legends | +40% | +25% | +25% | +15% | +25% | -10% | -20% | +15% |
| Regular legends | +30% | +20% | +20% | +10% | +20% | -5% | -15% | +10% |
| Treasure Map / Kizuna legends | +30% | +20% | +20% | +10% | +20% | -5% | -10% | +5% |
| Rumble rare recruits | +30% | +20% | +20% | +10% | +20% | -5% | -10% | +5% |
| Other rare recruits | +20% | +15% | +15% | +5% | +15% | none | -10% | none |

Units the game has key data for use {{g:the game's own key numbers}} and its color or class pair; the table is the
usual tier for the rest. A unit the game gives no key can't have one.

## Level Limit Break (LLB)

LLB levels 1 to 5 raise the max level from 99 to 105 / 110 / 120 / 130 / 150. Units with an LLB Rumble kit switch to
the upgraded parts at their own LLB levels; when the unit data doesn't say, the ability upgrades at LLB 2, the
special at LLB 4, and the resistances and super special at LLB 5. The team editor shows each unit's levels.

## Special and ability levels

A special's or ability's numbers (durations, chances, amounts, buff levels) grow with its level, and each level lists
its own. The simulator always reads them at the unit's set level.
