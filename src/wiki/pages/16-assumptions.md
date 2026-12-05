# What's still assumed

Most of the simulator's rules come from game footage, the game's own data, or players who checked them in the game.
These parts have not been measured yet, so the simulator uses its best reading. If you see the game do something
different, a short recording helps the most: use "Report a bug or a wrong mechanic" at the bottom of the page.

- **Forward and sideways special ranges:** bands of 150 / 300 / 500 px; radial "large" has a radius of 3.6 tiles.
- **Buff and debuff parts of a special** reach 90% as far as its damage parts.
- **Heal areas:** radius Medium 1.6 tiles and Large 2.78 tiles; a Lv 3 heal restores 1.0 x RCV; a heal takes 0.8 s.
- **Special CT levels** speed the charge up (charge time / (1 + 3% per level)) rather than cutting the time.
- **Knock-back stop:** 0.5 s.
- **Revive with no amount given:** 50% of HP.
- **Animation lengths of units without an animation file:** borrowed from a measured unit, drawn once per battle.
- **Power attacks** take as long as Normal ones.
- **Special damage interrupting an attack** (the attacker stays where it is): from the community's notes, not yet
  checked against recordings of gameplay.
- **Assault Rumble:** a boss's range attacks use the radial special sizes; a special cutting a boss's turn short is not
  modelled.
