# The battle at a glance

Pirate Rumble is an automatic battle: you pick the teams and their order, then the units act on their own. This
wiki explains every rule the simulator follows, so you can tell why a battle went the way it did.

It describes the **Current** battle engine. Global Site Settings can switch every battle to the **Classic** engine
(the one from version 1.0, built mostly from battle videos), kept for comparison.

## Teams

- Each team has **5 units on the field and 3 on the bench**. Any place may be left empty, but when the battle starts
  the units after an empty place move up to fill it, bench units onto the field too: a team with units in places 1,
  3 and 5 plays with them in places 1, 2 and 3. Only a team with no units at all can't play.
- A team costs at most **300**. Two units of the same character (the same family, e.g. two Luffys) can't be on one
  team.
- The bench comes in from the left: the first bench unit replaces the first unit KO'd, and so on.
- Your team is on the left and attacks; the opponent is on the right and defends.

## Winning

- The battle lasts {{g:100 s}} of battle time ({{t:4000}}).
- **You win by defeating every enemy unit, bench included, before time runs out.** Otherwise the defender wins, even
  if you have more units left.
- The clock stops during cut-ins (specials, bench entries, ability announcements): turn gauges, special bars, the
  turn beat and every status timer wait. A special stops it from the moment its unit is picked: the walk up and the
  special itself take no battle time, and the clock runs again as the unit walks back. Cut-ins change nothing else,
  so the simulator treats them as instant. The replay can show them at their real length ("Full game time"): a bench
  entry takes {{m:2.03 s}}, a special about {{m:2.07 s}} plus {{m:1.23 s}} for each of its parts. These are real
  seconds of the recording, not battle ticks (the battle clock is stopped while they play).

## One battle, step by step

1. Every unit's **ability** switches on (bench units' abilities wait until they come in).
2. Every {{g:61 ticks}} (1.525 s) one unit gets a turn. Who goes is decided by a gauge that fills with SPD: see
   [Turn order](#turn-order).
3. On its turn a unit walks up to an enemy and does the next step of its **action pattern** (Normal, Power or Full
   attack, or a heal), or fires its **special** if the special's bar is full: see [Actions](#actions) and
   [Specials](#specials).
4. Hits roll dice for guard, miss, critical hit and knock-back: see [Hits and damage](#damage).
5. KO'd units are replaced from the bench: see [KOs and the bench](#ko-and-bench).

## Time: ticks

The game runs its battles in **ticks** of {{g:1/40 s}}: everything on the field happens on a tick, and the simulator
counts battle time the same way. This wiki gives battle timings in ticks; hover or tap a tick count (dotted
underline) to see it in seconds. A few to know:

| Ticks | Seconds | What |
|---|---|---|
| {{t:1}} | 0.025 s | one tick |
| {{t:40}} | 1 s | one special charge point at the usual speed |
| {{t:61}} | 1.525 s | one beat: a unit's turn |
| {{t:4000}} | 100 s | the whole battle |

Durations the game itself writes in seconds (a "15 s" bind, "in the last 30 s", a special's charge time) are given
in seconds as the game writes them; 1 s is {{t:40}}.

## What is random

Most of a battle follows from the teams. These parts are rolled:

- the dice of each regular hit (guard, miss, critical hit, knock-back);
- where a unit walks back to after attacking;
- chances inside specials and abilities ("70% chance of Confusion", "2 random enemies");
- the animation lengths of units whose attack hasn't been measured or read from the game (drawn once per battle).

Each kind of roll has its own random stream, so a special's 1st, 2nd and 3rd use pick the same targets and land the
same chances whatever moment they fire. A **win rate** is many battles with different rolls; the site shows it with
its margin of error.

## How to read this wiki

Numbers with a badge come straight from the game. A camera badge means it was **measured from game footage** or
screenshots; a data badge means it was **read from the game's own data files or its in-game help**. Hover or tap a
badge to see which. A tick count with a dotted underline is battle time: hover or tap it for seconds. Everything else describes how the simulator handles it: rules confirmed by players, or the
simulator's best reading where the game hasn't been measured yet ([What's still assumed](#assumptions)).
