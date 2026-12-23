/**
 * The team generator's changed builds (user 2026-12-04, reworked 2026-12-21): a team's result shouldn't hang on the
 * exact builds being right. In the steady-teams battles and the top teams' stability check, the parts set to Vary
 * (the Builds grid, src/engine/buildChoice.ts) change, each side its own parts. Two kinds of change (user 2026-12-21:
 * "sometimes vary around the value ... other times a random equal distribution ... mix of both"):
 *   - near: each part k steps from what's entered, k = 0 a third of the time and each bigger k half as likely as the
 *     one before, random direction, within its range;
 *   - anywhere: each part a value drawn evenly from its whole range, whatever was entered.
 * Steps: Limit Break one of its three values (none, the usual max, the expanded max with its key: never a partial
 * count), level 10, LLB 1, sockets one socket, potentials 1 level, main special 1 level, cotton candy CC_STEP in each
 * stat (units with none stay at none), the Rumble key on / off. The Rumble special and ability levels never change.
 * Parts marked confirmed (`known`) stay as they are, and so do bosses, units whose stats were typed in and units at
 * level 1 (a low-level death-special copy, user 2026-12-05). Units with special customizations change like any unit,
 * never past their own values' limits (cotton candy 600 stays reachable).
 *
 * The changed setups (`variantTeams`): 0 your units a step lower and theirs a step higher (the opponent overestimated),
 * 1 the reverse, then seeded mixes (the same every time): 2, 3, 5, 6 near, 4 and 7 anywhere. The spread of the results
 * is in src/engine/generator.ts `stabilityOf`. The Battle tab's win rate uses the same setups with only the opponent's
 * builds changed (src/ui/winRun.ts).
 */
import type { UnitRecord } from "../data/schema";
import { isKnown } from "./buildGroups";
import { canLimitBreak, hasLbExpansion, keyAllowedAt, lbMaxNodes, maxLevelFor, MAX_CC, POTENTIAL_MAX_LEVEL, SOCKET_MAX_LEVEL, socketSlots, withDefaults } from "./stats";
import type { MemberConfig, TeamConfig } from "./types";

type Db = { byId: Map<number, UnitRecord> };

/** One step down, none, or one step up. */
export type Dir = -1 | 0 | 1;
/** Every part that can change, in the Builds grid's order (user 2026-12-21). */
export const ALL_PARTS = ["key", "llb", "level", "lb", "mainSpecial", "sockets", "potentials", "cc"] as const;
export type ShiftPart = (typeof ALL_PARTS)[number];
/** The parts that change when none are given (the Battle tab's changed enemy builds): the opponent's usual guesses. */
export const SHIFT_PARTS: readonly ShiftPart[] = ["lb", "potentials", "cc"];
/** Parts players usually enter: varying them tests builds the opponent likely doesn't have (a warning). */
export const EXTRA_PARTS = ["sockets", "level", "llb", "key"] as const;
/** A part's change: k steps (signed), or anywhere in its range (`any`: evenly drawn fractions 0-1, one per value). */
export type Move = number | { any: readonly number[] };
export type Shift = Partial<Record<ShiftPart, Move>>;
/** Cotton candy a step changes, in each stat. */
export const CC_STEP = 20;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** A value from `lo` to `hi` (whole numbers), evenly by the fraction `u`. */
const pickIn = (u: number, lo: number, hi: number) => lo + Math.min(hi - lo, Math.floor(u * (hi - lo + 1)));

/** A member with the parts in `shift` changed (see the module docs); as it is when nothing can change. */
export function shiftMember(rec: UnitRecord | undefined, m: MemberConfig, shift: Shift, maxCc?: TeamConfig["maxCc"]): MemberConfig {
  if (!rec || m.boss || m.exact || m.displayed || m.lbNodesAndSockets !== undefined) return m;
  const d = withDefaults(rec, m, maxCc);
  if (d.level <= 1) return m; // a level-1 death-special copy: kept as it is
  const out: MemberConfig = { ...m };
  const lbOk = canLimitBreak(rec);
  const u0 = (x: Move) => (typeof x === "number" ? 0 : x.any[0] ?? 0);
  // Limit Break: only none, the usual max and the expanded max with its key
  const lb = shift.lb;
  let lbNodes = d.lbNodes;
  if (lb !== undefined && lb !== 0 && lbOk && rec.lb && !isKnown(m, "lb")) {
    const usual = lbMaxNodes(rec, false), exp = hasLbExpansion(rec) && lbMaxNodes(rec, true) > usual;
    const spots = exp ? [0, usual, lbMaxNodes(rec, true)] : [0, usual];
    const at = exp && d.lbKey && d.lbNodes > usual ? 2 : d.lbNodes >= usual ? 1 : d.lbNodes <= 0 ? 0 : 0.5;
    const to = typeof lb === "number" ? (lb > 0 ? Math.min(spots.length - 1, Math.floor(at) + lb) : Math.max(0, Math.ceil(at) + lb)) : pickIn(u0(lb), 0, spots.length - 1);
    lbNodes = spots[to]!;
    out.lbNodes = lbNodes; out.lbKey = to === 2; delete out.limitBreak;
  }
  const pots = shift.potentials;
  if (pots !== undefined && pots !== 0 && d.potentialChosen.length && !isKnown(m, "potentials")) {
    out.potentialLevels = d.potentialChosen.map((v, i) => (typeof pots === "number" ? clamp(v + pots, 1, POTENTIAL_MAX_LEVEL) : pickIn(pots.any[i % pots.any.length] ?? 0, 1, POTENTIAL_MAX_LEVEL)));
    delete out.potentials;
  }
  const ms = shift.mainSpecial;
  const msMax = Math.max(1, rec.specialLevels ?? 1);
  if (ms !== undefined && ms !== 0 && msMax > 1 && !isKnown(m, "mainSpecial")) {
    const cur = clamp(m.mainSpecialLevel ?? msMax, 1, msMax);
    out.mainSpecialLevel = typeof ms === "number" ? clamp(cur + ms, 1, msMax) : pickIn(u0(ms), 1, msMax);
  }
  const so = shift.sockets;
  if (so !== undefined && so !== 0 && !isKnown(m, "sockets")) {
    const slots = Math.max(d.socketSlots, socketSlots(rec, lbNodes));
    const top = SOCKET_MAX_LEVEL * slots;
    out.sockets = typeof so === "number" ? clamp(d.sockets + so * SOCKET_MAX_LEVEL, 0, Math.max(top, d.sockets)) : pickIn(u0(so), 0, slots) * SOCKET_MAX_LEVEL;
  }
  const ll = shift.llb;
  let llb = d.llbLevel;
  if (ll !== undefined && ll !== 0 && lbOk && !isKnown(m, "llb")) { llb = typeof ll === "number" ? clamp(d.llbLevel + ll, 0, 5) : pickIn(u0(ll), 0, 5); out.llbLevel = llb; delete out.llb; }
  const lv = shift.level;
  const lvTop = Math.max(maxLevelFor(rec, llb), m.illegal ? d.level : 0);
  if (((lv !== undefined && lv !== 0) || llb !== d.llbLevel) && !isKnown(m, "level")) {
    out.level = lv !== undefined && typeof lv !== "number" ? pickIn(u0(lv), 2, lvTop) : clamp(d.level + (lv ?? 0) * 10, 2, lvTop);
  }
  const k = shift.key;
  if (k !== undefined && k !== 0 && !isKnown(m, "rumbleKey")) {
    const on = typeof k === "number" ? k > 0 : u0(k) < 0.5;
    out.rumbleKey = on ? keyAllowedAt(rec, out.level ?? d.level) : false;
  }
  const cc = shift.cc;
  if (cc !== undefined && cc !== 0 && d.ccMode !== "none" && !isKnown(m, "cc")) {
    // (special customizations may be past MAX_CC: their own value stays the top)
    const one = (v: number, i: number) => (typeof cc === "number" ? clamp(v + cc * CC_STEP, 0, Math.max(MAX_CC, v)) : pickIn(cc.any[i] ?? 0, 0, Math.max(MAX_CC, v)));
    const next = { hp: one(d.cc.hp, 0), atk: one(d.cc.atk, 1), rcv: one(d.cc.rcv, 2) };
    if (next.hp !== d.cc.hp || next.atk !== d.cc.atk || next.rcv !== d.cc.rcv) { out.ccMode = "custom"; out.cc = next; }
  }
  return out;
}

/** Every part the same way. */
const all = (dir: Dir): Shift => Object.fromEntries(ALL_PARTS.map((p) => [p, dir])) as Shift;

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

/** Steps away for a near change: 0 a third of the time, then 1, 2, 3... each half as likely as the one before. */
export function nearSteps(u: number): number {
  let acc = 1 / 3, p = 1 / 3, k = 0;
  while (u >= acc && k < 12) { k++; acc += p; p /= 2; }
  return k;
}
/** Whether changed setup `v` is an "anywhere" one (else near; 0 and 1 are the one-step setups). */
export const isAnywhere = (v: number) => v >= 2 && (v - 2) % 3 === 2;
/** Fractions drawn per part (cotton candy: one per stat; potentials: one per potential), always the same count. */
const DRAWS: Record<ShiftPart, number> = { key: 1, llb: 1, level: 1, lb: 1, mainSpecial: 1, sockets: 1, potentials: 4, cc: 3 };

const shiftTeam = (db: Db, t: TeamConfig, each: (i: number) => Shift, keep?: (m: MemberConfig) => boolean): TeamConfig => ({
  ...t, members: t.members.map((m, i) => (m && !keep?.(m) ? shiftMember(db.byId.get(m.unitId), m, each(i), t.maxCc) : m)),
});

/** What each changed setup is, for hover text. */
export const variantName = (v: number) => (v === 0 ? "your builds a step lower, theirs a step higher" : v === 1 ? "your builds a step higher, theirs a step lower" : isAnywhere(v) ? `mix ${v - 1}: each varied part anywhere in its range` : `mix ${v - 1}: each varied part near what's entered`);

/**
 * Each part's average effect on a win rate when only it is a step off (both sides, the random mixes, 1,000 battles
 * each on the close real matchups at MAX: rainbow, s25, gpA; .cache/exp/parts.ts, 2026-12-12), in points, shown on
 * hover. Limit Break's step and the main special level weren't measured this way (no number).
 */
export const PART_EFFECT: Partial<Record<ShiftPart, number>> = { potentials: 0.6, cc: 0.7, sockets: 1.9, level: 1.7, llb: 10.6, key: 20.8 };
export const PART_NAME: Record<ShiftPart, string> = {
  key: "Rumble key", llb: "LLB", level: "Level", lb: "Limit Break", mainSpecial: "Main special level", sockets: "Sockets", potentials: "Potentials", cc: "Cotton candy",
};

/** The parts that may change: one list for both sides, or each side its own (the generator's Builds grid). */
export type PartsArg = readonly ShiftPart[] | { atk: readonly ShiftPart[]; def: readonly ShiftPart[] };
const sideParts = (p: PartsArg | undefined, side: "atk" | "def"): readonly ShiftPart[] =>
  p === undefined ? SHIFT_PARTS : Array.isArray(p) ? (p as readonly ShiftPart[]) : (p as { atk: readonly ShiftPart[]; def: readonly ShiftPart[] })[side];
/** Only the parts in `parts`. */
const onlyParts = (s: Shift, parts: readonly ShiftPart[]): Shift => Object.fromEntries(parts.filter((p) => s[p] !== undefined).map((p) => [p, s[p]])) as Shift;

/**
 * Both teams in changed setup number `v` (see the module docs); `keepAtk`: your units that stay as they are; `parts`:
 * the parts that may change (SHIFT_PARTS when unset; every part is drawn either way, so the mixes of one part don't
 * depend on which others vary).
 */
export function variantTeams(db: Db, atk: TeamConfig, def: TeamConfig, v: number, keepAtk?: (m: MemberConfig) => boolean, parts?: PartsArg): { atk: TeamConfig; def: TeamConfig } {
  const pa = sideParts(parts, "atk"), pd = sideParts(parts, "def");
  if (v === 0) return { atk: shiftTeam(db, atk, () => onlyParts(all(-1), pa), keepAtk), def: shiftTeam(db, def, () => onlyParts(all(1), pd)) };
  if (v === 1) return { atk: shiftTeam(db, atk, () => onlyParts(all(1), pa), keepAtk), def: shiftTeam(db, def, () => onlyParts(all(-1), pd)) };
  const r = rng(7919 * v + 101);
  const anywhere = isAnywhere(v);
  const pick = (ps: readonly ShiftPart[]) => (): Shift => {
    const s: Shift = {};
    for (const p of ALL_PARTS) {
      const us = Array.from({ length: DRAWS[p] + 1 }, () => r());
      s[p] = anywhere ? { any: us.slice(0, DRAWS[p]) } : nearSteps(us[0]!) * (us[1]! < 0.5 ? -1 : 1);
    }
    return onlyParts(s, ps);
  };
  const a = atk.members.map(pick(pa)), d = def.members.map(pick(pd));
  return { atk: shiftTeam(db, atk, (i) => a[i]!, keepAtk), def: shiftTeam(db, def, (i) => d[i]!) };
}

/**
 * Builds a little off in every battle (user 2026-12-12: a team that holds up when the builds are a bit off is worth
 * more than one that only wins with them exact, already while the search compares teams, not only at the end). A
 * measurement's battle i plays setup ROBUST_SLOTS[i % length]: the builds as entered (-1, a third of the slots), or one
 * of the mixes above (2-7: four near, two anywhere, user 2026-12-21). Measured on 1,000 battles each (2026-12-12, real teams at MAX against real
 * opponents), such changes moved win rates by 5-20 points, more than the noise of a few hundred battles.
 */
export const ROBUST_SLOTS = [-1, 2, 3, -1, 4, 5, -1, 6, 7] as const;

/** Both teams for battle slot `slot` (see ROBUST_SLOTS); `keepAtk`: your units that stay as they are; `parts`: as above. */
export function robustTeams(db: Db, atk: TeamConfig, def: TeamConfig, slot: number, keepAtk?: (m: MemberConfig) => boolean, parts?: PartsArg): { atk: TeamConfig; def: TeamConfig } {
  const v = ROBUST_SLOTS[((slot % ROBUST_SLOTS.length) + ROBUST_SLOTS.length) % ROBUST_SLOTS.length]!;
  return v < 0 ? { atk, def } : variantTeams(db, atk, def, v, keepAtk, parts);
}
