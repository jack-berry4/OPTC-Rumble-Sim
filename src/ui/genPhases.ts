/**
 * The team generator's phases as users see them (user, 2026-11-30: name what the search really does, show it as
 * steps; the same names and text go in the site's wiki). Ids match src/engine/generator.ts `PhaseId`, plus "units"
 * (done here before the search starts).
 */
import type { PhaseId } from "../engine/generator";

export type StepId = "units" | Exclude<PhaseId, "done">;

export interface PhaseText {
  id: StepId;
  /** The step's name in the progress bar. */
  name: string;
  /** One line for "How does this work?". */
  how: string;
}

export const PHASES: PhaseText[] = [
  { id: "units", name: "Units", how: "Picks the units it may use and their builds (plus low-level death-special copies and support recruits, if ticked)." },
  { id: "starts", name: "Starting teams", how: "Tries the site's base teams (missing units replaced by subs), your teams, teams generated before (from your box for a box search, else from every unit), and a team around each group your units boost. The best 4 go on, other kinds of team first." },
  { id: "singles", name: "Single changes", how: "Swaps one unit in, or swaps two places (order, bench). A change that beats the team replaces it; repeat. With bench fillers on, rarely used bench places become fillers at the start of each round." },
  { id: "pairs", name: "Two-unit changes", how: "Only when no single change helps: two changes at once, for units that only work together." },
  { id: "final", name: "Final check", how: "The 3 best teams and the best team of each other kind (up to 6) play many more battles, so the ranking is solid. It runs after the first climb (a first result soon), then after the climbs from the other starting teams. A team that reaches your target is checked the same way. Then the top 3 play again with slightly changed builds on both sides (potentials, Limit Break, special level, cotton candy; level, LLB, sockets, Rumble keys and level-1 units stay as entered, and with My box your own builds can stay too): the range shows next to each team, red when it falls a lot." },
  { id: "kicks", name: "Bigger changes", how: "If it keeps going: rebuilds part of the best team (every third time the best team of another kind), then improves again, until the set number of these rounds in a row find nothing better. The best team found stays on top." },
];

export const phaseName = (id: StepId) => PHASES.find((p) => p.id === id)?.name ?? id;

/** The one-paragraph summary above the steps in "How does this work?". */
export const HOW_INTRO = "Each round, many teams play a few simulated battles against this opponent. After each step, teams whose whole 95% range is below the leader's drop out, and of the rest the best third (set under Search depth) play 3× as many battles, up to 500 each: a few battles say little, so a team still close to the leader keeps its chance, and a team at your target always stays. By default a third of the battles use the builds as entered and the rest builds a little off on both sides, so teams that only win with exact builds rank lower. Results are grouped by kind of team (teams sharing 6 of 8 units), each with a bar showing how sure it is. No team plays the same setup (units, builds, opponent, rules) more than the max runs per battle (5,000 by default), over every search: past that its result is reused.";

/**
 * "How does this work?" per game mode (user 2026-12-01: a separate section for Assault Rumble and Grand Party): what
 * the search does differently there, in a few points each.
 */
export const MODE_HOW: { mode: "assault" | "gp"; title: string; points: string[] }[] = [
  {
    mode: "assault",
    title: "Assault Rumble",
    points: [
      "Teams are ranked by score, not win rate: (damage dealt to the bosses + life score) × Assault Lv × defeat bonus × trusty multipliers × your OPTC level bonus, as set in the score settings.",
      "Life score: HP left on your units; a bench unit that never came in counts at full HP; a KO'd unit counts 0. So a high-HP bench unit adds score even if it never plays.",
      "Defeat bonus: only when every boss is at 0 HP at the end, higher the sooner the first boss broke (×2.00 within 10 s, 0.05 less per 5 s after).",
      "Bosses go into Break at 0 HP: they stay in, keep acting, and all damage keeps counting. Below Assault Lv 10 the game takes them out like any unit instead, but the generator still treats them as going into Break (a warning says so), so its scores there are for comparing teams.",
      "\"What to aim for\" ranks by the score you reach at least once in your number of matches with the chance you pick, not the average: a steady team or a high ceiling. Each result also shows its score at the other chances and its average.",
      "Bench fillers count how often a bench place came in only in the runs that count (at or above the aimed score): a place that only came in during bad runs can become a filler.",
      "The battle always runs its 100 s unless your team is wiped out; there's no win or loss, so \"Stop once a team reaches\" is a score.",
    ],
  },
  {
    mode: "gp",
    title: "Grand Party",
    points: [
      "Teams are ranked by win rate (ties: more of your units left standing). At the end of the 100 s, the team with more units standing wins; equal: the defenders.",
      "Both GP leaders stay as you set them: the generator changes your 8 units, not your leader. The leader's GP ability works for the whole team every battle, wherever the leader is.",
      "The season's rules apply to both teams, and a boosted leader (by the season, or \"Boost this leader\") gives its team the season's stat boosts, a lower GP special requirement and an extra use. Your own GP rules apply too.",
      "Launch pins aren't used here. The opponent's GP special goes off as soon as it's full with its auto special ticked, else never; each team starts with the charge before the battle you set.",
      "With \"Find the best time to launch your GP special\" on, when yours goes off is one more thing the search changes: as soon as it's full, never, or once full but not before each step (10 s by default). Each round the current team is played with every time on up to 9 steps' battles and takes a clearly better one; the final check does the same for each finalist on all its battles, so the top teams are ranked by their best time, shown under each result.",
      "Those battles are shared up to the moment the special goes off (a battle is the same as one with no launch until then), so trying every time costs about 5 battles per battle at 10 s steps, and the check about a few % of a round. Without it, your special goes off as soon as it's full with auto special, else never.",
      "Bench fillers count how often a bench place came in over all the battles.",
    ],
  },
];
