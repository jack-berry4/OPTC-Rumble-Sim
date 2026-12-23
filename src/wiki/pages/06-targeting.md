# Targeting

## Who a unit attacks

Each unit has a target rule in its data. Most units **target the nearest enemy**; others target the enemy with the
highest ATK, SPD, HP or DEF, or the lowest HP. Ties go to the nearest. For "highest SPD" it's the full SPD with buffs
(no cap).

Units that target the nearest enemy hold a grudge: they first go for **the enemy that last attacked them**, else **the
enemy they attacked last**, if that enemy is free and can be reached. Only then the nearest free enemy.

## Who can be attacked

- **One attacker at a time.** An enemy that is acting, or already being attacked, can't be picked as a target. (Assault
  Rumble's main boss is the exception: see [Assault Rumble](#assault).)
- An enemy must be idle on its tile. A unit still walking back is not a target yet.
- An enemy whose attack tile (the tile in front of it) is off the field or taken can't be targeted.
- **Provoke:** while an enemy has Provoke, attacks go to it. If it is busy, the attackers wait until it is free.
- If no enemy is free, the unit can't go: the beat goes to the next unit in the list, and the unit keeps its gauge.

## Specials and heals

A unit with a full special bar picks its target the same way, walks up and fires the special on arriving (the battle
clock is stopped while it does). The
special's effects then choose their own targets (see [Specials](#specials)). A heal goes to the free teammate with the
lowest HP share (see [Actions](#actions)).
