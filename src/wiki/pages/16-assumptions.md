# What's still assumed

Most of the simulator's rules come from game footage, the game's own data, or players who checked them in the game.
These parts have not been measured yet, so the simulator uses its best reading. If you see the game do something
different, a short recording helps the most: use "Report a bug or a wrong mechanic" at the bottom of the page.

- **Forward and sideways special ranges:** bands of 150 / 300 / 500 px; radial "large" has a radius of 3.6 tiles.
- **Buff and debuff parts of a special** reach 90% as far as its damage parts.
- **Heal areas:** radius Medium 1.6 tiles and Large 2.78 tiles; a Lv 3 heal restores 1.0 x RCV; a heal takes {{t:32}}.
- **Special CT levels** are 3% each on the game's charge speed (each level adds 3% to the tick count).
- **The walk back after a special** is the same as after an attack: two rows back, 1-3 tiles behind where it fired
  (the recordings fit; run 9's opening needs Imu's furthest tile).
- **Hits from a special** don't hold their targets' gauges once the clock runs again; the game holds them for the
  target's hit reaction (its length isn't measured yet). The clock stop during KO animations isn't modelled either.
- **Knock-back stop:** {{t:20}}.
- **Rounding of stats:** each stat is rounded to the nearest whole number when the battle starts. Two damage numbers in
  recordings of gameplay need that; rounding down would put them 1 and 4 points off.
- **Revive with no amount given:** 50% of HP.
- **Animation lengths of units without an animation file:** borrowed from a measured unit, drawn once per battle.
- **Power attacks** take as long as Normal ones.
- **Special damage interrupting an attack** (the attacker stays where it is): from the community's notes, not yet
  checked against recordings of gameplay.
- **Assault Rumble:** a boss's range attacks use the radial special sizes; a special cutting a boss's turn short is not
  modelled.
