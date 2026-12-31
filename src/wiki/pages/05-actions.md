# Actions and movement

## The field

Both teams share one grid of tiles: {{g:14 columns}} from your side to the enemy's, {{g:6 rows}} from top to bottom,
slanted on the screen. Units walk in straight lines and rest on tile centers. Slots 1, 2 and 3 start side by side in
the front column, slots 4 and 5 one column behind them. The teams aren't mirrored: the enemy's slot 1 faces your slot 1. A
tile counts as taken if a unit stands on it or is heading to it.

::diagram formation

Units rest where they last came back to, not on their starting tiles, so formations drift toward the middle as the
battle goes on. That changes who is "nearest" later.

## The action pattern

Each unit has an action pattern that loops, for example Normal, Normal, Power, Full. A step is a regular attack or a
heal:

| Step | What it does |
|---|---|
| Normal attack | Damage: {{g:0.6}} x ATK |
| Power attack | Damage: {{g:0.9}} x ATK |
| Full attack | Damage: {{g:1.5}} x ATK |
| Heal Lv 1 | Heals {{g:0.3}} x the healer's RCV |
| Heal Lv 2 | Heals {{g:0.6}} x the healer's RCV |
| Heal Lv 3 | Heals 1.0 x the healer's RCV |

A special doesn't use up a step: the step it skipped comes next time.

## A regular attack, step by step

1. **Picked.** The unit picks its target (see [Targeting](#targeting)). If that one is right next to it already (or has
   Provoke) and is the one it remembers, it attacks from its own tile, without walking.
2. **Walk up**, tile by tile and around other units, to a spot straight across from the target, at its height. A tile
   forward takes {{g:4 ticks}}, one up or down {{g:3 ticks}}, a diagonal one {{g:2 or 7 ticks}} (the grid is slanted). Every
   unit walks at the same speed, whatever its SPD. How far away is set per unit: most stop {{g:2.2 columns}} away, close fighters {{g:1.4}}
   and a few {{g:0.95}}; very big units stay further off. Units we haven't seen in a recorded battle use 2.2.
3. **Waits at the target:** {{g:30 ticks}} with Damage over Time, whose damage lands as it arrives, and {{g:30 ticks}} before a Full attack, while the game
   shows its "Full Attack" label.
4. **Wind-up and hit.** The attack animation plays {{m:one frame a tick}} from arriving. The damage lands on the
   animation's first hit frame (frame 32 lands {{t:32}} after arriving), and the unit leaves when the animation ends
   (a 92-frame attack: {{t:92}}). The frames come {{g:from the game's own animation files}}. Units with no animation file use a
   measured unit's timings, drawn once per battle.
5. **Walk back** in a straight line, at the same speed, to the tile **two columns behind** where it attacked. If that one is
   taken: the tile beside it, then the other side, then other tiles nearby. The tiles of units that are KO'd and not yet
   replaced count as taken. The unit is free again {{g:2 ticks}} after arriving.

If every tile around the target is taken, the unit attacks from where it stands.

An attack that is already on its way still lands after its target is KO'd: it does no damage, but it counts for
abilities ("each time this unit hits ...").

A unit in the middle of its turn that takes an **enemy special's damage**, or that gets Action Bound, loses the
rest of the turn and stays where it was stopped. Its gauge starts filling again from there. (Not Assault Rumble bosses.)

## Heals

- **Self heal:** the unit doesn't move.
- **Nobody hurt** that it could heal: the step becomes a Normal attack instead (the pattern still moves on).
- **Timing:** the heal lands {{m:32 ticks}} after the healer is in place, and its turn is over after {{m:74 ticks}}.
- **Healing a teammate:** the unit goes behind the teammate missing the most HP (itself included), heals everyone of its
  team within the heal's area, and stays there. The area is around **the healer** and works like a special's radial
  range (see [Specials](#specials)): Small is {{g:1.0}}, which counts as 1.6; Medium 2 and Large 3 are guesses.
- A teammate at the **edge of the area** gets less, as with specials.
- Damage over Time doesn't hurt a unit that heals.
- **RCV Bind** stops all healing of the bound unit, from heals, abilities and specials alike.
