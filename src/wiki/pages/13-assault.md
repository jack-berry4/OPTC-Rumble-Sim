# Assault Rumble

Assault Rumble pits your team against a team of **bosses** for a score. Everything in the other pages still applies;
this page lists what is different.

## The bosses

- A boss team has up to 4 bosses, all on the field from the start.
- A boss is its own character, not the playable unit it looks like: its own stats, SPD, DEF, ability, special and
  action pattern.
- **Boss stats:** the boss deck's stats x the same potential and socket multiplier as a player unit x the Assault
  level's multiplier: HP {{g:x1.00 to x3.50}}, ATK {{g:x1.01 to x1.40}}, RCV {{g:x1.01 to x1.10}} from Lv 1 to Lv 10.
  The deck's "plus" values don't count, as the game's Lv 10 stat screens show.
- Bosses share a resistance package: immunity to some statuses (it varies by boss: Forced Out, Special Bind, Action
  Bind, Confusion, Paralysis) and {{g:85%}} less percentage damage. Damage over Time is **not** reduced by it.
- **The main boss** (the first one) holds several places in the NEXT queue: {{g:1 + the deck's extra turns}}
  (Blackbeard 4 places, Akainu 3). Its places keep filling while it acts, so it goes again about the first beat it is free.
  It still does one thing at a time.
- **Several of your units can attack the main boss at once.** The other bosses take one attacker at a time, as usual.
- **Range attacks:** some boss pattern steps ("Medium Range Power Attack") hit the target and every enemy within the
  radial special range around the boss (radius: small 1.2 tiles, medium 2.3 tiles), each with its own dice. They skip the Damage over
  Time and Paralysis checks.
- Parts of your units' kits marked "During Assault Rumble" work here.

## At 0 HP

- **At the max Assault level (10)** a boss at 0 HP shows **Break!** instead of its HP bar, stays on the field and
  keeps acting. It can't be healed back above 0.
- **Percentage damage** ("HP 30% reduction") does 0 to a boss in Break: it goes by the HP the boss has left. Use
  it before the Break. Other hits, fixed damage and Damage over Time still count.
- **Whether a boss in Break takes more damage is unknown.** The simulator adds none by default (x1 by default;
  adjustable in the score settings). What's been checked points to no increase: Damage over Time on broken bosses is
  {{m:exactly the usual amount}}, and the one hit compared before and after Break fits no increase too.
- Below the max level bosses go down like any unit, and damage only counts down to 0 HP (checked against a
  real result).
- The battle runs its 100 s unless your team is wiped out; you still score then.

## The score

```
score = (damage score + life score) x every modifier that applies
```

- **Damage score:** all damage dealt to the bosses (at the max level, also past 0 HP).
- **Life score:** the HP left on your units. A bench unit that never came in counts its full HP; a KO'd unit counts 0.
  At the max Assault level each HP is worth {{m:2.9}} points; below it, 1 (not measured).
- **Modifiers**, multiplied together:

| Modifier | Value |
|---|---|
| Assault level | {{m:x(1 + 0.125 per level above 1)}}, x2.5 at Lv 10 |
| Defeating the boss team | by when the **first** boss broke: {{m:x2.00 within 10 s}}, then 0.05 less per 5 s (19 s: x1.90, 24 s: x1.85) |
| Trusty characters you own | per character, from the season {{g:x1.15 to x1.65}}; each one you own multiplies (two x1.4 = x1.96) |
| OPTC level | {{g:x1.05 to x1.40}} by your account's OPTC level (not your Pirate Level): x1.05 from level 58, x1.10 from 61, x1.15 from 73, x1.20 from 85, x1.40 from 97 (x1.4 by default). **Not shown on the results screen.** |

With these, the score matches the game's results screens exactly for the 13 results checked (two accounts:
x1.40 and x1.15 OPTC level bonus). The defeat bonus's
steps are fitted to two timed results, so they may be a little off. The multipliers come from what you pick:
the boss team you load (its Assault Lv), the trusty characters you tick (the box ticks them when you pick a season),
and your OPTC level. Tick **Use custom multipliers** in the score settings to set them yourself instead.

## Not modelled yet

A special used one beat after a boss's turn starts can cut that turn short in the game (seen twice). The simulator
doesn't do this.
