# Statuses

## Hindrances

| Status | What it does |
|---|---|
| Ability Bind | The unit's ability is paused: its buffs, debuffs and Shields stop working, its triggers don't count, and its own death special and Revive don't work. Adds up like Action Bind. |
| Action Bind | The unit can't act; its turn gauge is emptied and stays empty, and a turn it had started is lost. Its special still charges and its ability still works. A second bind adds its time to the one running (5 s left + a 10 s bind = 15 s; at most {{g:99 s}}). |
| Special Bind | The unit attacks even with a full bar and keeps the bar. Adds up like Action Bind. |
| RCV Bind | The unit recovers no HP at all. |
| Paralysis | A {{g:70%}} chance on each attack or heal (a Confused attack too) that it does nothing: the unit walks up, stands there for {{g:60 ticks}} and walks back; the pattern step is used up. A full special still fires. Adds up like Action Bind. |
| Confusion | The unit attacks its teammates (below). |
| Damage over Time | 5% of max HP per level at each regular attack, up to {{m:Lv 10}} (see [Hits and damage](#damage)). |
| Half Stats | ATK, DEF, SPD and RCV halved, buffs included (not HP). Half ATK / DEF / SPD / RCV halve one stat. |
| Forced Out | The unit leaves the field for the duration: it can't act or be targeted and its ability is off; its special keeps charging and it keeps its teammates' buffs. Then it comes back to the tile it was on. |
| Special CT delay | Takes a share of the unit's full bar away, in whole points rounded down. |
| Stat debuffs | Buff levels down (see [Buffs](#buffs)). |

A new Confusion or RCV Bind **replaces** the old one, even if that had longer to go.

### Confusion

On each turn while Confused the unit **attacks a teammate** as an enemy would: it picks one by its usual target rule,
walks to the tile an enemy would attack from, hits with the usual damage and dice, and steps back its own way. The
teammate must be free to be attacked (idle, not already under attack); if none is, the unit waits and keeps its gauge.

- **Full special bar:** the special fails. The unit steps one tile, **loses its whole special charge** and stands there
  for {{g:60 ticks}}. Under Special Bind it attacks a teammate instead and keeps its full bar.
- **No teammate left on the field:** it steps one tile and its turn is over; it keeps its charge.
- **A heal** goes to the enemy missing the most HP. A self heal still heals the unit itself.

### Everyone Forced Out

If a team has no unit left on the field and at least one Forced Out, its Forced Out units are KO'd at once ("rumbled
out"): as many as it has bench units to replace them, or all of them if the bench is empty, and then the team loses.

## Boons

| Boon | What it does |
|---|---|
| Haste | The unit goes before the gauge order at the next beat. |
| Provoke | Enemy attacks go to this unit while it can be attacked. A second Provoke adds its time; one on other teammates ends it here. |
| Shield | Soaks {{g:600}} HP of damage per level. |
| Counter | Strikes back after a regular attack with its own ATK (x1 unless stated). |
| Damage Reflect | Takes a share less damage and sends a multiple back. |
| Revive | The first time the unit's HP reaches 0 it comes back with the stated share of its HP (50% if none is given). For {{g:62 ticks}} it can't act or be hit. |
| On Death | A death special (see [KOs and the bench](#ko-and-bench)). |
| Switch | Swaps the unit with a bench unit: "1st sub" is the next one to come in. The two trade places; the one going out keeps its HP but loses its statuses and the buffs specials gave it, the one coming in takes over its special charge, turn gauge and Haste. |
| Immunity | "Immune to Paralysis for 20 s": that status can't land on the unit. |
| Evade | A chance to shrug off what it names while it lasts (below). |
| Cleanse | Switches off the effects behind the named stat debuffs, for everyone they were on, or removes the named status; "all" means every stat debuff. |
| Heal over time | Heals an amount every few seconds for a while, the last second included, also while Forced Out. |
| Special CT boost | Adds a share of the unit's full bar, in whole points rounded down. |

### Evade

Each time something an Evade covers tries to land, the Evade's chance is rolled; on a success it doesn't land. A second
Evade of the same kind adds its time to the first. An ability's statuses and damage can't be evaded; its stat debuffs and
Special CT delays can.

- **Stats Down** stops new stat debuffs, from specials and abilities (those already on stay).
- **Half Stats** stops every kind of halving.
- **A named status** (Action Bind, Paralysis, Confusion, Forced Out, Damage over Time ...) stops that status.
- **Fixed / Percentage / DEF-ignoring damage**: that special damage does 0 instead (still counted as a hit).
