# Changelog
<!-- Newest first. Version 1.0.0 is the first public version (history before it was reset 2026-12-01). Player-facing
     changes go under an "## Unreleased" heading in plain words, briefly (main changes only, one line each) while they build up on the private version; code
     reaches the public site in larger releases: rename it to "Version X.Y.Z (YYYY-MM-DD)" and bump package.json.
     Data-only updates need no entry. -->

## Version 1.1.4 (2026-12-31)

- **Ranges, targets and positions work as in the game:** who a special or a boss's range attack hits, which enemy a unit
  goes for, where it stands, and how far knock-backs go.
- **Battle rules rechecked against the game's own battle code and recordings of real battles:** hit chances, timings,
  Paralysis, Confusion, Provoke, Shields, healing, KOs, bench HP and more. 14 recorded battles now play out hit for hit as
  they did in the game. Results change for most teams.
- **"When dealing damage" abilities also go off on special damage**, as in the game.
- **Assault Rumble scores:** switch the results between the full score and the damage alone.
- **Unit data checked against the game:** some abilities, resistances, tags, and the stats of Limit Break and Level
  Limit Break units.
- **Grand Party:** the opponent's GP special goes off the way the game's own opponent launches it, and "after N s of
  battle" specials work as in the game.
- **Special charge times** on units with a Rumble key now show the shorter time.

## Version 1.1.3 (2026-12-30)

- **Supporters** (Ronja, Biblo, the 12th Anniversary Dragon and Garling ...) can't be on Rumble teams, so they're gone
  from searches, boxes, teams, the generator and the Tier List. They still count as Assault trusty characters.

## Version 1.1.2 (2026-12-30)

- **Easier to start:** a "What do you want to do?" card with a short guide, and **?** marks that explain terms such as
  LLB or Rumble key. Hide it all in one tap; **Help** brings it back.
- **Team generator, which units:** switch whole batches of recent units in or out, then add or leave out single units
  yourself or keep them on every team. Tap a unit on a found team to search again without it.
- **Team generator, how they're built:** its own section: from your box, a default build, or set per unit.
- **Generator settings were reset once** to the new defaults (extras such as low-level death-special units start off).
  Your teams, boxes and picked units are unchanged.
- **Battle Simulator:** the win rate in plain words, and the seed and enemy build options under "More options".
- **Investment Test:** can first find the best order of your units (swaps only), then test investments in that order.
- **Assault Rumble:** every season rule now counts (crew tags such as [Royalty] or [Holy Knights], and team HP boosts),
  and the life score at the max Assault level is worth 2.9x the HP left, as in the game.
- **New units sooner:** units OPTC-DB lists before their full Rumble data is out are now added by themselves, marked
  PREVIEW.

## Version 1.1.1 (2026-12-25)

- **Tier List** updated from a longer meta run: more units measured, steadier tiers, and every build-part number from
  the current battle engine.
- **Tier List:** a unit's 5★ and 6★ forms are counted together, and "better with less invested" now covers Lv 1 too.
- **Preview units:** stats and kits now come from OPTC-DB's listing (lower stats, real attack patterns, resistances
  and Grand Party abilities).
- **New Unit Breakdown:** the example teams are the best fully built teams for each new unit.
- **Team generator:** an "Include preview units" checkbox.
- **Assault:** boss stats are fixed as the game sets them, and Fujitora's after-40-s damage cut works again.

## Version 1.1.0 (2026-12-23)

The biggest update so far: battles now follow the game's own battle code, and there are new tools for building teams
and deciding what to invest in.

### Battles

- **Built from the game's own battle code** and recordings of real battles: turn order, timing (40 ticks a second, a
  turn every 1.525 s), special charge and knock-backs work as in the game.
- **Specials** stop the battle clock from the moment they're picked; special bars fill on the game's own count, with
  charge boosts and delays in whole points.
- **Knock-back** always sends a unit one tile straight back, out of the fight for 40 ticks.
- **Unit effects checked against the game's data:** "50 s left" effects (Imu, Luffy & Bonney, Loki ...), "after
  receiving healing", Ace's fixed-damage resistance, Buggy's timings, "reduce" specials, and several range and status
  rules.
- **Empty places** fill up when a battle starts, as in the game.
- **Battle engine** setting (Global Site Settings): Current, or Classic (the engine of version 1.0) for comparison.
- **Replays:** a unit walks to its spot before its special goes off; the maps' vines, lava, torches and crowd sit and
  move as in the game.

### Team generator

- **Good teams sooner:** it starts from teams the site's own test runs found strong for each kind of opponent and box.
- **Kinds of team:** results are grouped by how alike they are (you pick), each kind shown as unit portraits with "?"
  where its teams differ, with a certainty bar.
- **Builds** section: hold each build part of your team or the opponent's at max, as entered, or varied, so a team that
  only wins with exact builds ranks lower.
- **Search depth** presets (Quick, Normal, Thorough); searches pause at once and can try several builds at once.
- **Units to search:** the most relevant ones, a wider pool for accounts without the newest, or every unit with a
  Rumble kit.
- **What to check first:** each team lists the build parts it depends on most (Rumble key, LLB, special level).

### New tools

- **Investment Test** tab: which of your units are worth building further against an opponent (CC, potentials &
  skills, gold key, Rumble key, each LLB tier, with the copies it takes), best steps first; open it from a win rate or a
  generated team.
- **"What if my box were fully built?"** in the generator: the team better builds would open up, and what it takes.
- **Tier List:** the relevant units in tiers by how much they add to an account, with who they work best with,
  low-level picks, how often a unit does better with less invested, and support recruits; filter by where units come from (Super Sugo, Anniversary, Rumble Legend ...) with what their Rumble key gives and costs, hide pre-evolutions, split by cost or style.

### Site

- **Preview units:** the four units announced for December (Super Sugo-Fest: Straw Hat Pirates, St. Shamrock & St.
  Gunko, Loki; end-of-month legend: St. Killingham & St. Sommers) can be used ahead of release, marked PREVIEW; their kits are read from
  the announcement and may change when they come out.
- **Single matches** list the newest first and include Event #001 (INT) and Vs. Skypiea.
- **Global rules** can be set to None, and the generator shows which rules it uses.
- **A tidier header:** the wiki, Tier List, New Unit Breakdown and Global Site Settings sit together at the top right,
  the game modes on their own row below.
- **How it works** is now the **Rumble Mechanic Wiki**, with battle timings in ticks (hover for seconds).
- **New Unit Breakdown:** a write-up on the announced units: their artwork, Rumble kits, and how they look in simulated
  battles, with partners and example teams.
- **Faster loading** (unit text and rarely used panels load when needed), a note when the site has been updated
  (with a Reload button), and a new first-visit matchup.
- **Smoother battles:** Run battle plays in the background, so the page no longer freezes while it runs, and long
  replays and win rates update with less lag.
- **Phones:** press and hold a button to see its help text; the Tier List's unit details, the replay's View menu and
  the unit search fit the screen; long settings fold away; the units panel says it's for putting units on teams.

## Version 1.0.3 (2026-12-12)

- **Single matches:** the game's single-match teams with their exact stats, in two new tabs of the team list: the 28
  normal teams and the 116 event teams.
- **Screenshot import** reads levels far more reliably and checks each unit with its main parts first.
- **Extra customizability:** a unit's own cost and special charge time; custom stats keep a unit legal.
- **Teams over the cost limit** or with special customizations can battle, with a warning by the run buttons.
- **Special charge times** come from the game's own data where 2Shankz's differ; generated teams keep the opponent
  they were tested against.

## Version 1.0.2 (2026-12-09)

- **Screenshot import** works with more phones, cropped and Japanese screenshots, says why one didn't read, and no
  longer hangs.
- **Team generator** warns when it uses illegal units, with an "Enforce cost limits?" box.
- **Rumble seasons** are numbered and named; **Reset website data** at the bottom of the site.

## Version 1.0.1 (2026-12-05)

- **Team generator:** reuses known results instead of replaying the same battles, shows how far top teams fall
  with slightly different builds (with My box, only the opponent's builds change), and keeps each run's best team
  in a new Generated tab.
- **Win rate:** "Vary enemy builds" plays a share of the battles against slightly changed enemy builds (potentials,
  Limit Break, special level, cotton candy) and shows the range next to the win rate.
- **Screenshot import:** "Assume max stats" and "Use My box's builds" options, and better Limit Break and LLB reading.
- **Settings** look the same in every mode: rules and boss teams come from the game (locked) or your own, and
  Assault Rumble starts with today's boss team.
- **Replay speeds** match the game's Normal, Fast and Faster, plus an Ultra fast.
- **More accurate battles:** triggered abilities (Damage Over Time, KOs, Ability Bind), Shields, SPD above 250, and
  Assault Rumble bosses' specials and abilities, now read in full.
- **Wiki:** clearer values, a step-by-step damage formula and new diagrams.

## Version 1.0.0 (2026-12-01): first release

- **Team builder** with every unit in the game and its real Rumble kit: level and Level Limit Break, Limit Break,
  cotton candy, potentials, sockets, Rumble keys and LLB upgrades, with Min and Max buttons. Cost and
  one-per-character checks.
- **Battle replay** on the game's own map and HUD: movement, attacks, specials and super specials, buffs and debuffs,
  statuses, the NEXT queue, damage numbers and a buff breakdown for every unit.
- **Win rates** over thousands of battles, with the margin of error, spread over your device's cores. A win rate keeps
  running when you switch tabs.
- **Rules editor** for the season's battle rules, including the game's last-30-seconds rule.
- **Assault Rumble:** the season's boss teams from the game's data, a boss editor, and the score as the game counts it,
  with an end screen that shows how it was worked out.
- **Grand Party:** one match or the full 3-match GP. Pick a GP leader for each side, set each team's GP special plan
  (as soon as it's full, from a time, or saved for the next match), and run the GP to see your chance to win it, each
  match's win rate and the charge carried over. Find the best time to launch your GP special. Season rules and boosted
  leaders come from the game; make your own rule sets, and save and share GP parties. A note at the top of the site
  reminds you to change your GP leader during a season.
- **Team generator:** the best team from your units against a chosen enemy team, ranked by win rate, Assault score or
  the chance to win the whole GP. It can generate all 3 Grand Party teams, try support recruits and bench fillers,
  stop at a target, and pause and resume later.
- **Import from the game:** Confirm Opponent, team and Grand Party screenshots, unit pages, and a screen recording of
  your box. Everything is read on your own device.
- **My Boxes:** keep your owned units and their builds; filter, sort and change many at once, with undo.
- **Saved teams** with titles, authors and share codes; the current meta teams and Nydato's sheet teams ready to load.
- **How it works:** an in-app wiki that explains every rule of Pirate Rumble the simulator follows, with the numbers
  that come straight from the game marked.
- **Phones and tablets:** tap to move units, the side panel as a drawer, a replay that fits the screen. The site can
  be added to the home screen.
- **Night mode.**
- **Mechanics measured from the game:** turn order and timing, damage and dice, knock-backs, death specials and
  more, checked against recorded battles.
