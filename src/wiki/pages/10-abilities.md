# Abilities and resistances

## When an ability works

- **Every unit on the field has its ability on.** A bench unit's ability does nothing until it comes in.
- **Ability Bind** pauses it: its buffs, debuffs and Shields stop working and come back when the bind ends, and its triggers
  don't count meanwhile. A Forced Out unit's ability pauses the same way while it is away.
- A stat buff or debuff from an ability **holds while its condition holds** (checked every {{t:20}} and on every KO and
  entry). Any other kind of ability effect (special charge, heal, Shield, Haste ...) without a trigger fires **once each
  time its condition turns true**.
- **"On arrival"** effects happen once when the unit comes onto the field (battle start or from the bench), if their
  condition holds then.

## Conditions

- **Time:** "for the first 40 s", "in the last 60 s", "after 30 s". The game counts whole seconds, and for some units
  "the first 40 s" includes second 40: it lasts until 41 s.
- **HP:** the owner's HP above or below a share, the share itself included.
- **Counts:** "if there are 4 or more [Blackbeard Pirates] crew members" counts the whole team of 8, bench and KO'd
  units included, when the text means the team's make-up; other counts look only at units still in the fight.
- **Named characters:** "when X is on your crew" counts X anywhere on the team.
- **Statuses:** "if this character has Provoke".
- **Game mode:** parts for other modes ("During Assault Rumble") only work in that mode.

## Triggers: "the first N times ..."

A triggered ability fires **every time** its event happens, until it has fired N times. Each trigger of each unit
counts on its own. A triggered stat buff stacks once per firing (for example "the first 5 times this unit takes damage,
Giants ATK up Lv 2" can reach ATK +10). The levels go to everyone the text names, on the bench too: a unit that comes in
later already has the ones given before.

The events: the unit hits, takes damage, heals, guards, lands a critical hit, blows an enemy away, receives a status
("receives Paralysis") or receives healing, or an enemy or crew member is defeated.

- **Defeated** units count for everyone: each KO, whoever or whatever caused it.
- **Receiving healing** counts every heal: from attack patterns, specials and abilities, and each tick of healing over time.
- **Taking damage** counts a hit that a Shield soaks up too.

**"Lands a hit" / "when dealing damage"** counts regular attacks, **special damage** and damage sent back by Counter or
Reflect. Each hit of a special counts once, however many enemies it reaches; Damage over Time doesn't count.

## Boons tied to time

A boon such as "in the last 60 s: Haste to Free Spirit units" is given **once, at the moment the condition turns
true**, to the matching units on the field, and again to each matching unit that comes onto the field (from the bench
or back from Forced Out) while it holds.

## Resistances

A unit's resistances are always on, from the start, and can't be bound:

- **Damage resistance:** a share less damage from a color or class.
- **Damage boost:** more damage against a color or class.
- **Status resistance:** a chance to shrug off a status (Paralysis, Special Bind ...).
- **Damage-type resistance:** less fixed, percentage or DEF-ignoring damage.
- **Healing:** heals a fixed amount every few seconds.

## Revives for the team

Some abilities revive teammates ("the first time a [SWORD] crew member is defeated ..."). Such a revive works the
stated number of times **for the whole team together**, the owner included when it matches, and only while the owner
is on the field with its ability on and the condition holds. A unit's own revive is used before its team's.
