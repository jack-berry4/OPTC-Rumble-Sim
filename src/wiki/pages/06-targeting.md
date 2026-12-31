# Targeting

## Who a unit attacks

A unit **remembers** its last target, and an enemy that has just finished attacking it takes that place. If the
remembered enemy can be attacked and stands in the front two columns, the unit goes for it again, whatever its target rule says.

Otherwise an attack looks at the enemy team's **front two columns** only: from its front-most unit, that column and the one
behind it. If nobody there can be attacked, everyone counts.

Each unit has a target rule in its data. Most units **target the nearest enemy**; others target the enemy with the
highest ATK, SPD, HP or DEF, or the lowest HP. Ties go to the nearest. For "highest SPD" it's the full SPD with buffs
(no cap).

"Nearest" is the straight distance on the field; an exact tie goes to the lower slot. (Checked on recorded battles:
{{g:69 of 69}} remembered targets and {{g:147 of 147}} others.) A unit forgets its target when that one is replaced, when it heals, or
when its turn comes and it can attack nobody.

**It can end up hitting a neighbor.** The pick decides which tile the unit walks to. From there it attacks the first
enemy next to that tile that can be attacked: almost always the one it picked, now and then the one beside it. It
still remembers the one it picked.

## Who can be attacked

- **One attacker at a time.** An enemy that is acting, or already being attacked, can't be picked as a target. (Assault
  Rumble's main boss is the exception: see [Assault Rumble](#assault).)
- An enemy must be idle on its tile. A unit still walking back is not a target yet.
- **Provoke:** while an enemy has Provoke, attacks go to it (with several, to the one in the lowest slot). If that one
  can't be attacked right now, the attack goes to someone else as usual.
- If no enemy is free, the unit can't go: the beat passes, and the unit keeps its gauge.

## Specials and heals

A special ignores the unit's target rule and Provoke:

- A special that damages goes to **the enemy closest to your side**, even one that is busy.
- A special that heals teammates goes to the one missing the most HP.
- For any other special its **first effect** decides: one on enemies takes it to the closest enemy, one on your own team
  to your front-most unit (it then stays there).

It fires from the tile right in front of that enemy, or right behind that teammate. If that tile is taken, it tries the next
front-most unit first. Where it stands decides who is in range (see [Specials](#specials)).

An Assault Rumble boss's range attacks pick the same way as a damaging special.
