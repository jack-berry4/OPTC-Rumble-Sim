# Turn order: SPD, the gauge and the beat

## The gauge

Every unit has a turn gauge that starts at 0 and fills by {{m:100 + 0.86 x (SPD - 100)}} points per second. SPD here is
the unit's full SPD with buffs, key and Half Stats; **there is no cap** (the game
shows SPD above 250 too, such as 280 with an SPD key).

| SPD | Gauge per second |
|---|---|
| 100 | 100 |
| 150 | 143 |
| 200 | 186 |
| 250 | 229 |
| 280 | 255 |

The gauge fills **only while the unit is free**. It stops while the unit:

- is acting: from being picked until {{m:0.2 s}} after it is back on its tile;
- is under attack: from the moment an enemy picks it as a target until that enemy heads back (or knocks it back);
- is flying back from a knock-back;
- is Action Bound (the gauge holds; it neither fills nor resets).

## The beat

Every {{m:1.526 s}} one unit gets a turn; the first beat is at 0.0 s. The unit's gauge goes back to 0, it picks its
target and starts moving on that beat. If nobody can act, the beat passes.

**The next unit is locked in a beat ahead.** Right after each beat the simulator orders the units on the field that
aren't acting by their gauge plus {{m:1 s}} of their own growth (a gauge that is stopped right now doesn't move
forward). At the next beat the first unit of that list that can act goes. If it can't (it is under attack, flying
back, or has nobody to attack) the next one goes instead; the skipped unit keeps its gauge and usually goes on the
following beat. A speed change after the list is locked doesn't matter until the next list.

::diagram beat

How the list is used at a beat (the numbers are an example):

::diagram queue

## Who goes first

1. A unit waiting to use its **death special** (see [KOs and the bench](#ko-and-bench)).
2. A unit with **Haste**.
3. The locked list, by gauge.

**Ties** (equal gauges): at the very first beat, the unit with the higher SPD from its unit data and key (no buffs);
later, the higher SPD read at the previous beat. Then your team before the opponent, then the lower slot.

## The NEXT column

The game's NEXT column shows the units on the field that aren't acting, units under attack included, by their gauge
plus 1 s of growth. It is redrawn on each beat and is a forecast only. An Action Bound unit leaves the column until
the first beat after its bind ends, then comes back in its place.

## Bench units

A bench unit coming in for a KO'd unit takes over that unit's gauge (and its special charge).
