# Specials and the special gauge

## Charging

- Each special has a **charge time** (CT). The bar starts at 0 when the battle starts (unless an ability fills it "on
  arrival") and fills in **whole points**, one point every {{g:40 ticks}} of battle time at the usual speed.
- Each unit counts its own ticks toward its next point. Special CT up makes the count go faster: each tick adds
  1 + 3% per Special CT level (so +30% gives a point every 31 ticks); Special CT down slows it to 1 / (1 + 3% per
  level) (-30%: every 52 ticks). At 40 the count starts over (anything past 40 is lost) and the unit gets its point.
  A speed change counts from the unit's next point.
- A Rumble key shortens the charge time: charge needed = CT x (1 - key cut).
- Example: a 30 s special with a -10% key needs 27 points. With Special CT up Lv 5 each tick adds 1.15, so a point
  comes every {{t:35}} and it is ready after {{t:945}} (about 23.6 s).
- The bar resets to 0 when the special fires; the count toward the next point carries on.
- Units on the field charge, and so do Forced Out units; Action Bind does **not** stop the charge either. Bench units
  don't charge; a unit coming in for a KO'd one takes over its charge.
- Charge boosts and delays ("Special CT +30%") are a share of the unit's full bar, in whole points rounded down (5% of a 19-point bar adds nothing).

## Firing

- A unit **picked for its turn with a full bar** walks up to its target and fires the special **on arriving**, instead
  of attacking. The battle clock stops from the moment it is picked, so the walk up and the special take no battle
  time. Its action pattern doesn't move on: the step it skipped comes next time.
- A bar that fills just after the unit's turn waits for its next turn.
- A special that is full at the start (an ability "Special CT +100% on arrival") fires on the unit's first turn.
- Afterwards the clock runs again and the unit walks back as after an attack: to a free tile two rows back and 1, 2
  or 3 tiles behind where it fired. It is free again {{t:2}} after arriving.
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
