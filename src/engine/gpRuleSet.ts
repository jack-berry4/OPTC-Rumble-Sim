/**
 * Grand Party rule sets (docs/GP_FULL_PLAN.md section 6, user 2026-12-01): the full GP rules as a set the user owns,
 * loaded from any season of the game's data and edited (who each boost is for, its requirement cut, extra uses and
 * stat boosts; the rules for both teams), so any earlier season can be played again or new rules tried. A set has the
 * same shape as a season's rules (GpSeasonRules), so battles, win rates, full GP runs and the generator take it as is.
 */
import type { UnitRecord } from "../data/schema";
import { leaderMatches, type GpBoostPart, type GpLeaderCond, type GpSeasonRules, type GpSeasonsFile } from "./gp";
import type { GlobalRule } from "./rules";

/** What the app keeps: which rules are used, and the user's set. */
export interface GpRuleSetState {
  /** "season": as the picked season says (default); "mine": the set below. */
  use: "season" | "mine";
  set?: GpSeasonRules;
}
export const GP_RULESET_DEFAULT: GpRuleSetState = { use: "season" };

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** A season's rules copied into a set of your own (editing it leaves the season's alone). */
export function copySeason(s: GpSeasonRules, name: string): GpSeasonRules {
  return { ...clone(s), name, from: s.from ?? s.id };
}

/** An empty set: no boosts, no rules. */
export const emptyRuleSet = (): GpSeasonRules => ({ id: 0, start: 0, end: 0, name: "My rule set", text: "", rules: [], parts: [], notes: [] });

/** A new boost: the game's usual -40% and +1 use, for Fighter leaders until changed. */
export const newPart = (): GpBoostPart => ({ when: { classes: ["Fighter"] }, reqCutPct: 40, extraUses: 1, rules: [] });

/** The units of the named character groups (the game's data). */
export function groupUnits(file: GpSeasonsFile | undefined, groups: string[]): number[] {
  const all = Object.values(file?.groups ?? {});
  return [...new Set(groups.flatMap((g) => all.find((x) => x.name === g)?.units ?? []))];
}

/** The units that match a boost (any unit; a leader needs a GP kit too), sorted: owned ones first, then newest. */
export function partMatches(all: UnitRecord[], c: GpLeaderCond, owned?: Set<number>): UnitRecord[] {
  return all.filter((u) => leaderMatches(u, c)).sort((a, b) => Number(!!owned?.has(b.id)) - Number(!!owned?.has(a.id)) || b.id - a.id);
}

// ---- checking a set read back (storage, a code) ------------------------------------------------------------------
const strs = (x: unknown): string[] | undefined => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : undefined);
const nums = (x: unknown): number[] | undefined => (Array.isArray(x) ? x.filter((n): n is number => typeof n === "number" && Number.isFinite(n)) : undefined);
const num = (x: unknown, lo: number, hi: number, d = 0) => (typeof x === "number" && Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d);
const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

function cleanRules(x: unknown): GlobalRule[] {
  if (!Array.isArray(x)) return [];
  return x.filter((r): r is GlobalRule => obj(r) && obj(r.target) && obj(r.effect) && typeof r.effect.kind === "string" && typeof r.target.by === "string")
    .map((r) => ({ ...r, enabled: r.enabled !== false, side: r.side === "atk" || r.side === "def" ? r.side : "both" }));
}

function cleanCond(x: unknown): GpLeaderCond {
  if (!obj(x)) return {};
  const c: GpLeaderCond = {};
  for (const k of ["colors", "classes", "tags", "groups"] as const) { const v = strs(x[k]); if (v?.length) c[k] = v; }
  for (const k of ["units", "ids"] as const) { const v = nums(x[k]); if (v?.length) c[k] = v; }
  if (x.any === true) c.any = true;
  return c;
}

/** A rule set as read back from storage or a code, checked and cleaned (undefined: not a rule set). */
export function cleanRuleSet(x: unknown): GpSeasonRules | undefined {
  if (!obj(x) || !Array.isArray(x.parts)) return undefined;
  const parts: GpBoostPart[] = x.parts.filter(obj).map((p) => ({
    when: cleanCond(p.when), reqCutPct: num(p.reqCutPct, 0, 100), extraUses: Math.round(num(p.extraUses, -9, 9)), rules: cleanRules(p.rules),
    ...(p.foe === true ? { foe: true } : {}),
  }));
  return {
    id: num(x.id, 0, 1e9), start: num(x.start, 0, 1e11), end: num(x.end, 0, 1e11),
    ...(typeof x.name === "string" ? { name: x.name.slice(0, 60) } : {}),
    ...(typeof x.from === "number" ? { from: x.from } : {}),
    text: typeof x.text === "string" ? x.text.slice(0, 2000) : "",
    rules: cleanRules(x.rules), parts, notes: strs(x.notes) ?? [],
  };
}

/** The saved state, checked (anything odd: as the season says). */
export function cleanRuleSetState(x: unknown): GpRuleSetState {
  if (!obj(x)) return GP_RULESET_DEFAULT;
  const set = cleanRuleSet(x.set);
  return { use: x.use === "mine" && set ? "mine" : "season", ...(set ? { set } : {}) };
}

// ---- share codes -------------------------------------------------------------------------------------------------
const PREFIX = "RSGR1.";

/** Rule set → shareable code ("RSGR1." + URL-safe base64 of the JSON, like team codes). */
export function encodeRuleSet(set: GpSeasonRules): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, s: set }));
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return PREFIX + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Code → rule set. Throws a readable error for bad codes. */
export function decodeRuleSet(code: string): GpSeasonRules {
  const c = code.trim();
  if (!c.startsWith(PREFIX)) throw new Error(`That isn't a Grand Party rule set code (it should start with ${PREFIX}).`);
  let payload: { v?: number; s?: unknown };
  try {
    const b64 = c.slice(PREFIX.length).replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
  } catch {
    throw new Error("The code is damaged or incomplete.");
  }
  const set = cleanRuleSet(payload?.s);
  if (!set) throw new Error("The code has no rule set.");
  return set;
}
