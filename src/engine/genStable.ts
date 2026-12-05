/**
 * The team generator's stability check (user 2026-12-04): a team's result shouldn't hang on the exact builds being
 * right, e.g. on two of its units being the lowest-ATK ones by a hair. The top teams are played again with the builds
 * changed a little on both sides, in the parts that are usually guesses (user 2026-12-04): potentials, Limit Break (nodes,
 * the Limit Break expansion key), the Rumble special level and cotton candy (user 2026-12-05: a step is CC_STEP in each
 * stat; units with none stay at none). Level, LLB, sockets and the Rumble key are taken as entered. Parts
 * marked confirmed (`known`: read from the game or set by hand) stay
 * as they are, and so do bosses, exact stats, illegal units and units at level 1 (a low-level death-special copy is
 * kept at level 1 on purpose, with its build: user 2026-12-05). With "box builds as they are" (`keepAtk`), your own
 * units from My box stay too and only the opponent's builds change (user 2026-12-05).
 *
 * The changed setups (`variantTeams`): 0 your units a step lower and theirs a step higher (the opponent overestimated),
 * 1 the reverse, then mixes where every part of every unit goes a step up, down or stays, at random (seeded: the same
 * every time). The spread of the results is in src/engine/generator.ts `stabilityOf`. The Battle tab's win rate uses the
 * same setups with only the opponent's builds changed (src/ui/winRun.ts).
 */
import type { UnitRecord } from "../data/schema";
import { isKnown } from "./buildGroups";
import { canLimitBreak, hasLbExpansion, lbMaxNodes, MAX_CC, POTENTIAL_MAX_LEVEL, withDefaults } from "./stats";
import type { MemberConfig, TeamConfig } from "./types";

type Db = { byId: Map<number, UnitRecord> };

/** One step down, none, or one step up. */
export type Dir = -1 | 0 | 1;
/** The parts a stability check changes. */
export const SHIFT_PARTS = ["potentials", "lb", "special", "cc"] as const;
export type ShiftPart = (typeof SHIFT_PARTS)[number];
export type Shift = Partial<Record<ShiftPart, Dir>>;
/** Cotton candy a step changes, in each stat. */
export const CC_STEP = 20;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** A member with its guessed parts moved a step (see the module docs); as it is when nothing can move. */
export function shiftMember(rec: UnitRecord | undefined, m: MemberConfig, shift: Shift, maxCc?: TeamConfig["maxCc"]): MemberConfig {
  if (!rec || m.boss || m.exact || m.displayed || m.illegal) return m;
  const d = withDefaults(rec, m, maxCc);
  if (d.level <= 1) return m; // a level-1 death-special copy: kept as it is
  const out: MemberConfig = { ...m };
  const lbOk = canLimitBreak(rec);
  const lb = shift.lb ?? 0;
  if (lb && lbOk && rec.lb && !isKnown(m, "lb")) {
    const usual = lbMaxNodes(rec, false);
    if (hasLbExpansion(rec) && lb < 0 && d.lbKey && d.lbNodes > usual) { out.lbKey = false; out.lbNodes = usual; }
    else if (hasLbExpansion(rec) && lb > 0 && d.lbNodes >= usual && d.lbNodes < lbMaxNodes(rec, true)) { out.lbKey = true; out.lbNodes = lbMaxNodes(rec, true); }
    else out.lbNodes = clamp(d.lbNodes + lb, 0, lbMaxNodes(rec, d.lbKey));
    delete out.limitBreak;
  }
  const pots = shift.potentials ?? 0;
  if (pots && d.potentialChosen.length && !isKnown(m, "potentials")) {
    out.potentialLevels = d.potentialChosen.map((v) => clamp(v + pots, 1, POTENTIAL_MAX_LEVEL));
    delete out.potentials;
  }
  const sp = shift.special ?? 0;
  const spMax = rec.kit.specials.length;
  if (sp && spMax > 1 && !isKnown(m, "special")) out.specialLevel = clamp(d.specialLevel + sp, 1, spMax);
  const cc = shift.cc ?? 0;
  if (cc && d.ccMode !== "none" && !isKnown(m, "cc")) {
    const step = (v: number) => clamp(v + cc * CC_STEP, 0, MAX_CC);
    const next = { hp: step(d.cc.hp), atk: step(d.cc.atk), rcv: step(d.cc.rcv) };
    if (next.hp !== d.cc.hp || next.atk !== d.cc.atk || next.rcv !== d.cc.rcv) { out.ccMode = "custom"; out.cc = next; }
  }
  return out;
}

/** Every part the same way. */
const all = (dir: Dir): Shift => Object.fromEntries(SHIFT_PARTS.map((p) => [p, dir])) as Shift;

/** A small seeded random generator (the same mixes every time). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const shiftTeam = (db: Db, t: TeamConfig, each: (i: number) => Shift, keep?: (m: MemberConfig) => boolean): TeamConfig => ({
  ...t, members: t.members.map((m, i) => (m && !keep?.(m) ? shiftMember(db.byId.get(m.unitId), m, each(i), t.maxCc) : m)),
});

/** What each changed setup is, for hover text. */
export const variantName = (v: number) => (v === 0 ? "your builds a step lower, theirs a step higher" : v === 1 ? "your builds a step higher, theirs a step lower" : `mix ${v - 1}: each part of each unit a step up, down or as it is`);

/** Both teams in changed setup number `v` (see the module docs); `keepAtk`: your units that stay as they are. */
export function variantTeams(db: Db, atk: TeamConfig, def: TeamConfig, v: number, keepAtk?: (m: MemberConfig) => boolean): { atk: TeamConfig; def: TeamConfig } {
  if (v === 0) return { atk: shiftTeam(db, atk, () => all(-1), keepAtk), def: shiftTeam(db, def, () => all(1)) };
  if (v === 1) return { atk: shiftTeam(db, atk, () => all(1), keepAtk), def: shiftTeam(db, def, () => all(-1)) };
  const r = rng(7919 * v + 17);
  const pick = (): Shift => Object.fromEntries(SHIFT_PARTS.map((p) => [p, (Math.floor(r() * 3) - 1) as Dir])) as Shift;
  const a = atk.members.map(pick), d = def.members.map(pick);
  return { atk: shiftTeam(db, atk, (i) => a[i]!, keepAtk), def: shiftTeam(db, def, (i) => d[i]!) };
}
