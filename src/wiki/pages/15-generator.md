# How the team generator picks teams
<!-- Describes src/engine/generator.ts and the phase names in src/ui/genPhases.ts: keep the numbered phases below in
     step with those (one item per phase). -->

The team generator looks for the best team you can make from your units against **one enemy team** (or boss team),
within the cost limit and the one-per-character rule. The rules it plays with show next to its start button
(**Rules: today's**, **none** (only the game's last-30-seconds rule), **another day's** or **custom**; hover for the full list).

Teams that only differ in where their empty places are count as one team: the units after an empty place move up to
fill it when the battle starts, so the generator keeps the filled-up version.

## How it scores a team

- **Pirate Rumble:** the team's win rate against the enemy team.
- **Assault Rumble:** the score you can count on. You say how many tries you have and how sure you want to be; the
  generator ranks teams by the score they reach at least once in that many tries, that often.
- **Build differences** (its own section, after Search depth): for each build part (Rumble key, LLB, level, Limit Break, main
  special level, sockets, potentials, cotton candy), on your team and on the opponent's, one of three: **Max** holds it
  at its maximum, **As entered** keeps it as the team has it, **Vary** changes it in about two thirds of the battles.
  Hover a part for what Vary and Max do to it and, where measured, how much a one-step change moved win rates on its
  own (the key ~21 points, LLB ~11, potentials ~0.6). The Rumble special and ability levels are never varied or maxed:
  they stay as entered (max by default). Units with stats you typed in, and parts marked confirmed, always stay as
  entered (so do bosses, bench fillers and level-1 copies); units with special customizations follow the choices, and
  Max never lowers what they have. By default your team's main special, potentials and cotton candy vary; the
  opponent's Limit Break, potentials and cotton candy vary and its main special and sockets are at max.
- **Steady teams** are on when any part varies: a third of the battles use the builds as entered, the rest six seeded
  mixes of changed builds. Four mixes stay **near** what's entered: each part a step or two away now and then more (no
  change a third of the time, then each bigger change half as likely). Two go **anywhere**: each part a value drawn
  evenly from its whole range, whatever was entered, to see whether the win rate holds or crashes. Limit Break only
  ever takes three values: none, the usual max, or the expanded max with its key. So a team that only wins with exact
  builds ranks lower during the whole search, and the top teams get a final steadiness check (below). The Battle
  Simulator's changed enemy builds use the same mixes (the opponent's Limit Break, potentials and cotton candy). Varying
  the key, LLB, level or sockets moves results far more; do it only when you don't know the opponent's.
- **Depends most on** (Pirate Rumble): under each team, the Rumble keys, LLB and special levels it would miss most, with
  about how many points of win rate strong teams lose without them. The note above the results names the ones to check
  first on the opponent's team.
- Each search plays new random battles unless you untick that under Advanced; a resumed search keeps its own.

## How it narrows things down

Every team in a round plays a few battles, and each gets a **95% range** (where its real win rate or score most likely
is). After each step:

- teams whose whole range is below the best team's range drop out at once;
- of the rest, at most a third go on (those that could still be the best, by the top of their range), plus every
  team at or above your target;
- they play 3× as many battles, up to 500 (past ~500 a win rate hardly moves: ±2 points against ±1.6 at 1,000).

| Teams | Battles each |
|---|---|
| 240 | 24 |
| 80 | 72 |
| 27 | 216 |
| 9 | 500 |

A round ends sooner when one team is clearly ahead of all the others. Easy opponents end fast; close races play
more. A team that reaches your target ends the search right away (after its check).

**Search depth** sets these numbers: **Quick** (first result only), **Normal**, **Thorough** (more battles and
patience) and **Until I stop**, or **Custom** (first step, growth, share kept, battles per team, final check, and
how many rounds of bigger changes with nothing better before it stops).

**Max runs** (part of the depth: 1,500 Quick, 5,000 Normal, 10,000 Thorough, 20,000 Until I stop): no team plays the
same setup (units, builds, opponent, rules) more than that, over every search and every seed. Past that its result is known, so it's reused and the time goes to
new teams.

## The phases

1. **Units.** Picks the units it may use and their builds (plus low-level death-special copies and support recruits,
   if ticked). With your box it uses each unit's strongest copy; for death-special units it can also use a low-level
   extra copy (or the 5★ form) from your box, shown with a **Lv** badge.
2. **Starting teams.** Tries the site's base teams (a unit you don't have is replaced by a listed substitute or a
   similar unit), your teams, teams generated before (from your box for a box search, else from every unit), and a
   team built around each group your units boost. The best 4 go on.
3. **Single changes.** Swaps one unit in, or swaps two places (order, bench). A change that beats the team replaces
   it; repeat. With bench fillers on, rarely used bench places become fillers at the start of each round.
4. **Two-unit changes.** Only when no single change helps: two changes at once, for units that only work together.
5. **Final check.** The 3 best teams and the best team of each other kind (up to 6) play many more battles, so the
   ranking is solid. It runs after the first climb, so a result shows early, and again after the other kinds of
   team have been improved. A team that reaches your target
   win rate (or score) is checked the same way, then the search stops. Then the top 3 play again with slightly
   changed builds (the parts set to Vary under Build differences; level-1 units and confirmed parts stay as entered). The range of
   results shows next to each team's Use button, green when it hardly changes, yellow when it falls a bit, red when it
   falls a lot (the team depends on the builds being exactly as set).
6. **Bigger changes.** If it keeps going: rebuilds part of the best team (every third time the best team of another
   kind), then improves again. It stops after a set number of these rounds in a row with nothing better. The best
   team found stays on top.

## Kinds of team

Teams that share 6 of their 8 units are one **kind**. Change the number above the results at any time: lower puts more
teams together, so the kinds differ more, and **8** lists every team on its own. The search itself doesn't change. The results show the best kind first and then the best team of
each other kind, so a different team that does nearly as well isn't hidden behind reorderings of the best one.
**+ N similar teams** opens the rest of a kind; units not in its lead team are marked. The bar next to each result is
its 95% range: **solid** (within ±4 points), **fair**, or **rough** (still few battles).

## Which units

You don't need to load your box. **Which units** counts who is in and who is left out. You set it in three steps:

1. **Start with** a list: every unit, or only those in your box. Then how wide to search it: the most relevant units, a
   wider pool, or all of them.
2. **Bulk edit:** units that came out together, newest first. Set a batch you didn't pull from to **Out**, and all of it is
   left out. Under Advanced, leave out units by origin (for example Anniversary), type, style, class or age.
3. **Your own changes:** add or leave out any single unit, in a batch or in the full list. Search finds every unit, also
   ones outside your list. **★ Must use** puts a unit on every team tried (up to 8, as long as they fit one team). Your
   changes are listed there; tap one to undo it.

Your own changes win over your box and the bulk edit: a unit you added stays in when its batch is out. Switching a batch
in or out again resets the changes to its units.

On a team it found, tap a unit to say you don't have it, keep it in or change its build: the search goes on from what
still holds.

## How they're built

This is separate from which units are used:

- **Take builds from** your box, or use a default build for every unit. With your box, units it doesn't have use the
  default build. For example, you can search every unit and still use your real builds for the ones you own.
- **The default build:** pick the one closest to most of your units. Tick more than one (for example Lv 99 and Lv 120) and
  each unit is tried at each, which makes rounds longer.
- **Single units' builds:** pick a build, then tap the units that have it. This wins over both of the above.

## Investment Test

The **Investment Test** tab (next to Battle Simulator and Team Generator) shows which units of a team are worth
building further against an opponent. **Check investments**, under a win rate or on the best team the generator
found, loads that matchup into it; otherwise it tests the teams above.

It has two parts, each with its own checkbox:

- **Best order first** keeps the same units and only swaps places (field and bench). It tries every swap of two
  places, plays the promising ones more, and keeps a swap only if it also wins on battles it wasn't picked on. It
  repeats that up to four times. **Use this order** puts the result into your team.
- **Investments** then tests what to build, in the best order found.

You can stop during the investments and still see the order.

For the investments, each unit walks up one path, cheapest first, each step on top of the ones before it:

1. **CC, potentials & skills**: everything but the keys and LLB maxed: level within its LLB tier, Rumble special and
   ability levels, main special level, cotton candy (up to your account's max), potentials, sockets.
2. **Gold key**: the Limit Break expansion (or finishing the Limit Break).
3. **Each further LLB tier**: 0 → 1, 1 → 2, and so on up to 5. Copies in all for each LLB level: 1 for Lv 99, 2 for
   105, 3 for 110, 5 for 120, 7 for 130, 10 for 150 (a wanted poster counts as a copy).
4. **Rumble key**: its own step, right after the LLB tier that reaches the level it needs (Lv 120, LLB 3, for most
   units), so the LLB and the key each show what they add.

So the steps overlap the way builds do (fully built has the key, LLB 5 has LLB 4) and a unit's steps add up to the unit
fully built. Every version plays the same battles as the team as it is, so luck mostly cancels; the steps that could
reach the minimum get more battles.

- **Best next steps** (the default view) lists every step worth 1 point or more, best first. A step further along a
  path says which cheaper steps it was measured after. A unit whose steps are each worth less but add up to 1 point
  or more gets one **combined** row for its whole path.
- **By unit** shows each unit's whole path and its total, sorted by gain or by place.

The settings: which kinds of step to take, **Max Posters Spent per unit** (copies or wanted posters; LLB tiers past
it are skipped), which units to test (all, the field only, or click the portraits), the precision (battles per step:
Quick, Normal, Thorough, or Custom with your own numbers), and whose team it is. Changes under 1 point (Assault: 1% of
the average score) count as little effect.

**Opponent's unknown stats at maximum** (in the generator: every opponent part set to Max under Build differences) counts every part of the
opponent's builds that isn't confirmed (read from the game or set by hand) as maxed: LLB 5 and its level, the Rumble
key, the whole Limit Break, cotton candy, potentials, sockets and the main special level (the Rumble special and ability
stay as entered). Units with stats you typed in, and
bosses, stay as they are; units with special customizations are raised too, never lowered.

It is for that one matchup: a unit worth building shows up again and again across the opponents you meet.

When the generator searched your box, **What if my box were fully built?** runs the same search with every box unit
at its full build, and lists what the best team it finds would need (copies, keys, Limit Break) next to your best
team as your box is. Its **Check investments** loads that team, at your real builds, into the Investment Test.

## Bench fillers

With **Also try support recruits and bench fillers** ticked, a bench place that comes in **15% of the time or less**
(adjustable right under it), or an empty one, can become a **filler**: a place there for its HP (Assault Rumble's life
score) and for the team conditions it keeps, not for what it does in the battle.

- Once a team's bench places have been measured, the ones at or under the threshold become fillers right away (one
  quick check that the team isn't clearly worse), rather than competing with every other change: their own gain is
  small, but they free the rest of the team.
- Fillers go to the back of the bench, so the real bench units still come in first. The unit a place had stays one
  of its options, so a filler never has less HP than what it replaced.
- The search doesn't change or swap fillers. Every time the rest of the team changes, they're picked again: the
  conditions the other units no longer meet (a teammate's "3 or more [STR] crew members", "when Shanks is on your
  crew") are handed to the fillers, so a unit that was only there for a condition can be swapped for a stronger one.
- Each filler is the unit with the most HP that keeps the most of those, fits the cost the rest of the team leaves,
  keeps the one-per-character rule and breaks no condition that holds (such as "no [INT] crew members"). Support
  recruits (cost 1) are among the units tried.
- In the results a filler is a **?** with the conditions it was given; hover it (or tap it) for the units that fit,
  with their HP and cost. Using or saving the team puts in the first one, the one simulated.

## Below the max Assault level

Below Assault Lv 10 the game's bosses go down like any unit. The generator still treats them as going into Break at
0 HP (staying in, with all damage counting), and says so when you run it: its scores are for comparing teams.

## Generated teams

When a run ends or is stopped, its top team goes to the **Generated** tab of your saved teams, with its result, mode,
whether it came from your box, and the opponent it was tested against (**Load that opponent** puts it back). Delete any you don't want, or turn this off in the site settings. Later searches
start from them.

## Pause and resume

Pause any time and resume later: the search is saved in this browser. Change the opponent, rules or units and
**Resume** reuses what still holds; **Restart** starts over. Results are simulated, not checked in the game.
