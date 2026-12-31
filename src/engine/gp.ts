/**
 * Grand Party (docs/PLAN_MODES.md section 1). Each side has a leader: a 9th unit (it may also be on the team) whose GP
 * ability applies to its whole team for the whole battle, and whose GP special (the "burst") can be launched once its
 * condition has been met (the burst gauge). Only the leader's GP ability and burst are used; the other units' GP kits are
 * not (user, 2026-11-22). One battle is simulated at a time.
 *
 * The season's rules come from the game's data (public/game/gp-seasons.json, scripts/db/gp.py; MstPiratesArenaGp_):
 * rules for everyone (the last-30-s rule ...), and boosts for a team whose leader matches ("If leader is Free
 * Spirit/Striker, ... GP Burst Launch Requirement -40%, GP Burst Uses +1"): stat boosts, a cut in what the burst gauge
 * needs (rounded up: Whitebeard's "6 teammates defeated" becomes 4, user 2026-11-22) and extra burst uses.
 */
import type { Condition, Effect, UnitRecord } from "../data/schema";
import { stageRules } from "./gameRules";
import type { GlobalRule } from "./rules";
import { kitFor } from "./stats";
import type { GpAt, GpLeaderConfig, Side } from "./types";
import { fetchJson } from "../data/fetchData";

/** When a side launches its burst. */
export type GpLaunch =
  /** as soon as the gauge is full (each use) */
  | { mode: "ready" }
  /**
   * The user's launch pins (battle seconds), one launch each while uses last. A pin launches at its time whether the
   * gauge is full or not (user 2026-11-30: the charge is extra information for the user and doesn't limit a launch).
   */
  | { mode: "times"; times: number[] }
  /** once full and not before `at` seconds (each use; the special timing search, user 2026-12-01) */
  | { mode: "after"; at: number }
  /**
   * As the game's own opponent does it [C game code 2026-12-31]. Once full it launches at once in match 3 or when it is
   * behind in matches won; else it decides at each KO: level in matches, a KO of the other team's unit launches with
   * `rates[0]` %, one of its own with `rates[1]` %; ahead, a KO of its own with `rates[2]` %. `no`: the match (0-2);
   * `ahead`: its matches won less the other team's.
   */
  | { mode: "game"; no?: number; ahead?: number; rates?: [number, number, number] }
  | { mode: "never" };
/** The game's launch rates in every season so far (opponentBurstRates). */
export const GAME_LAUNCH_RATES: [number, number, number] = [20, 30, 40];

/** One side's Grand Party state at the start of the battle (what earlier battles left behind) and its launch plan. */
export interface GpSideOptions {
  /** Burst gauge progress carried over (in the condition's own units: KOs, specials, damage, seconds ...). */
  startCharge?: number;
  /** The same as a share of the requirement after the season's cut, in % (the app's "charge before the battle",
   *  user 2026-12-01; default 0). `startCharge` wins when both are set. */
  startPct?: number;
  /** Burst uses left (default: all of them). */
  usesLeft?: number;
  launch?: GpLaunch;
}

/**
 * Which leaders a boost is for: every listed kind must match (a type AND a class, as in the game's "DEX-Striker
 * characters"), any one value of a kind will do ("Free Spirit/Striker"). Tags: any of them [interpretation: the game
 * lists them like its targets, "[Blackbeard Pirates] [World Government] [Mythical Zoan-type]", which no unit has all of].
 */
export interface GpLeaderCond {
  colors?: string[]; classes?: string[]; tags?: string[];
  /** Any one of the listed kinds will do ("STR or Fighter"), not all of them (a rule set's own condition, user 2026-12-01). */
  any?: boolean;
  /** Character groups ("Zoro", "Ace": the game's names in `groups`) and their units (gp.py). */
  groups?: string[]; units?: number[];
  /** Characters picked one by one in a rule set (user 2026-12-01). A leader that is one of them, or of the groups'
   *  units, matches whatever the other kinds say. */
  ids?: number[];
}
/** One boost of a season: for a team whose leader matches `when`. */
export interface GpBoostPart {
  when: GpLeaderCond;
  /** Burst requirement cut in % (game: 40). */
  reqCutPct: number;
  /** Extra burst uses (game: 1; one old season -1). */
  extraUses: number;
  /** Stat boosts for that team (the battle sets their side to the leader's). */
  rules: GlobalRule[];
  /** The stat boosts go to the team facing that leader instead ("if the enemy's leader is ...": a rule set's own
   *  condition, user 2026-12-01). The cut and extra uses stay the leader's. */
  foe?: boolean;
}
/** A Grand Party season's rules, read from the game's data (or a rule set the user edits, src/engine/gpRuleSet.ts). */
export interface GpSeasonRules {
  id: number;
  start: number;
  end: number;
  /** A rule set's own name, and the season it was copied from (user 2026-12-01). */
  name?: string;
  from?: number;
  /** The game's text for the season's rules. */
  text: string;
  /** For both teams (the last-30-s rule, older seasons' plain stat rules). */
  rules: GlobalRule[];
  parts: GpBoostPart[];
  /** How often the game's opponent launches at a KO, in % (GpLaunch "game"). */
  launchRates?: [number, number, number];
  /** Parts of the game data this can't use. */
  notes: string[];
}

export interface GpOptions {
  atk?: GpSideOptions;
  def?: GpSideOptions;
  /** The season's rules and boosted leaders (gpSeasonRules); none: no boosts. */
  season?: GpSeasonRules;
}

// ---- the game's season data -------------------------------------------------------------------------------------
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;
export interface GpSeason { id: number; start: number; end: number; text: string; rules: Raw[]; burstLimit: Raw[]; win?: Raw; opponentBurstRates?: unknown }
export interface GpSeasonsFile {
  tags: Record<string, string | null>;
  /** Character groups the rules name: the game's name and the units that count (scripts/db/gp.py). */
  groups?: Record<string, { name: string | null; units: number[] }>;
  seasons: GpSeason[];
}

let cache: Promise<GpSeasonsFile> | undefined;
export const loadGpSeasons = (): Promise<GpSeasonsFile> =>
  (cache ??= fetchJson<GpSeasonsFile>("game/gp-seasons.json"));

/** The season in effect at a time (seconds), else the latest that started before it. */
export function seasonAt(file: GpSeasonsFile, t = Date.now() / 1000): GpSeason | undefined {
  const started = file.seasons.filter((s) => s.start <= t).sort((a, b) => b.start - a.start || b.id - a.id);
  return started.find((s) => t <= s.end) ?? started[0];
}

export const seasonLabel = (s: { start: number; end: number }) => {
  const d = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  return `${d(s.start)} – ${d(s.end)}`;
};

const COLOR_IDS: Record<number, string> = { 1: "STR", 2: "DEX", 3: "QCK", 4: "PSY", 5: "INT" };
const CLASS_IDS: Record<number, string> = { 1: "Fighter", 2: "Slasher", 3: "Striker", 4: "Shooter", 5: "Free Spirit", 6: "Driven", 7: "Cerebral", 8: "Powerhouse" };

function leaderCond(file: GpSeasonsFile, x: Raw): GpLeaderCond {
  const c: GpLeaderCond = {};
  if (x.trademarks?.length) c.colors = (x.trademarks as number[]).map((n) => COLOR_IDS[n] ?? String(n));
  if (x.character_types?.length) c.classes = (x.character_types as number[]).map((n) => CLASS_IDS[n] ?? String(n));
  if (x.character_tags?.length) c.tags = (x.character_tags as number[]).map((n) => file.tags[String(n)] ?? String(n));
  if (x.group_ids?.length) {
    const gs = (x.group_ids as number[]).map((n) => file.groups?.[String(n)]);
    c.groups = gs.map((g, i) => g?.name ?? `group ${x.group_ids[i]}`);
    c.units = [...new Set(gs.flatMap((g) => g?.units ?? []))];
  }
  return c;
}

/**
 * A season's rules in the app's terms. Triggers: 0 (always) and 2 (the last N seconds) are rules for both teams;
 * 35 ("if your leader is ...") are a matching leader's team's boosts; 36 ("if the enemy's leader is ...") are the same
 * boosts seen from the other side, so they are skipped (each side checks its own leader); 30 / 31 ("when Leader is
 * present", the first season only) hold for every team, which always has a leader [interpretation].
 */
export function gpSeasonRules(file: GpSeasonsFile, s: GpSeason): GpSeasonRules {
  const notes: string[] = [];
  const fix = (d: Raw): Raw => ({ ...d, effect: { ...d.effect, name: String(d.effect?.name ?? "").replace("Defence", "Defense") } });
  const conv = (list: Raw[]) => stageRules({ tags: file.tags, stages: [] }, { id: s.id, arena: 0, title: "", kind: "", num: 0, start: s.start, end: s.end, text: "", rules: list.map(fix) });
  const always: Raw[] = [];
  const parts = new Map<string, { when: GpLeaderCond; reqCutPct: number; extraUses: number; raw: Raw[] }>();
  const part = (when: GpLeaderCond) => {
    const k = JSON.stringify(when);
    let p = parts.get(k);
    if (!p) parts.set(k, (p = { when, reqCutPct: 0, extraUses: 0, raw: [] }));
    return p;
  };
  for (const d of s.rules) {
    const tr = d.trigger ?? {};
    const type = Number(tr.type);
    if (type === 0 || type === 2) always.push(d);
    else if (type === 30) always.push({ ...d, trigger: { type: 0 } });
    else if (type === 31 || type === 36) continue;
    else if (type === 35) {
      const p = part(leaderCond(file, tr));
      if (String(d.effect?.name).endsWith("GPBurstGauge")) p.reqCutPct += Math.round(-Number(d.effect.coefficient ?? 0) * 100);
      else p.raw.push({ ...d, trigger: { type: 0 } });
    } else notes.push(`a rule with trigger ${JSON.stringify(tr)}`);
  }
  for (const b of s.burstLimit) part(leaderCond(file, b.condition ?? {})).extraUses += Number(b.value) || 0;
  const a = conv(always);
  notes.push(...a.notes);
  const out: GpBoostPart[] = [];
  for (const p of parts.values()) {
    const r = conv(p.raw);
    notes.push(...r.notes);
    out.push({ when: p.when, reqCutPct: p.reqCutPct, extraUses: p.extraUses, rules: r.rules.map((x) => ({ ...x, source: `gp:${s.id}` })) });
  }
  const rates = s.opponentBurstRates as { A?: number; B?: number; C?: number } | null | undefined;
  const launchRates = GAME_LAUNCH_RATES.map((d, i) => [rates?.A, rates?.B, rates?.C][i] ?? d) as [number, number, number];
  return { id: s.id, start: s.start, end: s.end, text: s.text, rules: a.rules.map((x) => ({ ...x, source: `gp:${s.id}` })), parts: out, launchRates, notes };
}

const lc = (s: string | undefined) => (s ?? "").toLowerCase();
const bare = (s: string) => lc(s).replace(/^\[|\]$/g, "");

/**
 * Whether a unit matches a leader condition. Characters (a group's units, or picked ones) match on their own; else
 * each listed kind must match (any one kind with `any`).
 */
export function leaderMatches(rec: UnitRecord, c: GpLeaderCond): boolean {
  if ((c.groups?.length && c.units?.includes(rec.id)) || c.ids?.includes(rec.id)) return true;
  if (c.groups?.length && !c.colors?.length && !c.classes?.length && !c.tags?.length) return false;
  const kinds: boolean[] = [];
  if (c.colors?.length) kinds.push(c.colors.some((v) => bare(rec.color ?? "") === bare(v)));
  if (c.classes?.length) kinds.push(c.classes.some((v) => rec.classes.some((x) => lc(x) === lc(v))));
  if (c.tags?.length) kinds.push(c.tags.some((v) => rec.tags.some((t) => bare(t) === bare(v))));
  if (!kinds.length) return false;
  return c.any ? kinds.some(Boolean) : kinds.every(Boolean);
}

/** What a leader gets from the season (leaderBoost). */
export interface LeaderBoost {
  boosted: boolean; reqCutPct: number; extraUses: number;
  /** Stat boosts for the leader's team, and for the team facing it (parts with `foe`). */
  rules: GlobalRule[]; foeRules: GlobalRule[];
  /** The season's parts that matched (their places in `parts`): the leader slot's BOOSTED hover names them. */
  parts: number[];
  forced?: boolean; bySeason?: boolean;
}

/** A part is a boost (in the leader's favor): old seasons also had penalties ("INT-type GP Burst Uses -1"). */
const isBoost = (p: GpBoostPart) => p.reqCutPct > 0 || p.extraUses > 0 || (!p.foe && p.rules.length > 0);

/**
 * What a leader gets from the season: whether it's boosted, the burst requirement cut, extra uses, its team's boosts.
 * `boost` (the leader's "Boost this leader" box, user 2026-12-01): true boosts a leader the season doesn't; false takes
 * the season's boost away; unset: as the season says.
 */
export function leaderBoost(rec: UnitRecord | undefined, season: GpSeasonRules | undefined, boost?: boolean): LeaderBoost {
  const out: LeaderBoost = { boosted: false, reqCutPct: 0, extraUses: 0, rules: [], foeRules: [], parts: [] };
  if (!rec) return out;
  (season?.parts ?? []).forEach((p, i) => {
    if (!leaderMatches(rec, p.when)) return;
    if (isBoost(p)) out.boosted = true;
    out.reqCutPct += p.reqCutPct;
    out.extraUses += p.extraUses;
    (p.foe ? out.foeRules : out.rules).push(...p.rules);
    out.parts.push(i);
  });
  out.reqCutPct = Math.max(0, Math.min(100, out.reqCutPct));
  // unticked: none of the season's parts for this leader
  if (boost === false) return { boosted: false, reqCutPct: 0, extraUses: 0, rules: [], foeRules: [], parts: [], ...(out.boosted ? { bySeason: true } : {}) };
  if (out.boosted) return { ...out, bySeason: true };
  // ticked for a leader the season doesn't boost: what a boosted one gets: the season's first boost (its cut, extra
  // uses and stat boosts), or the usual -40% and +1 use when the season has none
  if (boost) {
    const i = season?.parts.findIndex(isBoost) ?? -1;
    const p = i >= 0 ? season!.parts[i] : undefined;
    return {
      boosted: true, forced: true, reqCutPct: p?.reqCutPct ?? FORCED_BOOST.reqCutPct, extraUses: p?.extraUses ?? FORCED_BOOST.extraUses,
      rules: p && !p.foe ? [...p.rules] : [], foeRules: p?.foe ? [...p.rules] : [], parts: p ? [i] : [],
    };
  }
  return out;
}

/** A forced boost when the season has no boosts to copy: the game's usual cut and extra use. */
export const FORCED_BOOST = { reqCutPct: 40, extraUses: 1 };

/** Who a boost is for, in words ("Driven / Slasher", "STR Fighter", "[Straw Hat Pirates]", "\"Ace\""). */
export function leaderCondText(c: GpLeaderCond): string {
  const kinds = [c.colors?.join(" / "), c.classes?.join(" / "), c.tags?.map((t) => `[${t}]`).join(" ")].filter(Boolean);
  const chars = [...(c.groups?.map((g) => `"${g}"`) ?? []), ...(c.ids?.length ? [`${c.ids.length} picked character${c.ids.length === 1 ? "" : "s"}`] : [])];
  return [kinds.join(c.any ? " or " : " "), chars.join(" / ")].filter(Boolean).join(" or ") || "?";
}

/** The season's boosted leaders in words ("Free Spirit / Striker"). */
export function boostedLeadersText(season: GpSeasonRules | undefined): string {
  if (!season?.parts.length) return "none";
  return season.parts.map((p) => leaderCondText(p.when) + (p.foe ? " (boosts the team facing it)" : "")).join("; ");
}

/** The leader's GP ability effects at its level (default 5). */
export function gpAbility(rec: UnitRecord, leader: GpLeaderConfig): Effect[] {
  const list = kitFor(rec, leader.member).gpAbilities ?? [];
  return list[Math.min(list.length, Math.max(1, leader.abilityLevel ?? 5)) - 1] ?? [];
}
/** The leader's GP burst at its level (default 5). */
export function gpBurst(rec: UnitRecord, leader: GpLeaderConfig): { uses: number; effects: Effect[] } | undefined {
  const list = kitFor(rec, leader.member).gpSpecials ?? [];
  return list[Math.min(list.length, Math.max(1, leader.burstLevel ?? 5)) - 1];
}
export function gpCondition(rec: UnitRecord, leader?: GpLeaderConfig): Condition | undefined {
  return (leader ? kitFor(rec, leader.member) : rec.kit).gpConditions?.[0];
}

/**
 * "After N s of battle": the game reads the battle clock itself, so the season's cut doesn't shorten it, a launch
 * doesn't empty it (from N s on, every use left is ready) and nothing carries over [C game code 2026-12-31].
 */
export const byClock = (c: Condition | undefined) => lc(c?.type) === "time";

/** What the burst gauge needs: the condition's count, less the season's cut (in %, rounded up; not for a time). */
export function burstNeed(c: Condition | undefined, reqCutPct = 0): number {
  const n = c?.count ?? 0;
  if (!reqCutPct || byClock(c)) return n;
  return Math.max(1, Math.ceil(n * (1 - reqCutPct / 100) - 1e-9));
}
export function burstUses(rec: UnitRecord, leader: GpLeaderConfig, extraUses = 0): number {
  return Math.max(0, (gpBurst(rec, leader)?.uses ?? 0) + extraUses);
}

/**
 * Whether the gauge fills in whole steps (a count of KOs, specials, hits ...: the start charge can only be one of
 * those) or continuously (damage amounts, seconds). Returns the step, or 0 for continuous.
 */
export function burstStep(c: Condition | undefined): number {
  const t = lc(c?.type);
  return t === "dmgdealt" || t === "dmgreceived" || t === "time" ? 0 : 1;
}

/** The burst condition in words ("When 6 crew members are defeated"). */
export function burstConditionText(c: Condition | undefined, need?: number): string {
  if (!c) return "No burst condition";
  const x = c as Condition & Record<string, unknown>;
  const n = (need ?? c.count ?? 0).toLocaleString("en-US");
  switch (lc(c.type)) {
    case "defeat": return lc(c.team).startsWith("enem") ? `When ${n} enemies are defeated` : `When ${n} crew members are defeated`;
    case "special": return lc(c.team).startsWith("enem") ? `When the enemies use specials ${n} times` : `When the crew uses specials ${n} times`;
    case "dmgreceived": return `After the crew receives ${n} damage`;
    case "dmgdealt": return `After the crew deals ${n} damage`;
    case "damage": return `After the crew deals damage ${n} times`;
    case "hitreceived": return `After the crew receives damage ${n} times`;
    case "attack": return `After ${n} ${String(x.attack ?? "")} attacks`.replace("non-Special", "non-special").replace(/\s+/g, " ");
    case "action": return lc(String(x.action)) === "guard" ? `After guarding ${n} times` : lc(String(x.action)) === "heal" ? `After healing ${n} times` : `After ${String(x.action)} ${n} times`;
    case "debuff": {
      const a = String(x.attribute ?? "");
      return a === "Critical Hit" ? `After ${n} Critical Hits` : a === "Blow Away" ? `After ${n} Blow Aways` : `After applying status effects ${n} times`;
    }
    case "dbfreceived": return `After receiving status effects ${n} times`;
    case "time": return `After ${n} s of battle`;
    default: return `${c.type} ${n}`;
  }
}

/** What a burst condition counts, as a short noun ("crew members defeated", "specials", "damage dealt", "s"). */
export function burstUnit(c: Condition | undefined): string {
  if (!c) return "";
  const x = c as Condition & Record<string, unknown>;
  switch (lc(c.type)) {
    case "defeat": return lc(c.team).startsWith("enem") ? "enemies defeated" : "crew members defeated";
    case "special": return lc(c.team).startsWith("enem") ? "enemy specials" : "specials";
    case "dmgreceived": return "damage received";
    case "dmgdealt": return "damage dealt";
    case "damage": return "hits dealt";
    case "hitreceived": return "hits received";
    case "attack": return `${String(x.attack ?? "")} attacks`.replace("non-Special", "non-special").replace(/\s+/g, " ").trim();
    case "action": return lc(String(x.action)) === "guard" ? "guards" : lc(String(x.action)) === "heal" ? "heals" : `${String(x.action)}s`;
    case "debuff": { const a = String(x.attribute ?? ""); return a === "Critical Hit" ? "Critical Hits" : a === "Blow Away" ? "Blow Aways" : "status effects applied"; }
    case "dbfreceived": return "status effects received";
    case "time": return "s of battle";
    default: return String(c.type);
  }
}

/** Requirements counted in whole steps up to this many are picked step by step (2 of 6 specials); larger ones and
 *  amounts (damage, seconds) in % (user 2026-12-01). */
export const DISCRETE_MAX = 30;
/** The whole-step count of a requirement when it's picked step by step, else 0. */
export const discreteNeed = (c: Condition | undefined, need: number) => (burstStep(c) === 1 && need > 0 && need <= DISCRETE_MAX && Number.isInteger(need) ? need : 0);

/** A charge in the requirement's own terms: "2 of 6 specials (33%)" or "40% (80,000 of 200,000 damage dealt)". */
export function chargeText(c: Condition | undefined, need: number, frac: number): string {
  const u = burstUnit(c);
  const pct = `${Math.round(frac * 100)}%`;
  if (!need) return pct;
  const k = discreteNeed(c, need);
  if (k) return `${Math.round(frac * k)} of ${k} ${u} (${pct})`;
  return `${pct} (${Math.round(frac * need).toLocaleString("en-US")} of ${need.toLocaleString("en-US")} ${u})`;
}

/**
 * The counter a burst condition reads, from a side's tallies (Battle keeps them). For "time" the battle clock.
 */
export function burstProgressKey(c: Condition | undefined, side: Side): { key: GpTally; side: Side } | "time" | undefined {
  if (!c) return undefined;
  const x = c as Condition & Record<string, unknown>;
  const foe: Side = side === "atk" ? "def" : "atk";
  switch (lc(c.type)) {
    case "defeat": return lc(c.team).startsWith("enem") ? { key: "kos", side: foe } : { key: "kos", side };
    case "special": return lc(c.team).startsWith("enem") ? { key: "specials", side: foe } : { key: "specials", side };
    case "dmgreceived": return { key: "dmgReceived", side };
    case "dmgdealt": return { key: "dmgDealt", side };
    case "damage": return { key: "hitsDealt", side };
    case "hitreceived": return { key: "hitsReceived", side };
    case "attack": {
      const a = lc(String(x.attack ?? ""));
      return { key: a === "full" ? "attacksFull" : a === "power" ? "attacksPower" : a === "normal" ? "attacksNormal" : "attacks", side };
    }
    case "action": return { key: lc(String(x.action)) === "guard" ? "guards" : "heals", side };
    case "debuff": {
      const a = String(x.attribute ?? "");
      return { key: a === "Critical Hit" ? "crits" : a === "Blow Away" ? "blowAways" : "statusesApplied", side };
    }
    case "dbfreceived": return { key: "statusesReceived", side };
    case "time": return "time";
    default: return undefined;
  }
}

/**
 * Tallies per side for the burst gauges. kos: this side's units defeated; specials: specials this side used;
 * attacks*: regular attacks that landed; statusesApplied / statusesReceived: hinderances and stat downs landed.
 */
export type GpTally =
  | "kos" | "specials" | "dmgReceived" | "dmgDealt" | "hitsDealt" | "hitsReceived" | "attacks" | "attacksNormal" | "attacksPower"
  | "attacksFull" | "guards" | "heals" | "crits" | "blowAways" | "statusesApplied" | "statusesReceived";
export const newTally = (): Record<GpTally, number> => ({
  kos: 0, specials: 0, dmgReceived: 0, dmgDealt: 0, hitsDealt: 0, hitsReceived: 0, attacks: 0, attacksNormal: 0, attacksPower: 0,
  attacksFull: 0, guards: 0, heals: 0, crits: 0, blowAways: 0, statusesApplied: 0, statusesReceived: 0,
});

// ---- the special timing search (user 2026-12-01) ------------------------------------------------------------------
/** Battle length (s): launch times from here on can't happen. */
export const GP_BATTLE_S = 100;
/** The timing search's choices: never, as soon as full, and every `interval` s after that (plus `extra`). */
export function launchOptions(interval: number, extra: GpAt[] = []): GpAt[] {
  const step = Math.max(1, interval);
  const ts: number[] = [0];
  for (let t = step; t < GP_BATTLE_S - 1e-9; t += step) ts.push(Math.round(t * 10) / 10);
  for (const x of extra) if (typeof x === "number" && !ts.includes(x)) ts.push(x);
  return ["never", ...ts.sort((a, b) => a - b)];
}
/** A launch choice in words. */
export const launchText = (at: GpAt | undefined): string =>
  at === "never" ? "never launched" : !at ? "as soon as it's full" : `once full, not before ${at} s`;
/** The same, short (charts, lists). */
export const launchShort = (at: GpAt | undefined): string => (at === "never" ? "Never" : !at ? "ASAP" : `≥ ${at} s`);
