/**
 * The game's single-match opponents (Pirate Rumble → Single match, user 2026-12-12), read from a screen recording of
 * each team's Confirm Opponent screen and every unit's Character Details (Rumble status) page (scripts/single/).
 * Each unit is the version shown, at the level, special and ability levels shown; its build is worked out from its
 * Rumble stats where a build fits them, otherwise its stats are typed in as shown. Their own tab in the team library
 * (to load as an opponent or attacker); not used by the team generator (most are weak on purpose).
 */
import type { TeamConfig } from "./types";
import type { SavedTeam } from "./teamCode";
import data from "./singleMatches.json";

export interface SingleMatch { id: string; title: string; tab: "normal" | "event"; team: TeamConfig }
export const SINGLE_MATCHES = data as SingleMatch[];
/** When the teams were read (the recording's date). */
export const SINGLE_DATE = new Date(2026, 11, 12, 15).getTime();
export const SINGLE_SAVED: SavedTeam[] = SINGLE_MATCHES.map((t, i) => ({ id: t.id, title: t.title, authors: ["The game"], team: { ...t.team, game: true }, savedAt: SINGLE_DATE - i }));
/** Each of the game's tabs as its own list: Normal (28 teams), Event (numbers 1-58, a Master and a Challenge team each). */
export const singleSavedOf = (tab: SingleMatch["tab"]) => SINGLE_SAVED.filter((_, i) => SINGLE_MATCHES[i]!.tab === tab);
