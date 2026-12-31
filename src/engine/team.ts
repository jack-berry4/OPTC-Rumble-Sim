/** Team building rules: cost, the duplicate / family rule, a team's problems. */
import type { UnitRecord } from "../data/schema";
import { isSupportOnly } from "../data/supportOnly";
import { memberCost } from "./stats";
import type { MemberConfig, TeamConfig } from "./types";

/** Team cost limit [C]. */
export const TEAM_COST_LIMIT = 300;

/** A unit's name without its title ("Monkey D. Luffy - ..." -> "Monkey D. Luffy"). */
export const shortName = (name: string) => (name.split(" - ")[0] ?? name).split(":")[0]!.trim();

type Db = { byId: Map<number, UnitRecord> };
const present = (team: TeamConfig) => team.members.filter((m): m is MemberConfig => !!m);

/**
 * A team's units as the game fields them: every empty place is filled by the units after it, in order (Jack
 * 2026-12-20: "(1: unit, 2: none, 3: unit, 4: none, 5: unit) becomes (1, 2, 3: units, 4, 5: none)" when the match
 * starts, bench units included). Teams with the same units in the same order are the same team.
 */
export function collapseMembers<M>(members: readonly (M | null | undefined)[]): (M | null)[] {
  const units = members.filter((m): m is M => !!m);
  return members.map((_, i) => units[i] ?? null);
}
/** The team with its empty places filled (see collapseMembers); the same object when it has none. */
export function collapseTeam<T extends TeamConfig>(team: T): T {
  const ms = collapseMembers(team.members);
  return ms.every((m, i) => m === (team.members[i] ?? null)) ? team : { ...team, members: ms };
}

/** Team cost: illegal (admin) units cost nothing. */
export function teamCost(db: Db, team: TeamConfig): number {
  return present(team).reduce((s, m) => s + memberCost(db.byId.get(m.unitId), m), 0);
}

/**
 * Why two legal units can't be on the same team: the same unit, or the same character family
 * (e.g. two Luffys) (CONFIRMED). Illegal units are exempt.
 */
export function clashReason(db: Db, a: MemberConfig, b: MemberConfig): string | undefined {
  if (a.illegal || b.illegal) return undefined;
  const ra = db.byId.get(a.unitId), rb = db.byId.get(b.unitId);
  if (!ra || !rb) return undefined;
  if (ra.id === rb.id) return `${shortName(ra.name)} is already on the team`;
  // Color variants of a low-rarity set (e.g. Pacifista PX-1 to PX-5) can share a team (CONFIRMED).
  if (ra.variantSet && ra.variantSet === rb.variantSet) return undefined;
  const fam = ra.families.find((f) => rb.families.includes(f));
  if (fam) return `same family as ${shortName(rb.name)} (${fam})`;
  return undefined;
}

/**
 * What's wrong with a team. `forBattle`: only what stops a battle; the cost limit and the family rule don't (user
 * 2026-12-12: any team may battle, with a warning by the run buttons, see `ruleBreaks`).
 */
export function validateTeam(db: Db, team: TeamConfig, opts: { forBattle?: boolean } = {}): string[] {
  const rules = !opts.forBattle;
  const problems: string[] = [];
  const members = present(team);
  // empty places are filled when the match starts (collapseMembers): only a team with no unit at all can't play
  if (!members.length) problems.push("Put at least one unit on the team.");
  if (team.members.length > 8) problems.push("Team can have at most 8 positions (5 + 3 bench).");
  const cost = teamCost(db, team);
  if (rules && cost > TEAM_COST_LIMIT) problems.push(`Team cost ${cost} is over the ${TEAM_COST_LIMIT} limit.`);
  if (rules) members.forEach((m, i) => {
    for (const o of members.slice(i + 1)) {
      const why = clashReason(db, o, m);
      if (why) problems.push(`${shortName(db.byId.get(o.unitId)!.name)}: ${why}.`);
    }
  });
  for (const m of members) if (!db.byId.has(m.unitId)) problems.push(`Unknown unit ${m.unitId}.`);
  // whatever way it got there (an old save, a link): the game doesn't let it on a Rumble team
  for (const m of members) if (isSupportOnly(db.byId.get(m.unitId))) problems.push(`${shortName(db.byId.get(m.unitId)!.name)} is a supporter: it can't be on a Rumble team.`);
  return problems;
}

/**
 * The game's team rules a team breaks, briefly, for the warning by the run buttons: over the cost limit, two of a
 * family, units with special customizations. None for the game's own teams (`team.game`: the game fields them so).
 */
export function ruleBreaks(db: Db, team: TeamConfig): string[] {
  if (team.game) return [];
  const out: string[] = [];
  const cost = teamCost(db, team);
  if (cost > TEAM_COST_LIMIT) out.push(`over cost (${cost} / ${TEAM_COST_LIMIT})`);
  const members = present(team);
  members.forEach((m, i) => {
    for (const o of members.slice(i + 1)) {
      const why = clashReason(db, o, m);
      if (why) out.push(`${shortName(db.byId.get(o.unitId)?.name ?? String(o.unitId))}: ${why}`);
    }
  });
  const custom = members.filter((m) => m.illegal).length;
  if (custom) out.push(`${custom} unit${custom === 1 ? "" : "s"} with special customizations`);
  return out;
}

/**
 * Whether `member` may go into position `index` (replacing whatever is there): checks the duplicate / family
 * rule against the rest of the team and the cost limit. Returns the reason it can't, or undefined.
 */
export function placementProblem(db: Db, team: TeamConfig, index: number, member: MemberConfig): string | undefined {
  const others = team.members.filter((m, i): m is MemberConfig => !!m && i !== index);
  for (const o of others) {
    const why = clashReason(db, member, o);
    if (why) return why;
  }
  const cost = others.reduce((s, m) => s + memberCost(db.byId.get(m.unitId), m), 0) + memberCost(db.byId.get(member.unitId), member);
  if (cost > TEAM_COST_LIMIT) return `team cost would be ${cost} (limit ${TEAM_COST_LIMIT})`;
  return undefined;
}
