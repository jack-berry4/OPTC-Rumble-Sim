# What's still assumed

Most of the simulator's rules come from the game's own battle code and data, recordings of real battles, or players who
checked them in the game. These parts are not settled yet, so the simulator uses its best reading. If you see the game
do something different, a short recording helps the most: use "Report a bug or a wrong mechanic" at the bottom of the
page.

- **Special ranges:** all sizes are exact except two that no unit has used in a recording: **forward small** (2 tiles)
  and **sideways large** (5 tiles).
- **Heal areas** of units that heal instead of attacking: Small is known, Medium (2 tiles) and Large (3 tiles) are not.
  A Lv 3 heal restores 1.0 x RCV.
- **Where a unit stops to attack:** units that aren't in a recording yet use the stop distance of a similar attack
  animation.
- **Single matches:** the enemies' starting places.
- **Special CT levels** are 3% each on the game's charge speed (each level adds 3% to the tick count).
- **Hits from a special** don't hold their targets' gauges once the clock runs again; the game holds them for the
  target's hit reaction (its length isn't measured yet). The clock stop during KO animations isn't modelled either.
- **Revive with no amount given:** 50% of HP.
- **Animation lengths of units without an animation file:** borrowed from a measured unit, drawn once per battle.
- **Power attacks** take as long as Normal ones.
- **Assault Rumble:** a boss's range attacks use the radial special sizes; a special cutting a boss's turn short is not
  modelled: the game's rules say it should, the recordings mostly show it doesn't.
