# Specials and the special gauge

## Charging

- Each special has a **charge time** (CT). The bar starts at 0 when the battle starts (unless an ability fills it "on
  arrival") and goes up {{m:once per whole second}} of battle time, on the timer's ticks.
- Each tick adds 1 second, or more with Special CT up: 1 + 3% per Special CT level (at least 0.1 with heavy Special
  CT down).
- A Rumble key shortens the charge time: charge needed = CT x (1 - key cut).
- Example: a 30 s special with a -10% key needs 27 s of charge. With Special CT up Lv 5 each tick adds 1.15 s, so it is
  ready on the 24th tick.
- The bar resets to 0 when the special fires.
- Only units on the field charge. Bench units don't; a unit coming in for a KO'd one takes over its charge. A Forced
  Out unit's charge is frozen. Action Bind does **not** stop the charge.
- Charge boosts and delays ("Special CT +30%") are a share of the unit's full bar.

## Firing

- A unit **picked for its turn with a full bar** walks up to its target and fires the special **on arriving**, instead
  of attacking. Its action pattern doesn't move on: the step it skipped comes next time.
- A bar that fills just after the unit's turn waits for its next turn.
- A special that is full at the start (an ability "Special CT +100% on arrival") fires on the unit's first turn.
- The special takes no battle time; afterwards the unit heads straight back to where it set out from.
- **Special Bind:** the unit attacks even with a full bar, and keeps the full bar for later.
- Two units ready at once fire in the order they get their turns.

## Super specials

Once a unit's super special condition is met ("after being damaged 5 times", "HP below 50%", "last 50 s" ...), its
next full bar fires the super special instead. Each unit can use its super special once, and **each team at most 3 per
battle**. The replay shows each team's supers left as three flames.

## Who a special hits

- With no range, a special can reach the **whole field**.
- **Tags** (a color, class, crew tag, style) aim harmful effects at enemies with that tag and helpful ones at allies
  with it.
- **"N enemies with the highest / lowest X"** takes the top N. A plain "N enemies", or ties, are picked at random.
- **Status filters** ("enemies with RCV Bind") keep only units that have that status at that moment, so they can depend
  on an earlier part of the same special.
- Each part rolls its own chance per target; then the target's resistances, immunities and Evade can stop it.
- Parts marked "During Assault Rumble" only work in Assault Rumble.

## Ranges

Ranges are aimed at the special's target (the unit it walked up to):

| Range | Size |
|---|---|
| Radial small | Radius {{g:1.2 tiles}} |
| Radial medium | Radius {{g:2.3 tiles}} |
| Radial large | Radius 3.6 tiles (not measured yet) |
| Forward (small / medium / large) | a band from the caster through its target, 150 / 300 / 500 px long and 80 px wide (not measured yet) |
| Sideways (small / medium / large) | a band across the caster's line, centered on the target, 150 / 300 / 500 px long and 80 px thick (not measured yet) |

A tile is one step along a row of the field, about 94 px.

::diagram ranges

Buff and debuff parts reach 90% as far as the damage parts (not measured yet).
