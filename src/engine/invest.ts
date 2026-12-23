/**
 * Investment Test (user 2026-12-21): which unit to spend on, and how much it moves the win rate. Pure logic here (each
 * unit's investment path, what each step costs, a build's distance to fully built, the paired measurement's numbers,
 * and an opponent's unconfirmed parts at their maximum); the runs are in src/ui/InvestRun.ts, the tab in
 * src/ui/InvestPanel.tsx.
 *
 * One path per unit, cumulative and cheapest first (user: the steps overlap, e.g. fully built has the key and LLB 5
 * beats LLB 4, so each step is measured on top of the ones before it and they add up to the unit fully built):
 *   1. CC, potentials & skills maxed: level within its LLB tier, Rumble special and ability, main special, cotton candy, potentials,
 *      sockets.
 *   2. Limit Break expansion (the gold key) / finishing the Limit Break.
 *   3. Each further LLB tier (copies: 1 → Lv 99, 2 → 105, 3 → 110, 5 → 120, 7 → 130, 10 → 150; a wanted poster stands
 *      in for a copy), with the Rumble key as its own step as soon as the level allows it (Lv 120 for most units: user
 *      2026-12-23, "split up the LLB and rumble key comparison. rumble key should be seperate tho after llb/lvl 120";
 *      it was one "LLB a → n + Rumble key" step).
 * Steps the player switched off are skipped (later ones build on what's left), and LLB stops at the copies they can
 * spend. A prior table (lab run H4: typical points per unit and step) could later pick the kinds to try.
 */
import type { UnitRecord } from "../data/schema";
import type { SeedLists } from "../sim/simulate";
import { accountMaxCc, canLimitBreak, DEFAULT_PRESETS, hasLbExpansion, keyAllowedAt, keyTierOf, lbMaxNodes, maxLevelFor, POTENTIAL_MAX_LEVEL, SOCKET_MAX_LEVEL, socketSlots, withDefaults, atLeastPreset, type Cc } from "./stats";
import { maxParts } from "./buildChoice";
import { ALL_PARTS } from "./genStable";
import type { MemberConfig, TeamConfig } from "./types";

/** Copies of a unit needed in all for each LLB level 0-5 (the unit itself counts: 1 copy = Lv 99). */
export const LLB_COPIES = [1, 2, 3, 5, 7, 10] as const;
/** Extra copies to go from one LLB level to another. */
export const copiesBetween = (from: number, to: number) => Math.max(0, LLB_COPIES[clampLlb(to)]! - LLB_COPIES[clampLlb(from)]!);
const clampLlb = (n: number) => Math.min(5, Math.max(0, Math.round(n)));

/** The kinds of investment step, cheapest first. */
export type PathKind = "rest" | "lb" | "key" | "llb";
export const PATH_KINDS: PathKind[] = ["rest", "lb", "key", "llb"];
/** What the "CC, potentials & skills" step maxes (the hover on it). */
export const REST_HELP = "Maxes everything but the keys and LLB: level up to its LLB tier's max, Rumble special and ability levels, main special level, cotton candy (up to your account's max), potentials and sockets.";
/** The smallest change the Investment Test lists (points of win rate; Assault: % of the average score). */
export const MIN_POINTS = 1;
export const KIND_NAMES: Record<PathKind, string> = { rest: "CC, potentials & skills", lb: "Gold key", key: "Rumble key", llb: "LLB" };

export interface PathStep {
  kind: PathKind;
  /** "CC, potentials & skills", "Limit Break expansion", "LLB 2 → 3", "Rumble key", "LLB 3 → 4". */
  label: string;
  /** What it takes, in a few words: "+2 copies", "a Rumble key", "potentials, cotton candy". */
  cost: string;
  /** Extra copies it needs. */
  copies: number;
  /** The unit's build after this step and every one before it. */
  m: MemberConfig;
}

/** Which steps to take: the kinds switched on, and the most extra copies to spend on the unit (Infinity: any). */
export interface PathOptions { kinds?: readonly PathKind[]; copies?: number }

/** Whether the advisor can change this unit's build (typed-in stats, special customizations and bosses can't). */
export function canInvest(m: MemberConfig | null | undefined): m is MemberConfig {
  return !!m && !m.exact && !m.illegal && !m.boss && !m.displayed && !m.filler && m.lbNodesAndSockets === undefined;
}

const MAX_PRESET = DEFAULT_PRESETS.find((p) => p.label === "MAX")!;
/** The unit fully built (every part raised to MAX; nothing goes down). */
export const fullBuild = (rec: UnitRecord, m: MemberConfig, maxCc?: Cc): MemberConfig => atLeastPreset(rec, m, MAX_PRESET, maxCc);

/** The parts of a build the battle sees, for "did this step change anything". */
const sig = (rec: UnitRecord, m: MemberConfig, maxCc?: Cc) => {
  const w = withDefaults(rec, m, maxCc);
  return JSON.stringify([w.llbLevel, w.level, w.lbKey, w.lbNodes, w.rumbleKey, w.cc, w.potentialLevels, w.sockets, w.specialLevel, w.abilityLevel, m.mainSpecialLevel ?? rec.specialLevels ?? 1]);
};
/** Whether two builds of a unit play the same. */
export const sameBuild = (rec: UnitRecord, a: MemberConfig, b: MemberConfig, maxCc?: Cc) => sig(rec, a, maxCc) === sig(rec, b, maxCc);

const copiesText = (n: number) => `+${n} ${n === 1 ? "copy" : "copies"}`;

/** The parts the "CC, potentials & skills" step changes, in words ("Rumble special 10, cotton candy, potentials"). */
function restParts(rec: UnitRecord, m: MemberConfig, maxCc?: Cc): { m: MemberConfig; parts: string[] } {
  const w = withDefaults(rec, m, maxCc);
  const parts: string[] = [];
  const out: MemberConfig = { ...m };
  if (w.level < w.maxLevel) { out.level = w.maxLevel; parts.push(`level ${w.maxLevel}`); }
  // the unit's own levels (as the quick builds count them): a unit without a Rumble special or ability has nothing to raise
  const spMax = Math.max(1, rec.kit?.specials?.length ?? 0), abMax = Math.max(1, rec.kit?.abilities?.length ?? 0);
  if (w.specialLevel < spMax) { out.specialLevel = spMax; parts.push(`Rumble special ${spMax}`); }
  if (w.abilityLevel < abMax) { out.abilityLevel = abMax; parts.push(`Rumble ability ${abMax}`); }
  const msMax = Math.max(1, rec.specialLevels ?? 1);
  if ((m.mainSpecialLevel ?? msMax) < msMax) { out.mainSpecialLevel = msMax; parts.push("main special"); }
  const acct = accountMaxCc(maxCc);
  const cc = { hp: Math.max(w.cc.hp, acct.hp), atk: Math.max(w.cc.atk, acct.atk), rcv: Math.max(w.cc.rcv, acct.rcv) };
  if (cc.hp !== w.cc.hp || cc.atk !== w.cc.atk || cc.rcv !== w.cc.rcv) {
    Object.assign(out, cc.hp === acct.hp && cc.atk === acct.atk && cc.rcv === acct.rcv ? { ccMode: "max" as const, cc: undefined } : { ccMode: "custom" as const, cc });
    parts.push("cotton candy");
  }
  const pots = rec.lb?.potentials ?? [];
  if (w.potentialChosen.some((v) => v < POTENTIAL_MAX_LEVEL)) { out.potentialLevels = pots.map(() => POTENTIAL_MAX_LEVEL); out.potentials = undefined; parts.push("potentials"); }
  const sockets = SOCKET_MAX_LEVEL * socketSlots(rec, w.lbNodes);
  if (w.sockets < sockets) { out.sockets = sockets; parts.push("sockets"); }
  return { m: out, parts };
}

/**
 * The unit's investment path from its build `m`: cumulative steps, cheapest first (see the module notes); steps that
 * change nothing the battle sees are left out. Empty for units that can't be changed (canInvest).
 */
export function investPath(rec: UnitRecord, m: MemberConfig, maxCc?: Cc, o: PathOptions = {}): PathStep[] {
  if (!canInvest(m)) return [];
  const kinds = new Set(o.kinds ?? PATH_KINDS);
  const cap = o.copies ?? Infinity;
  const steps: PathStep[] = [];
  let cur = m, spent = 0;
  const push = (s: PathStep) => { if (!sameBuild(rec, s.m, cur, maxCc)) { steps.push(s); cur = s.m; spent += s.copies; } };
  const lbOk = canLimitBreak(rec);
  // 1. CC, potentials & skills (everything but the keys and LLB) maxed
  const restOn = kinds.has("rest");
  if (restOn) {
    const r = restParts(rec, cur, maxCc);
    if (r.parts.length) push({ kind: "rest", label: "CC, potentials & skills", cost: r.parts.join(", "), copies: 0, m: r.m });
  }
  // 2. the Limit Break (with CC, potentials & skills maxed, the socket slots it opens are filled too)
  if (kinds.has("lb") && lbOk && rec.lb) {
    const w = withDefaults(rec, cur, maxCc);
    const exp = hasLbExpansion(rec);
    const all = lbMaxNodes(rec, exp);
    if (w.lbNodes < all) {
      const gold = exp && !w.lbKey;
      push({
        kind: "lb", label: gold ? "Limit Break expansion" : "Finish the Limit Break", cost: gold ? "a Limit Break key (gold key)" : "Limit Break materials", copies: 0,
        m: { ...cur, limitBreak: undefined, lbKey: exp ? true : w.lbKey, lbNodes: all, ...(restOn ? { sockets: SOCKET_MAX_LEVEL * socketSlots(rec, all) } : {}) },
      });
    }
  }
  // 3. the Rumble key on its own, once its level is reached (here, or after the LLB step that reaches it)
  const tryKey = () => {
    if (!kinds.has("key") || !keyTierOf(rec)) return;
    const w = withDefaults(rec, cur, maxCc), top = maxLevelFor(rec, w.llbLevel);
    if (w.rumbleKey || !keyAllowedAt(rec, top)) return;
    push({ kind: "key", label: "Rumble key", cost: "a Rumble key", copies: 0, m: { ...cur, rumbleKey: true, ...(keyAllowedAt(rec, w.level) ? {} : { level: top }) } });
  };
  tryKey();
  // 4. each further LLB tier, while the copies last (the key right after the tier that allows it)
  if (kinds.has("llb") && lbOk) {
    for (let t = withDefaults(rec, cur, maxCc).llbLevel + 1; t <= 5; t++) {
      const c = copiesBetween(t - 1, t);
      if (spent + c > cap) break;
      push({ kind: "llb", label: `LLB ${t - 1} → ${t}`, cost: copiesText(c), copies: c, m: { ...cur, llbLevel: t, llb: undefined, level: maxLevelFor(rec, t) } });
      tryKey();
    }
  }
  return steps;
}

/** One part of the way from a build to another: "LLB 2 → 5 (+7 copies)", "Rumble key", ... */
export interface DiffPart { kind: PathKind; text: string; copies: number }

/** What it takes to go from build `from` to build `to` (only the parts `to` is higher in), most expensive first. */
export function buildDiff(rec: UnitRecord, from: MemberConfig, to: MemberConfig, maxCc?: Cc): DiffPart[] {
  const a = withDefaults(rec, from, maxCc), b = withDefaults(rec, to, maxCc);
  const out: DiffPart[] = [];
  if (b.llbLevel > a.llbLevel) { const c = copiesBetween(a.llbLevel, b.llbLevel); out.push({ kind: "llb", text: `LLB ${a.llbLevel} → ${b.llbLevel} (${copiesText(c)})`, copies: c }); }
  if (b.rumbleKey && !a.rumbleKey) out.push({ kind: "key", text: "Rumble key", copies: 0 });
  if (b.lbNodes > a.lbNodes) out.push({ kind: "lb", text: b.lbKey && !a.lbKey && hasLbExpansion(rec) ? "Limit Break expansion" : "finish the Limit Break", copies: 0 });
  const restOf = restParts(rec, { ...from, llbLevel: b.llbLevel, llb: undefined, level: Math.min(b.level, a.level), lbNodes: b.lbNodes, lbKey: b.lbKey, limitBreak: undefined }, maxCc);
  // only the rest parts `to` really has higher
  const higher = restOf.parts.filter((p) => {
    if (p.startsWith("level")) return b.level > a.level && b.llbLevel === a.llbLevel;
    if (p.startsWith("Rumble special")) return b.specialLevel > a.specialLevel;
    if (p.startsWith("Rumble ability")) return b.abilityLevel > a.abilityLevel;
    if (p === "cotton candy") return b.cc.hp > a.cc.hp || b.cc.atk > a.cc.atk || b.cc.rcv > a.cc.rcv;
    if (p === "potentials") return b.potentialChosen.some((v, i) => v > (a.potentialChosen[i] ?? 0));
    if (p === "sockets") return b.sockets > a.sockets;
    if (p === "main special") return (to.mainSpecialLevel ?? 99) > (from.mainSpecialLevel ?? 99);
    return true;
  });
  if (higher.length) out.push({ kind: "rest", text: higher.join(", "), copies: 0 });
  return out;
}

/** A measured difference: points of win rate (or % of the Assault score), and its 95% half-width. */
export interface Delta { d: number; margin: number; n: number }

/**
 * The change in win rate between a variant and the baseline, played on the same battles (seeds `seed` … `seed + n − 1`,
 * vary "all"): each battle's outcome is paired, so luck mostly cancels. Needs every battle's outcome in the seed lists
 * (n ≤ SEED_LIST_MAX). `flip`: the defenders' view (their win rate is 1 − the attackers').
 */
export function pairedDelta(base: SeedLists, variant: SeedLists, seed: number, n: number, flip = false): Delta {
  const w0 = new Set(base.win), w1 = new Set(variant.win);
  let sum = 0, sq = 0;
  for (let i = 0; i < n; i++) {
    const s = seed + i;
    const d = (w1.has(s) ? 1 : 0) - (w0.has(s) ? 1 : 0);
    sum += d; sq += d * d;
  }
  if (!n) return { d: 0, margin: 0, n: 0 };
  const mean = sum / n;
  const v = Math.max(0, sq / n - mean * mean);
  // at least the spread of one battle in n, so a few battles never show as certain
  const se = Math.sqrt(Math.max(v, 1 / n) / n);
  return { d: (flip ? -mean : mean) * 100, margin: 1.96 * se * 100, n };
}

/** Assault: the change in the average score in % of the baseline's (not paired: the scores aren't kept per battle). */
export function scoreDelta(base: { n: number; sum: number; sumSq: number }, variant: { n: number; sum: number; sumSq: number }): Delta {
  if (!base.n || !variant.n) return { d: 0, margin: 0, n: 0 };
  const m0 = base.sum / base.n, m1 = variant.sum / variant.n;
  if (m0 <= 0) return { d: 0, margin: 0, n: base.n };
  const v0 = Math.max(0, base.sumSq / base.n - m0 * m0), v1 = Math.max(0, variant.sumSq / variant.n - m1 * m1);
  const se = Math.sqrt(v0 / base.n + v1 / variant.n) / m0;
  return { d: (m1 / m0 - 1) * 100, margin: 1.96 * se * 100, n: Math.min(base.n, variant.n) };
}

/** Big enough to show: at least `min` points and clear of luck (the 95% range doesn't reach 0). */
export const matters = (x: Delta, min = 2) => Math.abs(x.d) >= min && Math.abs(x.d) > x.margin;
/** Worth more battles: at least half of `min` so far, and could still reach it (a first pass of 300 battles has a ±3-4
 *  point range: without the first part nearly everything would get the full count). */
export const worthMore = (x: Delta, min = 2) => Math.abs(x.d) >= min / 2 && Math.abs(x.d) + x.margin >= min;

/**
 * "Opponent's unknown stats at maximum" (user 2026-12-21): every build part of the team's units that isn't confirmed
 * (`known`; none listed = nothing confirmed) set to its maximum: LLB 5 and its level, the whole Limit Break, the Rumble
 * key where allowed, cotton candy 200, potentials and sockets 5, the main special maxed (the Rumble special and ability
 * stay as entered). Units whose
 * stats were typed in, bosses, generator fillers and level-1 units stay as they are (special customizations are raised,
 * never lowered). (The generator's Builds grid does this part by part: src/engine/buildChoice.ts.)
 */
export const maxUnknown = (db: { byId: Map<number, UnitRecord> }, team: TeamConfig): TeamConfig => maxParts(db, team, ALL_PARTS);
