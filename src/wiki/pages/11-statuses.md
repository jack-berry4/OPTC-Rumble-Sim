# Statuses

## Hindrances

| Status | What it does |
|---|---|
| Ability Bind | The unit's ability is off: its buffs to others vanish, its triggers don't count, and its own death special and Revive don't work. |
| Action Bind | The unit can't act; its turn gauge holds. Its special still charges and its ability still works. A second bind adds its time to the one running (5 s left + a 10 s bind = 15 s). |
| Special Bind | The unit attacks even with a full bar and keeps the bar. Adds up like Action Bind. |
| RCV Bind | The unit recovers no HP at all. |
| Paralysis | Picked for a regular attack, the unit doesn't move or hit: it stands still for {{m:33 ticks}} and its gauge starts over; the pattern step is used up. A full special, a heal or a Confused attack still happen. |
| Confusion | The unit attacks its nearest teammate (below). |
| Damage over Time | 5% of max HP per level at the start of each regular action, up to {{m:Lv 10}} (see [Hits and damage](#damage)). |
| Half Stats | ATK, DEF, SPD and RCV halved, buffs included (not HP). Half ATK / DEF / SPD / RCV halve one stat. |
| Forced Out | The unit leaves the field for the duration: it can't act or be targeted and its ability is off; its special keeps charging. Then it comes back to its tile. |
| Special CT delay | Takes a share of the unit's full bar away, in whole points rounded down. |
| Stat debuffs | Buff levels down (see [Buffs](#buffs)). |

Other statuses (Paralysis, Confusion ...) landing again simply run side by side: the unit has the status until the
last copy ends.

### Confusion

On each turn while Confused the unit **attacks its nearest teammate** as an enemy would: it walks to the tile an
enemy would attack from, hits with the usual damage and dice, and steps back its own way. The teammate must be free to
be attacked (idle, not already under attack, with a free tile in front of it).

If the unit's special bar is full (and it isn't Special Bound), or no teammate is free, it doesn't attack: it is
**knocked one tile back toward its own side**, stops for {{t:40}}, and **loses its whole special charge**. Under Special
Bind it attacks a teammate and keeps its full bar.

### Everyone Forced Out

If a team has no unit left on the field and at least one Forced Out, all its Forced Out units are KO'd at once
("rumbled out"). The bench comes in for them as after any KO; a team with no bench left loses.

## Boons

| Boon | What it does |
|---|---|
| Haste | The unit goes before the gauge order at the next beat. |
| Provoke | Enemy attacks go to this unit; attackers wait while it is busy. |
| Shield | Soaks {{g:600}} HP of damage per level. |
| Counter | Sends regular-attack damage back (1x unless stated). |
| Damage Reflect | Takes a share less damage and sends a multiple back. |
| Revive | The first time the unit's HP reaches 0 it comes back with the stated share of its HP (50% if none is given). |
| On Death | A death special (see [KOs and the bench](#ko-and-bench)). |
| Switch | Swaps the unit with a bench unit: "1st sub" is the next one to come in. The two trade places; the one going out keeps its HP, the one coming in takes over its special charge. |
| Immunity | "Immune to Paralysis for 20 s": that status can't land on the unit. |
| Evade | A chance to shrug off what it names while it lasts (below). |
| Cleanse | Removes the named debuffs; "all" removes every debuff and hindrance. |
| Heal over time | Heals an amount every few seconds for a while. |
| Special CT boost | Adds a share of the unit's full bar, in whole points rounded down. |

### Evade

Each time something an Evade covers tries to land, the Evade's chance is rolled; on a success it doesn't land. **Evade
only works against specials**: an ability's debuffs, statuses and damage always land. The one exception is Special CT
Delay, which Evade also stops when it comes from an ability.

- **Stats Down** stops new stat debuffs (those already on stay).
- **Half Stats** stops every kind of halving.
- **A named status** (Action Bind, Paralysis, Confusion, Forced Out, Damage over Time ...) stops that status.
- **Fixed / Percentage / DEF-ignoring damage**: that special damage does 0 instead (still counted as a hit).
