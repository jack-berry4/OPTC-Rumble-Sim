# Grand Party
<!-- feature: grandParty -->

Grand Party uses the same battle as Pirate Rumble, plus a **GP leader** for each team. Everything in the other pages
still applies; this page lists what is different.

## The GP leader

- Each team picks a **GP leader**: a unit that may be on the team or not. **Only the leader's Grand Party kit is
  used**: its GP ability and its GP special (burst). The other units' GP kits do nothing.
- The leader's GP ability works for its whole team for the whole battle, like a battle rule.
- On a first visit each team's first unit is its leader.
- The game plays three teams per side with one leader for all three: see **Full GP** below. **One match** plays one
  of the three matches at a time.

## Season rules

The season's rules come from the game's data {{g:season rules}}: today's season by default (the latest one when none is
on), older ones in Grand Party settings. A leader that matches the season's boosted leaders (for example "Driven or
Slasher"):

- needs **40% less** to launch its GP special, rounded up {{g:-40%}} (6 crew members defeated becomes 4);
- gets **one more** use {{g:+1 use}};
- gives its team the season's stat boosts (for example HP, ATK, RCV, SPD, DEF and Special CT up).

**Boost this leader** (under the leader) gives a leader the season doesn't boost the same boosts anyway: the season's
first boost, or -40% and +1 use when the season has none. Unticking it for a leader the season boosts plays it without
the boost. Hovering a boosted leader's requirement shows it without the boost.

**Your own rules** (Grand Party settings) apply to both teams on top of the season's, like Pirate Rumble's global
rules.

**My rule set** (Grand Party settings, Rules): instead of "As the season says", use a set of your own. Load any season
into it (or start empty), then edit it:
- the rules for both teams (the last-30-s rule ...);
- each leader boost: who it's for (types, classes, tags, character groups, units picked one by one; all of them must
  match, or tick "any one"), the requirement cut %, extra uses (can be negative) and its stat boosts. A boost can also
  go to the team facing that leader ("if the enemy's leader is ...").
- Each boost shows how many units match (and how many are in your box), with their portraits.

Sets are shared as codes (RSGR1.). Hovering BOOSTED on a leader names the boost it matched.

At the end of the 100 s, the team with **more units standing** wins (equal: the defenders win).

## Launching the GP special

- The GP special has a launch requirement ("when 6 crew members are defeated", "after the crew uses specials 5
  times", "after the crew deals 200,000 damage" ...). The simulator counts it for the whole team as the battle goes.
- **"After N s of battle"** is different: it reads the battle's own clock. The season's -40% doesn't shorten it, every
  use left is ready from that second on, and nothing carries over to the next match.
- In the game you choose when to launch it. Run one battle: the chart under it shows each team's GP special charging,
  and it **keeps counting past 100%** until launched.
- **Click the chart** to place a launch pin, drag a pin to move it, click it to remove it, or press **Launch here** in
  the replay. The battle runs again with the special launched at the pin. A pin launches at its time even before 100%:
  the charge is shown for information. A launch empties the gauge (charge above 100% is lost).
- Dashed **ghost lines** show the charge past 100% and where it would be without the launches. A checkbox above the
  chart turns them off.
- **Charge before the battle:** 0 by default, at most 100%. Drag the start of a team's line up or down, or type it, to
  start the battle with some charge (in steps of the requirement when it's a count, e.g. 1 of 4 specials). It's the
  same setting in one battle, the win rate and the team generator.
- A launch never cuts into a special or a cut-in: the battle clock stands still during cut-ins, and a launch goes off
  after anything else happening at that moment. When both teams launch at the same moment (both full at the start, or
  both waiting for a special to end), the opponent's goes first.
- The special's effects are aimed like a special's, with no range. Damage parts marked for the leader use the leader's
  ATK.
- The win rate uses your pins (or auto special). **The team generator uses no pins**: a team's GP special goes off
  there only with auto special (or, for yours, at the best time found: below). It always counts both leaders'
  abilities and the season's boosts.

## Auto special

**Auto special** (one per team, under the Battle panel's buttons and in the team generator: the same setting) makes a
team launch its GP special by itself, in every battle. Placing a launch pin on that team's chart unticks it.

- **Yours** goes off the moment it's full, every use.
- **The opponent's** goes off the way the game's own opponent does it:
  - in **match 3**, or when they are **behind** in matches won: at once when it's full;
  - otherwise it waits, and each KO while it's full can set it off. With the matches level: {{g:20%}} when one of your
    units falls, {{g:30%}} when one of theirs does. When they are ahead: {{g:40%}} when one of theirs falls.

## Best time to launch your GP special

**Find the best time to launch your GP special** (on by default) makes the win rate and the team generator also play
each battle with your special launched:

- as soon as it's full;
- never;
- once it's full, but not before each step: every 10 s by default (10 s, 20 s, ... 90 s); 1, 2, 5, 15 or 20 s can be
  picked.

A launch only happens once the special is full. Up to the moment it goes off, a battle is the same as one where it's
never launched, so those battles are shared: each battle is played once with no launch, once as soon as it's full, and
then only for the times between when it was full and when that battle ended. That's about 5 battles per battle at
10 s steps (more with smaller steps), not one whole run per time.

- **Win rate:** your settings above still give the main win rate. Under it, **Best time for your GP special** shows the
  win rate for each time (a line with its 95% range), never launching (dashed), and when your special was full (bars),
  with the best time, the times about as good, and how often the launch time changed who won. The best of many times
  measured on the same battles reads a little high.
- **Team generator:** when your special goes off is one more thing it changes. Each round, the current team is played
  with every launch time on up to 9 steps' battles (a few % of the round) and takes the best one if it's clearly better;
  the round's changes keep it. The final check does the same for each finalist on all its battles, so the top teams are
  ranked by their best time, shown under each result.

## Full GP (3 matches)

**Full GP** at the top of the Grand Party panel shows all three matches: your team 1 plays their team 1, then 2 vs 2,
then 3 vs 3. Two wins of three win the GP. **One match** shows one of them: the battle, win rate and team generator
are for it.

- **Match 1 / 2 / 3:** the tabs pick the match whose teams are in the editors below (the editors' titles say which,
  "Match 2 of 3"). In Full GP each tab shows its win rate after a run.
- **Order, GP specials and hidden teams** (open it under the tabs): ↑ ↓ swap your teams' places (in the game you set
  your order, and after match 1 you may swap your last two teams). "Reorder their teams too" does the same for theirs.
- **The GP leader** is one of the side's 24 units, picked from the rows of portraits under the leader (it keeps that
  unit's build). **Leader isn't on the teams / has its own build** uses any unit with its own build. ♛ marks it.
- **Hidden teams:** tick "their team is hidden" for a team the game shows as ???. Only its leader (if it's on it) is known: put a
  guess in it to play it.
- **Your / their GP special** (Full GP only): when that team launches its GP special in its match when you Run the
  GP: as soon as it's full, once full and not before a time, or never (saved: the charge carries to the next match).
  Theirs is **like the game's opponent** (see Auto special) unless you pick something else.
  For one battle or one match's win rate, the GP specials box under Battle sets it instead. Theirs can also be **the
  time worst for you**: before each GP run, their special is tried at
  every time (10 s steps, never, as soon as full) in that match, from the charge each side had going in, and the time
  you win least against is used (shown in the list). It's judged on that match only.

**Run the GP** plays the three matches in a row, many times. The GP special's charge (at most 100%) and uses left
carry from one match to the next, for both teams. Match 3 isn't played in the game after a 2–0, but it's always
simulated (its numbers count where it matters). The results:

- your **GP win rate**, and how often it's 3–0, 2–1, 1–2 or 0–3;
- **per match:** its win rate, how often it's played, each special's charge going in and out, how often you launched
  yours, and the **win rate with no special** (if you restart the game mid-match you can't use it in that match; theirs
  still goes off);
- **+ swap after match 1:** the GP win rate when you swap your last two teams after match 1 whenever that's better for
  how match 1 went (won or lost, how full each special is). Picking from the same runs reads a little high;
- **every order:** each of the 6 orders of your teams, with "use this order".

In One match, "Use as the charge before the battle" takes the average charge going into that match from the last run.

**Saved GP parties** (under the matches): save your 3 teams or theirs with the leader and hidden teams, load one into
either side, or share it as a code (RSG1.).

## Team generator in the full GP

- **Units on your other GP teams** are left out of the search (its own list, apart from the units you marked “Don't have”): click a portrait
  to let the search use it.
- When your leader is on the team being made, every team tried keeps it.
- **Rank teams by the chance to win the whole GP:** first it plays your GP as it is, then the later matches starting
  with your special empty, half and full. Each battle of this match then counts as the chance of winning the GP it
  leaves you: its result, and how full your special is for the next match. So a team that wins less often here but
  fills the special for a key later match can come out on top, and the best time to launch includes "never" (saving
  it). The rate shown for a team is its chance to win the GP, with your other teams as they are.
- **Generate: Your team for match N / All 3 of your teams** at the top of the generator. All 3: lock teams with 🔒 to
  keep them, then **Generate all 3 teams**: one search per unlocked team (empty ones first, for their match alone, as
  there's no whole GP to score yet), each team used as it's found, then the GP is run. "Go over them" more than once
  lets each team adjust to the others' changes. Their 3 teams need to be filled in first.
- The generator's other settings (Grand Party options, Units, When to stop, Builds, Advanced) are folded: each line
  says what it's set to.

## Grand Party screenshots

**📷 Import from screenshots** reads your **GP Team** screen and an opponent's **Opponent Info** screen: all 3
teams, the leader (the marker over one unit) and hidden teams ("?").

- **Confirm the leader** before loading: the marker can be hard to read. Change its team and position if it's
  wrong. The leader is the unit whose art is at the top of the screen.
- **On a hidden team** the marker only shows where the leader is, not which unit: pick the unit (from the art at the
  top of their screen).
- **→ Your GP teams / → Their GP teams (all 3)** loads the 3 teams, the leader and the hidden teams into that side of
  the Full GP. A hidden team needs a guess before it can be played.
