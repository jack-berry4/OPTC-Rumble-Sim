# Turn order: SPD, the gauge and the beat

## The gauge

Every unit has a turn gauge that starts at 0 and fills by {{g:SPD x 0.2}} on every tick. (The simulator's NEXT
numbers show it as SPD points a second, 1/8 of the game's count; only how fast units fill compared with each other
matters.) SPD here is the unit's
full SPD as it stands, with buffs, key and Half Stats; **there is no cap** (the game shows SPD above 250 too, such as
280 with an SPD key). A unit with SPD 200 fills twice as fast as one with SPD 100.

The gauge fills **only while the unit is free**. It stops while the unit:

- is acting: from being picked until {{g:2 ticks}} after it is back on its tile (it fills again from the 3rd);
- is under attack: from the moment an enemy picks it as a target until that enemy heads back (or knocks it back);
- is stopped by a knock-back (see [Knock-back](#knockback));
- is Action Bound. The bind also {{g:empties the gauge}} as it lands.

## The beat

Every {{g:61 ticks}} (1.525 s) one unit gets a turn: the **beat**. The first beat is on tick 2, then 63, 124 ...
The unit's gauge goes back to 0, it picks its target and starts moving on that beat. If nobody can act, the beat
passes. Like everything else, the beat waits while the clock is stopped (a special, a bench entry).

**The next unit is locked in a beat ahead.** Right after each beat the game sorts the units on the field that aren't
acting by their gauge, and at the next beat the first unit of that list that can act goes. The list is sorted again
when a unit comes in (from the bench or back from Forced Out), gets Haste or waits for its death special. If the first
one isn't free (under attack, flying back) the next one goes instead; the skipped unit keeps its gauge and usually goes on the following beat. If it is free but has
nobody it can attack, **nobody goes on that beat**, and it keeps its gauge. A speed change after the list is locked doesn't matter until the next list.

::diagram beat

How the list is used at a beat (the numbers are an example):

::diagram queue

## Who goes first

1. A unit waiting to use its **death special** (see [KOs and the bench](#ko-and-bench)).
2. A unit with **Haste**; of several, the one that got it first. A second Haste puts a unit behind the others.
3. The locked list, by gauge.

**Ties** (equal gauges): at the very first beat, the unit with the higher SPD from its unit data and key (no buffs);
later, the higher SPD read at the previous beat. Then your team before the opponent, then the lower slot.

## The NEXT column

The game's NEXT column shows the units on the field that aren't acting, units under attack included, by their gauge
plus {{m:40 ticks}} (1 s) of growth: it looks further ahead than the list that decides the turns, so its top unit
isn't always the one that goes next. It is redrawn on each beat and is a forecast only. The simulator draws its NEXT
column the same way. An Action Bound unit leaves the column until
the first beat after its bind ends, then comes back in its place.

## Bench units

A bench unit coming in for a KO'd unit takes over that unit's gauge, its Haste and its special charge.
