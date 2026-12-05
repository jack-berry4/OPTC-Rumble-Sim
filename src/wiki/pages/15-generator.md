# How the team generator picks teams
<!-- Describes src/engine/generator.ts and the phase names in src/ui/genPhases.ts: keep the numbered phases below in
     step with those (one item per phase). -->

The team generator looks for the best team you can make from your units against **one enemy team** (or boss team),
within the cost limit and the one-per-character rule.

## How it scores a team

- **Pirate Rumble:** the team's win rate against the enemy team.
- **Assault Rumble:** the score you can count on. You say how many tries you have and how sure you want to be; the
  generator ranks teams by the score they reach at least once in that many tries, that often.
- Every team plays **the same simulated battles** against this opponent, so differences come from the teams, not luck.

## How it narrows things down

Many teams play a few battles; after each step the weaker two thirds drop out and the rest play 3× as many:

| Teams | Battles each |
|---|---|
| 240 | 24 |
| 80 | 72 |
| 27 | 216 |
| 9 | 648 |
| 3 | 1,944 |

**Max runs per battle** (5,000 by default, in Advanced): no team plays the same setup (units, builds, opponent, rules)
more than that, over every search and every seed. Past that its result is known, so it's reused and the time goes to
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
5. **Final check.** The 5 best teams play many more battles, so the ranking is solid. A team that reaches your target
   win rate (or score) is checked the same way, then the search stops. Then the top 3 play again with slightly
   changed builds on both sides (potentials, Limit Break, special level, cotton candy; level, LLB, sockets, Rumble keys and level-1 units stay as entered; with
   units from My box, your own builds can stay as they are too, under Advanced). The range of
   results shows next to each team's Use button, green when it hardly changes, yellow when it falls a bit, red when it
   falls a lot (the team depends on the builds being exactly as set).
6. **Bigger changes.** If it keeps going: rebuilds part of the best team, then improves again. The best team found
   stays on top.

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

When a run ends or is stopped, its top team goes to the **Generated** tab of your saved teams, with its result, mode
and whether it came from your box. Delete any you don't want, or turn this off in the site settings. Later searches
start from them.

## Pause and resume

Pause any time and resume later: the search is saved in this browser. Change the opponent, rules or units and
**Resume** reuses what still holds; **Restart** starts over. Results are simulated, not checked in the game.
