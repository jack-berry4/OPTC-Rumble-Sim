# KOs and the bench

## Bench entries

- Once a KO'd unit has gone down, {{m:63 ticks}} pass until the next bench unit comes in (the leftmost first), on **that slot's starting
  tile**, wherever the KO'd unit fell. If someone stands there: on the free tile nearest to it.
- After a special the wait counts from the end of its stop: {{m:62 ticks}} if it KO'd one unit, 82 for two, 108 for
  three, 158 for four or more.
- The unit coming in takes over the KO'd unit's **special charge**, **turn gauge** and **Haste**.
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
3. It goes **to the top of the queue**. At the next beat it picks a target like any special,
   **walks up to it** and fires on arrival (the clock stops for it, as for any special). Then it is KO'd.
4. If there is no enemy on the field to aim at when its turn comes, it is KO'd without firing.
5. If it is Confused, Action Bound or Special Bound when its turn comes, the attempt fails and it is KO'd without
   firing.
6. **Ability Bind:** a death special that comes from the unit's own ability is an ability, so Ability Bind stops it.
   Bound when it is KO'd, the unit just dies (no waiting). A bind that lands while it waits comes too late. A death special
   given by another unit's special still works while bound.
7. If its special finishes the last enemies, its team wins with it still alive.

Several waiting units go one per beat, in the usual tie order. A death special works once unless its text says
otherwise.

## Revive

The first time a unit with Revive would be KO'd it comes back with the stated share of its HP instead (after its
death special, if it has one). A unit's own Revive from its ability is off while it has Ability Bind. Buffs, statuses, charge and position stay as they were; its turn gauge starts over, and for {{g:62 ticks}} it can't act or be
hit. Team revives from
abilities are covered in [Abilities](#abilities).
