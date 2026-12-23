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

export interface SingleMatch { id: string; title: string; tab: "normal" | "event"; team: TeamConfig; /** When it was read, if not with the rest (SINGLE_DATE): "2026-12-19". */ read?: string }
export const SINGLE_MATCHES = data as SingleMatch[];
/** When the teams were read (the recordings' date). */
export const SINGLE_DATE = new Date(2026, 11, 12, 15).getTime();
export const SINGLE_SAVED: SavedTeam[] = SINGLE_MATCHES.map((t, i) => ({ id: t.id, title: t.title, authors: ["The game"], team: { ...t.team, game: true }, savedAt: t.read ? new Date(`${t.read}T15:00:00`).getTime() - i : SINGLE_DATE - i }));
/**
 * Each of the game's tabs as its own list: Normal (28 teams), Event (numbers 1-58, a Master and a Challenge team
 * each, then the limited-time boss fights).
 * Listed in reverse of the game's order (user 2026-12-12): the newest / last first.
 */
export const singleSavedOf = (tab: SingleMatch["tab"]) => SINGLE_SAVED.filter((_, i) => SINGLE_MATCHES[i]!.tab === tab).reverse();
/** The newest Challenge team of the event tab (the highest number): the opponent on a first visit (user 2026-12-13). */
export const latestChallenge = (): SavedTeam | undefined => singleSavedOf("event").find((t) => t.title.startsWith("[Challenge]"));
