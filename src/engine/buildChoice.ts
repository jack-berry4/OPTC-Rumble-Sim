/**
 * The team generator's Builds section (user 2026-12-21): for each build part, on your team and on the opponent's, one
 * of three choices: held at its maximum, held as entered, or varied in the steady-teams battles (src/engine/genStable.ts:
 * a third of the battles as entered, the rest near what's entered or anywhere in range, and the top teams' stability
 * range). The Rumble special and ability levels are never changed here: always as entered. Steady teams are on when
 * any part varies. Always as entered, whatever the choice (user 2026-12-21): units whose stats were typed in by hand
 * (`exact`, `displayed`, `lbNodesAndSockets`) and parts marked confirmed (`known`); also bosses, generator fillers and
 * level-1 units (the low-level death-special copies). Units with special customizations only (custom cost, charge
 * time, builds past the limits) follow the choices like any unit, and Max never lowers what they have.
 *
 * `maxParts` is also the Investment Test's "Opponent's unknown stats at maximum" (every part: src/engine/invest.ts).
 */
import type { UnitRecord } from "../data/schema";
import { applyBulk, isKnown, type BulkValue, type StatGroup } from "./buildGroups";
import { ALL_PARTS, CC_STEP, PART_NAME, type ShiftPart } from "./genStable";
import { withDefaults } from "./stats";
import type { MemberConfig, TeamConfig } from "./types";

type Db = { byId: Map<number, UnitRecord> };

export type BuildChoice = "max" | "entered" | "vary";
export type SideChoices = Partial<Record<ShiftPart, BuildChoice>>;
export interface BuildGrid { atk: SideChoices; def: SideChoices }

/** The grid's rows (user 2026-12-21: key, LLB, level, Limit Break, main special, sockets, potentials, cotton candy). */
export const GRID_PARTS: ShiftPart[] = [...ALL_PARTS];
export const GRID_NAMES: Record<ShiftPart, string> = PART_NAME;
/** What Vary and Max do to each part (row hover). */
export const GRID_HELP: Record<ShiftPart, { vary: string; max: string }> = {
  key: { vary: "on or off", max: "on where the level allows it" },
  llb: { vary: "LLB 0-5 (a step is one LLB level)", max: "LLB 5 (the level stays as chosen in its own row)" },
  level: { vary: "from 2 to the max for its LLB (a step is 10 levels)", max: "the max for its LLB" },
  lb: { vary: "only none, the usual max, or the expanded max with its key (a step is one of those)", max: "the expanded max with its key (the usual max without an expansion)" },
  mainSpecial: { vary: "the main-game special level (a step is one level)", max: "the main-game special level at max" },
  sockets: { vary: "0 to every socket slot filled (a step is one socket)", max: "every socket at 5" },
  potentials: { vary: "each potential 1-5 (a step is one level)", max: "every potential at 5" },
  cc: { vary: `each stat 0-200 (a step is ${CC_STEP}); none stays none`, max: "200 in each stat" },
};
/** The grid's version: grids saved before it reset to the defaults (2: the parts changed meaning, user 2026-12-21). */
export const GRID_VERSION = 2;
/** The defaults (user 2026-12-21), for My box and all units alike. */
export const defaultGrid = (): BuildGrid => ({
  atk: { key: "entered", llb: "entered", level: "entered", lb: "entered", mainSpecial: "vary", sockets: "entered", potentials: "vary", cc: "vary" },
  def: { key: "entered", llb: "entered", level: "entered", lb: "vary", mainSpecial: "max", sockets: "max", potentials: "vary", cc: "vary" },
});

/** The build-part changes "Max" makes for each grid part (in this order: LLB before level, level before the key). */
const MAX_OF: Record<ShiftPart, BulkValue[]> = {
  llb: [{ group: "llb", to: 5 }],
  level: [{ group: "level", to: "max" }],
  lb: [{ group: "lb", to: "all" }],
  key: [{ group: "rumbleKey", to: true }],
  cc: [{ group: "cc", to: "full" }],
  potentials: [{ group: "potentials", to: 5 }],
  sockets: [{ group: "sockets", to: 5 }],
  mainSpecial: [{ group: "mainSpecial", to: "max" }],
};
const MAX_ORDER: ShiftPart[] = ["llb", "level", "lb", "key", "cc", "potentials", "sockets", "mainSpecial"];

/** Whether a unit's build is held as entered whatever the choices (stats typed in by hand, bosses, fillers). */
const fixedUnit = (m: MemberConfig) => !!(m.exact || m.boss || m.displayed || m.filler || m.lbNodesAndSockets !== undefined);

/**
 * One unit with these parts at their maximum (confirmed parts, fixed units and level-1 units stay as they are; nothing
 * goes down: a unit with special customizations may be past the usual limits, e.g. cotton candy 600).
 */
export function maxMember(rec: UnitRecord | undefined, m: MemberConfig, parts: readonly ShiftPart[]): MemberConfig {
  if (!rec || !parts.length || fixedUnit(m)) return m;
  const w0 = withDefaults(rec, m);
  if (w0.level <= 1) return m;
  let out = m;
  for (const p of MAX_ORDER) if (parts.includes(p)) for (const v of MAX_OF[p]) if (!isKnown(m, v.group as StatGroup)) out = applyBulk(rec, out, v, "all");
  // never lower: the level and each cotton candy stat stay at least where they were
  const w = withDefaults(rec, out);
  if (w.level < w0.level) out = { ...out, level: w0.level };
  if (w.cc.hp < w0.cc.hp || w.cc.atk < w0.cc.atk || w.cc.rcv < w0.cc.rcv) out = { ...out, ccMode: "custom", cc: { hp: Math.max(w.cc.hp, w0.cc.hp), atk: Math.max(w.cc.atk, w0.cc.atk), rcv: Math.max(w.cc.rcv, w0.cc.rcv) } };
  return out;
}

/** A team with these parts of its units at their maximum (as maxMember); the same team when nothing changes. */
export function maxParts(db: Db, team: TeamConfig, parts: readonly ShiftPart[]): TeamConfig {
  if (!parts.length) return team;
  let changed = false;
  const members = team.members.map((m) => {
    if (!m) return m;
    const out = maxMember(db.byId.get(m.unitId), m, parts);
    if (JSON.stringify(out) !== JSON.stringify(m)) changed = true;
    return out;
  });
  return changed ? { ...team, members } : team;
}

/** The parts of one side with this choice, in grid order. */
export const partsWith = (side: SideChoices, c: BuildChoice): ShiftPart[] => ALL_PARTS.filter((p) => (side[p] ?? "entered") === c);

/** The grid in a few words: "your team: main special, potentials, CC vary · opponent: LB, potentials, CC vary; …". */
export function gridSummary(g: BuildGrid, assault = false): string {
  const short: Record<ShiftPart, string> = { key: "key", llb: "LLB", level: "level", lb: "LB", mainSpecial: "main special", sockets: "sockets", potentials: "potentials", cc: "CC" };
  const side = (s: SideChoices, who: string) => {
    const max = GRID_PARTS.filter((p) => s[p] === "max"), vary = GRID_PARTS.filter((p) => s[p] === "vary");
    if (!max.length && !vary.length) return `${who} as entered`;
    if (max.length === GRID_PARTS.length) return `${who} at max`;
    return `${who}: ${[vary.length ? `${vary.map((p) => short[p]).join(", ")} vary` : "", max.length ? `${max.map((p) => short[p]).join(", ")} max` : ""].filter(Boolean).join("; ")}`;
  };
  return `${side(g.atk, "your team")} · ${assault ? "bosses as the game sets them" : side(g.def, "opponent")}`;
}
