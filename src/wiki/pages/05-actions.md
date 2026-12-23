# Actions and movement

## The field

The field is a grid of tiles. Units walk in straight lines but only stand still on tile centers. Each team starts in
the same shape, mirrored: slots 1, 2 and 3 on a diagonal toward the enemy, slot 4 below the middle, slot 5 at the
back {{m:(measured on recordings)}}. A tile counts as taken if a unit stands on it or is heading to it.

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

1. **Picked.** The unit picks its target (see [Targeting](#targeting)). A Full attack first waits {{m:30 ticks}} while
   the game shows its "Full Attack" label.
2. **Walk up** at about {{m:24 px a tick}} (950 px/s; every unit walks at the same speed, whatever its SPD) to the free tile nearest
   a point in front of the target, at the target's height. How far in front is set per unit: most units stand about
   {{m:212 px}} away, close fighters about {{m:110 px}}.
3. **Damage over Time**, if it has any: its damage lands on arriving and the unit stands stunned for {{m:33 ticks}} before
   attacking (see [Statuses](#statuses)).
4. **Wind-up and hit.** The attack animation plays {{m:one frame a tick}} from arriving. The damage lands on the
   animation's first hit frame (frame 32 lands {{t:32}} after arriving), and the unit leaves when the animation ends
   (a 92-frame attack: {{t:92}}). The frames come {{g:from the game's own animation files}}. Units with no animation file use a
   measured unit's timings, drawn once per battle.
5. **Walk back** at about {{m:27.5 px a tick}} (1,100 px/s) to a free tile **two rows back and 1, 2 or 3 tiles behind** the attack tile,
   picked at random among the free ones. The unit is free again {{g:2 ticks}} after arriving.

An attack that is already on its way still lands after its target is KO'd: it does no damage, but it counts for
abilities ("each time this unit hits ...").

A unit hit by special damage after it has arrived but before its hit cancels its attack and stays where it is.

## Heals

- **Self heal:** the unit doesn't move. At full HP the step becomes a Normal attack instead (the pattern still moves
  on).
- **Healing a teammate:** the unit goes behind the free teammate with the lowest HP share, heals it and everyone of its
  team within the heal's area, and stays there. The heal's area is a circle around the healed teammate: Small has a radius of {{g:1 tile}}, Medium 1.6 tiles and
  Large 2.78 tiles (Medium and Large not measured yet).
- **RCV Bind** stops all healing of the bound unit, from heals, abilities and specials alike.
