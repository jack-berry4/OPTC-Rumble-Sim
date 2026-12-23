# KOs and the bench

## Bench entries

- A KO'd unit is replaced {{m:72 ticks}} later by the next bench unit (the leftmost first), on **that slot's starting
  tile**, wherever the KO'd unit fell.
- The unit coming in takes over the KO'd unit's **special charge** and **turn gauge**.
- After several KOs at once, the bench units come in together.
- Its ability switches on and its "on arrival" effects happen as it comes in.

## The end

The battle ends when one side has no unit left anywhere (field, bench or Forced Out), or at 100 s. See
[The battle at a glance](#overview) for who wins.

## Death specials (On Death)

Some units fire their special when they are KO'd.

1. When such a unit's HP would reach 0, it **stays at exactly 1 HP, waiting**. An action it had started is dropped,
   and its special bar is filled.
2. While it waits it **can't be targeted** for attacks, its HP **can't go below 1** and heals don't raise it. It still
   counts as alive.
3. It goes **to the top of the queue**. At the next beat with an enemy to aim at, it picks a target like any special,
   **walks up to it** and fires on arrival (the clock stops for it, as for any special). Then it is KO'd.
4. If no enemy can be aimed at, **everyone waits**: no other unit gets a turn until it can go. (Units already acting
   finish what they are doing.)
5. If it is Confused, Action Bound or Special Bound when its turn comes, the attempt fails and it is KO'd without
   firing.
6. **Ability Bind:** a death special that comes from the unit's own ability is an ability, so Ability Bind stops it.
   Bound when it is KO'd, the unit just dies (no waiting). Bound while it waits, it checks right before it would move
   at its turn, and just dies. A death special given by another unit's special still works while bound.
7. If the enemy team runs out of units while it waits, or its special finishes them, its team wins with it still
   alive.

Several waiting units go one per beat, in the usual tie order. A death special works once unless its text says
otherwise.

## Revive

The first time a unit with Revive would be KO'd it comes back with the stated share of its HP instead (after its
death special, if it has one). A unit's own Revive from its ability is off while it has Ability Bind. Buffs, statuses, gauge, charge and position stay as they were. Team revives from
abilities are covered in [Abilities](#abilities).
