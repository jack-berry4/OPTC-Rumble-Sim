# Specials and the special gauge

## Charging

- Each special has a **charge time** (CT). The bar starts at 0 when the battle starts (unless an ability fills it "on
  arrival") and fills in **whole points**, one point every {{g:40 ticks}} of battle time at the usual speed.
- Each unit counts its own ticks toward its next point. Special CT up makes the count go faster: each tick adds
  1 + 3% per Special CT level (so +30% gives a point every 31 ticks); Special CT down slows it to 1 / (1 + 3% per
  level) (-30%: every 53 ticks). At 40 the count starts over (anything past 40 is lost) and the unit gets its point.
  A speed change counts from the unit's next point.
- A Rumble key shortens the charge time: charge needed = CT x (1 - key cut), rounded down.
- Example: a 30 s special with a -10% key needs 27 points. With Special CT up Lv 5 each tick adds 1.15, so a point
  comes every {{t:35}} and it is ready after {{t:945}} (about 23.6 s).
- The bar resets to 0 when the special fires; the count toward the next point carries on.
- **Nobody hurt:** a full special that only heals at once waits until a teammate it can heal is hurt; the unit attacks instead.
- Units on the field charge, and so do Forced Out units; Action Bind does **not** stop the charge either. Bench units
  don't charge; a unit coming in for a KO'd one takes over its charge.
- Charge boosts and delays ("Special CT +30%") are a share of the unit's full bar, in whole points rounded down (5% of a 19-point bar adds nothing).

## Firing

- A unit **picked for its turn with a full bar** walks up to its target and fires the special **on arriving**, instead
  of attacking. The battle clock stops from the moment it is picked, so the walk up and the special take no battle
  time. Its action pattern doesn't move on: the step it skipped comes next time.
- A bar that fills just after the unit's turn waits for its next turn.
- A special that is full at the start (an ability "Special CT +100% on arrival") fires on the unit's first turn.
- Afterwards the clock runs again and the unit walks back as after an attack, two columns behind where it fired. It is free again {{t:2}} after arriving.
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
- **"N enemies with the highest / lowest X"** takes the top N; ties go to the nearest. A plain "N enemies" is picked at random.
- **"... 3 times"** runs the part three times, and random targets are picked again each time. If several parts in a row
  repeat, they take turns.
- **Status filters** ("enemies with RCV Bind") keep only units that have that status at that moment, so they can depend
  on an earlier part of the same special.
- Each part rolls its own chance per target; then the target's resistances, immunities and Evade can stop it.
- Parts marked "During Assault Rumble" only work in Assault Rumble.

## Ranges

Ranges are measured **from the unit that uses the special, where it stands**: the tile in front of its target. The next tile
in the same row or column is 1 away; of the diagonals, one is 1.8 away and the other 0.8, because the grid is slanted.

| Range | Size |
|---|---|
| Radial small | all around it, up to {{g:1.2}} away, but never less than {{g:1.6}} |
| Radial medium | all around it, up to {{g:2.3}} away |
| Radial large | all around it, up to {{g:3.6}} away |
| Forward (small / medium / large) | a lane straight ahead, up to 2 (a guess) / {{g:4}} / {{g:6}} away; about 1.5 to each side |
| Sideways (small / medium / large) | a lane up and down the column in front of it, up to {{g:1}} / {{m:3}} / 5 (a guess) away |

**Damage, healing and Forced Out reach {{g:1.2x}} as far** as these numbers. Every other effect (buffs, debuffs, delays,
Paralysis ...) uses them as they are, so a special can damage someone its debuff misses. In that outer rim the damage or
healing shrinks with distance.

::diagram ranges

At the start of a battle, a medium radial special hits the front unit and the two beside or behind it.
