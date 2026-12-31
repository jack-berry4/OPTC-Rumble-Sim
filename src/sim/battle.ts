/**
 * Pirate Rumble battle simulator, rebuilt from docs/SIMULATOR_HANDOFF.md (2026-11-11). Section numbers in comments refer
 * to that document. Fixed 1/30 s ticks; movement is worked out from start/end points rather than stepped, and nothing
 * is allocated per tick, so a battle takes well under a millisecond-per-second of battle time.
 */
import type { Condition, Effect, Pattern, Resilience, SuperCondition, UnitRecord } from "../data/schema";
import type { BuffSource, MemberConfig, TeamConfig } from "../engine/types";
import { GAME_RULES, ruleActive, ruleBuffs, ruleMatches, type GlobalRule } from "../engine/rules";
import { lifeScore } from "../engine/assault";
import { battleStats, keyBonusFor, keyedCharge, kitFor, type KeyBonus } from "../engine/stats";
import type { Vec } from "../engine/grid";
import { ahead, cellKey, cellPos, COLS, edgeShare, front, healShare, HIT_REACH, inField, inRadius, inRange, keepsAway, moveSteps, nearestCell, plainDist, RANGE, rangeDist, route, ROWS, sameCell, START_CELLS, stopDistance, UNIT, type Cell } from "./field";
import { collapseMembers, shortName } from "../engine/team";
import { Dice, streamSeeds, unitKey } from "./rand";
import { FULL_EXTRA, hitFrames, hitSpan, koSpan, timingFor, type Timing, type TimingInfo } from "./timing";
import { sideOf } from "./spec";
import { effectLines } from "../data/rumbleText";
import type { BattleEvent, CutIn, Frame, GpSideResult, Side, SimOptions, SimResult, UnitSnapshot } from "./types";
import { burstNeed, burstProgressKey, burstUses, byClock, GAME_LAUNCH_RATES, gpAbility, gpBurst, gpCondition, leaderBoost, newTally, type GpLaunch, type GpTally } from "../engine/gp";

// ---------------------------------------------------------------------------------------------------------------
// Constants (tags: [C] confirmed, [M] measured, [L] likely, [A] assumed)
// ---------------------------------------------------------------------------------------------------------------
export const BATTLE_LENGTH = 100; // [C]
/** One logic tick: the game's fixed 40 fps step (0.025 s) [C game code 2026-12-20; was 1/30, M]. Durations, waits and
 *  animations land on this grid (the battle jumps from tick to tick where anything can change). */
export const TICK = 1 / 40;
/** The beat: 61 ticks = 1.525 s [C game code; M 1.526 s]. */
const BEAT = 61 * TICK;
/** A duration in seconds as whole ticks (the nearest), so everything happens on the game's 40-a-second steps. */
/** Rounds away float specks, so growing over many steps or in one jump gives the same value (ties stay ties). */
const snap = (v: number) => Math.round(v * 1e6) / 1e6;
export const ticks = (sec: number) => (Number.isFinite(sec) ? Math.round(sec / TICK) * TICK : sec);
/** The first beat: 2 ticks in, then every BEAT [C game code; captures 2026-12-30]. */
const FIRST_BEAT = 2 * TICK;
const AURA_REFRESH = 0.5;
/** "Half SPD" etc. without building the string on every stat read. */
const HALF_NAME: Record<string, string> = { ATK: "Half ATK", DEF: "Half DEF", RCV: "Half RCV", SPD: "Half SPD", HP: "Half HP" };
type Steps = readonly (readonly [number, number])[];
/** Where a unit walks home to, in [columns, rows] on the grid from the tile it acted at: the first free one, else the
 *  nearest free one straight back (freeBehind) [C game code 2026-12-31; the two sides differ after the first three]. */
const HOME_TILES: Record<Side, Steps> = {
  atk: [[-2, 0], [-2, -1], [-2, 1], [-1, 0], [-1, 1], [-1, -1], [-3, 0], [-3, -1], [-3, 1]],
  def: [[2, 0], [2, -1], [2, 1], [3, 0], [3, -1], [3, 1], [1, 0], [1, -1], [1, 1]],
};
/** The tiles a regular attack can be made from, from the target's: the first free one. A Confused unit uses the other side's [C game code 2026-12-31]. */
const ATTACK_TILES: Record<Side, Steps> = { atk: [[-1, 0], [-1, 1], [-1, -1], [0, -1]], def: [[1, 0], [1, -1], [1, 1], [0, 1]] };
/** The tiles a pattern heal can be made from, from the hurt unit's; a Confused unit's step goes by them too [C game code 2026-12-31]. */
const HEAL_TILES: Record<Side, Steps> = {
  atk: [[-1, 0], [-1, 1], [-1, -1], [0, 1], [0, -1], [1, -1], [1, 1], [1, 0]],
  def: [[1, 0], [1, 1], [1, -1], [0, 1], [0, -1], [-1, -1], [-1, 1], [-1, 0]],
};
/** A knock-back's columns, straight back [C game code; captures 2026-12-30: 23 of 23]. */
const KNOCK_COLUMNS = 2;
const PER_LEVEL = { HP: 250, ATK: 75, RCV: 50, DEF: 25, SPD: 5 } as const;
/**
 * Queue rules (2026-11-11). rateCap: the SPD above which the gauge stops growing faster (Infinity = no cap). pick:
 * "projList" [C game code; first L user, runs 1 videos 4/5, 9] = the list sorted by the gauges right after a turn, and
 * again when a unit comes in (relist()); at the next beat its top acts, or if that unit can't (under attack, knocked back)
 * the next one in that list, and so on. `horizon`: 0, the gauges as they are [C captures 2026-12-31: every turn of 14
 * battles; was one step ahead, which a list not sorted again on entries needed]; the 1 s fitted on videos until
 * 2026-12-20 is only how the NEXT column is drawn (`nextHorizon`). "gauge" (scripts/sensitivity.ts) = the free unit with the highest gauge at the beat.
 * (The other rules tried on 2026-11-11 are in docs/HISTORY.md.)
 */
export const QUEUE = {
  rateCap: Infinity as number, // no cap (2026-11-11: run 9 needs SPD above 250; run 6 fits without it given Kizaru's long action)
  pick: "projList" as "gauge" | "projList", // [L] user, 2026-11-11
  /** A guarded hit can still blow its target away (user, run 1 video 1 at 19.4 s: Cabaji, likely guarded). */
  guardedBlowAway: true, // [L] user, run 1 video 1 at 19.4 s
  /** Seconds the list for the next beat looks ahead [C captures 2026-12-31: none]. */
  horizon: 0,
  /** Seconds the NEXT column on screen looks ahead [M 1.0, videos; display only]. */
  nextHorizon: 1.0,
};
const TYPE_MULT = { Normal: 0.6, Power: 0.9, Full: 1.5 } as const; // [C]
/** Pattern heal amount = this x the healer's RCV, by heal level: 0.3 / 0.6 [C data 2026-11-13: effect type 6,
 *  coefficient 0.3 (Lv.1) / 0.6 (Lv.2)], 1.0 for level 3 [C wiki, not in the file]. */
const HEAL_MULT = [0.3, 0.6, 1.0];
const DEF_K = 50000; // [C]
const SUPERS_PER_TEAM = 3; // [C]
const CUT = { normal: { bench: 2.03, start: 4.7, ability: 1.5, intro: 2.07, part: 1.23, outro: 0.72 }, fast: { bench: 1.53, start: 3.0, ability: 1.0, intro: 1.57, part: 0.83, outro: 0.4 } };

const HINDERANCES = new Set([
  "Paralysis", "Special Bind", "Action Bind", "Ability Bind", "RCV Bind", "Confusion", "Forced Out",
  "Half Stats", "Half ATK", "Half DEF", "Half SPD", "Half RCV", "Damage Over Time", "Special CT",
]);
/**
 * An on-arrival effect whose condition can turn true later in the battle ("50 s or less remaining", "HP 43% or
 * below"): the game gives it when the condition turns true AND on an appearance while it holds (game text of 4490,
 * 4571, 4629, 4614: "when remaining time becomes 50 s or less, or when appearing on the field when ..."; audit
 * 2026-12-14, docs/AUDIT_ABILITIES.md). Team make-up / named-unit / mode conditions can't change, so arrival only.
 */
/**
 * The "the first N times ..." part of a condition: alone, or joined to others by "and" ("when there is 5 or more
 * [Skypiea Arc], the first 10 times this character lands a hit": Gedatsu 4697, Ripley 4705).
 */
export function triggerOf(c0: Condition | undefined): Condition | undefined {
  const c = c0 as { type?: string; conjunction?: string; conditions?: Condition[] } | undefined; // "multi" isn't in the data's type
  if (c?.type === "multi" && lc(c.conjunction) !== "or") return c.conditions?.find((x) => x.type === "trigger");
  return c?.type === "trigger" ? c0 : undefined;
}
const lateArrival = (e: Effect) => !!e.condition && ((e.condition.type === "time" && (e.condition.comparator === "remaining" || e.condition.comparator === "after")) || (e.condition.type === "stat" && e.condition.comparator === "below"));
const LEVEL_ATTRS = new Set(["HP", "ATK", "RCV", "DEF", "SPD", "Critical Hit", "Guard", "Accuracy", "Blow Away", "Special CT"]);

/** A stat rounded down, then halved and rounded down again when `half` [C game code: trunc((base + buffs) / 2)]. */
const wholeStat = (v: number, half: boolean) => { const w = Math.floor(v); return half ? Math.trunc(w / 2) : w; };
/**
 * A special's effects as the game's data has them, one part each [C game data + text 2026-12-30]: "N times" is N parts that
 * each pick their targets again (neighbors with the same N take turns: "performs the following 2 times: ..."), and so is
 * every stat or status when the targets are random or it only lands by chance.
 */
function singleParts(effects: Effect[]): { e: Effect; whole: Effect; idx: number }[] {
  const out: { e: Effect; whole: Effect; idx: number }[] = [];
  const times = (e: Effect) => (e.effect === "boon" || e.effect === "evade" ? 1 : Math.max(1, e.repeat ?? 1));
  for (let i = 0; i < effects.length;) {
    const n = times(effects[i]!);
    let end = i + 1;
    if (n > 1) while (end < effects.length && times(effects[end]!) === n) end++;
    for (let k = 0; k < n; k++) for (let x = i; x < end; x++) {
      const e = effects[x]!, at = e.attributes ?? [];
      const apart = at.length > 1 && (e.effect === "buff" || e.effect === "debuff" || e.effect === "hinderance") && ((!!e.targeting?.count && !e.targeting.priority) || (e.chance ?? 100) < 100);
      if (!apart) out.push({ e, whole: e, idx: x + 1000 * k });
      else at.forEach((a, j) => out.push({ e: { ...e, attributes: [a] }, whole: e, idx: x + 1000 * k + 100000 * j }));
    }
    i = end;
  }
  return out;
}
const sizeOf = (u: U) => u.rec.game?.unitSize ?? (u.rec as { unitSize?: number }).unitSize;
/** A heal at once (not over time, not Special CT). */
const isDot = (e: Effect) => (e.effect === "damage" && e.type === "time") || (e.effect === "hinderance" && (e.attributes as string[] | undefined)?.length === 1 && (e.attributes as string[])[0] === "Damage Over Time");
const heals = (e: Effect) => e.effect === "recharge" && e.type !== "Special CT" && e.interval === undefined;
const healsTeam = (e: Effect) => heals(e) && !targetsSelf(e);
/** Parts that reach 1.2x as far: damage, healing, Forced Out [C game code]. */
const farther = (e: Effect) => (e.effect === "damage" && e.type !== "time") || heals(e) || (e.effect === "hinderance" && !!(e.attributes as string[] | undefined)?.includes("Forced Out"));
const dist = (a: Vec, b: Vec) => { const dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); };
const lc = (s: string | undefined) => (s ?? "").toLowerCase();
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/**
 * Values that are assumed or only roughly measured, in one place so they can be varied (scripts/sensitivity.ts).
 * Tags: [M] measured, [L] likely, [A] assumed, [C] confirmed.
 */
export const TUNE = {
  /** Walking out goes tile by tile (walkTicks); this speed only draws the walk up to a special, px/s [M]. */
  walkOut: 950,
  /** Walking home is one straight line at 15 field units a step [C captures 2026-12-30: 311 of 314; was 1,100 px/s, M]. */
  walkBack: 15 * UNIT * 40,
  /** Free this long after arriving home [C game code + captures 2026-12-20: a unit's gauge restarts on the 3rd step
   *  after its last moving step (still busy 1 step, free the next); was 0.2 s from the videos]. */
  homeSettle: 2 / 40,
  /** A pattern heal lands this long after the healer is in place, and it is done this long after (then homeSettle)
   *  [C captures 2026-12-30: 9 heals of 5 units; were 16 and 32 ticks, A]. */
  healHit: 32 * TICK,
  healStay: 74 * TICK,
  /** Pattern heal areas, in range units around the healer. Small = 1.0 [C data 2026-11-13]; Medium and Large not known [A]. */
  healRange: { Small: 1.0, Medium: 2.0, Large: 3.0 } as Record<string, number>,
  /** A knocked-back unit can't act, fill its gauge or be targeted until this long after the LAST hit frame of the
   *  attack that threw it [C captures 2026-12-30: 40 of 40 held 26-28 ticks; was 40 ticks from the hit]. */
  knockStun: 28 * TICK,
  /** From a unit going down to the bench unit coming in [C captures 2026-12-31: 21 entries, within 1 tick]. An attack's
   *  goes down on the next hit frame after the damage (koSpan). */
  benchDelay: 63 * TICK,
  /** The same after a KO by a special, from the end of its stop, by how many of that team it KO'd [C captures
   *  2026-12-30: 1, 4, 2 and 1 recorded]. */
  benchDelaySpecial: [62, 82, 108, 158].map((n) => n * TICK),
  /** A miss is rolled first and cancels the guard, crit and blow away. Chances [C game code + captures 2026-12-30: the
   *  recorded dice of 429 attacks in 15 battles switch exactly at these values; were 9% / 5.5% / 5% / 5% from videos]. */
  base: { guard: 0.1, miss: 0.05, crit: 0.1, blow: 0.1 },
  missPerLevel: 0.025, // [C]
  chancePerLevel: 0.05, // [C]
  ctPerLevel: 0.03, // charge speed per Special CT level [C value, A shape]
  dotPerLevel: 0.05, // [C]
  /** The summed Damage over Time level is capped here [C user 2026-11-24; M]: the tick never goes past Lv 10 in the
   *  Assault videos (Blackbeard 70,950 = Lv 10 after Caesar's 4th special, 12 summed; Akainu 42,978 = Lv 10 before
   *  and after Caesar's 4th, with Caesar x3 + Reiju already past 10). Was 20 (user 2026-11-13). */
  dotMaxLevel: 10,
  /** A unit with Damage over Time walks up, takes the tick, then waits this long before a regular attack (Confused or
   *  not); a heal has neither [C game code + captures 2026-12-31]. */
  dotWait: 30 * TICK,
  /** Paralysis: chance to lose an attack turn, and how long the unit then stands [C game code 2026-12-30]. */
  paralyzeChance: 0.7,
  paralyzeStand: 60 * TICK,
  /** A Confused unit whose special fails stands this long [C game code 2026-12-31]. */
  confusedStand: 60 * TICK,
  /** An attacker hit by a Counter is held this long before it heads home [C game code 2026-12-30]. */
  counterHold: 30 * TICK,
  /** A Revive takes this long: the unit can't act, be targeted or be hurt [C game code 2026-12-30]. */
  reviveTime: 62 * TICK,
  /** The abilities of a unit that is KO'd or Forced Out keep working this much longer (its leaving animation) [C game code 2026-12-30]; it
   *  plays out while the clock is stopped when a special did it: not longer then [C captures 2026-12-31]. */
  auraLinger: 56 * TICK,
  /** The longest a status that adds up can run, seconds [C game code 2026-12-30]. */
  statusMax: 99,
  shieldPerLevel: 600, // [C data 2026-11-13: a level-5 Shield is 3,000]
  fullExtra: FULL_EXTRA, // a Full attack waits this long at its target before it attacks, s [C game code + 1 capture 2026-12-30]
  halfStatsHp: false, // Half Stats also halves max HP: no [C user 2026-11-12]
  reviveDefault: 50, // % HP when a Revive gives no amount [A]
  /** Assault Rumble boss range attacks around the boss: the radial special sizes [L: with them Nusjuro's opening hits the 3 units the videos show]. */
  bossRange: { Small: RANGE.radial.small, Medium: RANGE.radial.medium } as Record<string, number>,
  /** Seconds added to the stay of units with no measured animation (all high-end units) [A]. */
  unmeasuredStayAdd: 0,
};

// ---------------------------------------------------------------------------------------------------------------
// Unit state
// ---------------------------------------------------------------------------------------------------------------
/** "leader": a Grand Party leader, never on the field (its GP ability and burst work from outside). */
type Where = "bench" | "field" | "dead" | "out" | "leader";
/** HP an Assault Rumble boss keeps at "0 HP": it counts as on the field and acting, shown as 0. */
const ZERO_HP = 1e-9;
type Phase = "idle" | "toAttack" | "attack" | "back" | "heal" | "settle";

/** A timed level. owner: an ability's, dropped when its unit leaves; by / via: who gave it and how (buffSources). */
interface Mod { attr: string; level: number; end: number; owner?: U; by?: U; via?: "special" | "super" | "ability" | "trigger"; /** The effect use that gave it (a cleanse switches all of it off). */ grp?: object }
/** One part of an aura level (abilities and rules), kept only while frames are recorded (snapshot buffSources). */
interface AuraSrc { attr: string; level: number; kind: "ability" | "rule"; from?: U; label: string }
interface ShieldPart { left: number; end: number; key?: object; special?: boolean; /** An ability Shield's unit: off while its abilities are. */ owner?: U }
interface Status { name: string; end: number; chance?: number; amount?: number; level?: number; pct?: number; attrs?: string[]; owner?: U }
interface AbilityEffect {
  e: Effect; idx: number; fired: number; on: boolean; holds: boolean; aura: boolean;
  /** Aura: the stats a cleanse switched off until its condition fails and holds again. */
  cut?: Set<string>;
  /** Aura on a number of units: who was picked when it came on. */
  pick?: U[];
  /** `pick` was made at the battle start and stays ("the unit with the highest ATK": startPicks). */
  fixed?: boolean;
  /** Stat down aura: who evaded it when it came on. */
  dodged?: Set<U>;
  /** Its trigger is going off right now. */
  busy?: boolean;
  /** Not checked by refreshAuras (a trigger, or an on-arrival effect that isn't also given later): fixed per effect. */
  noCheck?: boolean;
}
interface Action {
  kind: "attack" | "special" | "heal" | "confused";
  target: U;
  type: "Normal" | "Power" | "Full";
  heal?: Extract<Pattern, { action: "heal" }>;
  arrive: number;
  hitAt: number;
  leaveAt: number;
  hit: boolean;
  /** Where it stands for the action, and the tile that counts for. */
  tile: Vec;
  cell: Cell;
  /** When it starts, after the walk and the waits. */
  go: number;
  /** Damage over Time to take on arrival. */
  dotDue?: boolean;
  n: number;
  /** It takes no hold of its target (a special, an attack lost to Paralysis; a boss knocked back). */
  released?: boolean;
  /** When the attack proper began (two steps after `go`), once it has. */
  begun?: number;
  /** Damage over Time: when the wait at the target ends; undefined when there is no wait. */
  dotEnd?: number;
  /** A death special (On Death): fires on arrival like any special, then the unit dies or its team wins. */
  death?: boolean;
  /** An Assault Rumble boss's range attack: hits its target and every enemy within this many px of the boss. */
  range?: number;
  /** Lost to Paralysis: it walks up and stands there, no hit. */
  lost?: boolean;
  /** Its target counters (the Counter's multiplier); cleared once the counter has landed. */
  counter?: number;
}
/** A place in the NEXT queue: a unit's own gauge (k 0), or one of a main boss's extra places (k 1+: U.extra). */
interface QE { u: U; k: number }

export interface U {
  uid: string;
  /** The unit's build as set up (levels, LLB): the viewer shows its special and ability text from it. */
  member: MemberConfig;
  side: Side;
  /** Crew position (0-7), fixed: tie order and the A/D number. */
  slot: number;
  /** Place in the bench line while on the bench: the lowest comes in next ("1st sub character"). */
  benchAt: number;
  key: number;
  rec: UnitRecord;
  name: string;
  base: { hp: number; atk: number; rcv: number; def: number; spd: number };
  keyB?: KeyBonus;
  abilities: AbilityEffect[];
  special?: { cooldown: number; effects: Effect[] };
  superSp?: { condition: SuperCondition; effects: Effect[] };
  pattern: Pattern[];
  resil: Resilience[];
  targetRule: { criteria: string; comparator?: string };
  timing: Timing & TimingInfo;
  /** Ticks from its attack's first to last hit frame (knock-back start). */
  hitSpan: number;
  /** Ticks from its attack's damage to the unit it KO'd going down. */
  koSpan: number;
  // state
  where: Where;
  tile: number; // start-tile index (field slot it occupies)
  hp: number;
  pos: Vec;
  /** The tile it holds: where it goes home to, from the moment it sets out; stopped mid-way, the one nearest to where it
   *  stands. Everyone's targets, free tiles and front columns go by it [C game code 2026-12-31]. */
  cell: Cell;
  /** KO'd, its slot not yet taken by a bench unit: still in the way on its tile. */
  body?: boolean;
  /** A knock-back's new tile, from the attack's last hit frame. */
  knockCell?: { c: Cell; t: number };
  from: Vec; to: Vec; t0: number; t1: number;
  /** The stops on the way from `from` to `to`, with the time it is there. */
  legs?: { p: Vec; t: number }[];
  phase: Phase;
  freeAt: number;
  act?: Action;
  attackedBy: number;
  gauge: number;
  charge: number;
  /** Steps of 1/40 s since the last special charge point: the game adds whole points, one every second at the usual speed
   *  [C game code: an integer gauge; capture: 1 point per 40 ticks], so a faster or slower charge moves the point times
   *  by ticks instead of adding part of a point every second. Carries over (bench, buff changes, a special). */
  chargeProg: number;
  /** Steps the next point takes (stepsPerPoint), at the charge speed read at the last one [C game code 2026-12-20]. */
  chargeFull?: number;
  patIdx: number;
  mods: Mod[];
  aura: Record<string, number>;
  /** Where each `aura` level comes from (only while frames are recorded). */
  auraSrc?: AuraSrc[];
  statuses: Status[];
  shield: number;
  /** Where `shield` comes from: each grant with its end time (Infinity: until broken) and, for a condition-held ability
   *  Shield, the ability it belongs to (taken off when the condition stops). `shield` is their sum. */
  shieldParts?: ShieldPart[];
  haste: boolean;
  /** When it was hasted: of two hasted units the earlier one goes first. */
  hasteAt: number;
  /** The enemy it remembers: its own last target, or whoever last finished attacking it (chooseTarget). */
  last?: U;
  /** It has been on the field (its arrival set-up, uses of Revive and death special are done once). */
  entered?: boolean;
  /** Being revived until then (TUNE.reviveTime). */
  downUntil: number;
  /** Its abilities still work until then although it has left the field (TUNE.auraLinger). */
  lingerUntil: number;
  /** Its own ability effects are switched off now (Ability Bind, off the field). */
  abOff?: boolean;
  /** One of its abilities, or its super special, has an HP condition. */
  hpCond: boolean;
  /** The HP condition of its super special was met once. */
  superMet?: boolean;
  outUntil: number;
  knockUntil: number;
  lastStand: boolean;
  /** Action Bound at the last beat: off the NEXT queue until a beat finds it free of the bind (queueHidden). */
  boundAtBeat?: boolean;
  revives: number;
  onDeath: number;
  /** How many of `revives` / `onDeath` come from the unit's own ability (not a special): they are off while Ability Bind is on. */
  revivesAb: number;
  onDeathAb: number;
  superUsed: boolean;
  actions: number;
  specials: number;
  // super special counters
  cnt: { specialReceived: number; specialReceivedCrew: number; dmgReceived: number; dmgTaken: number; healed: number; dbfReceived: Record<string, number> };
  // summary
  dealt: number; taken: number; healing: number; kos: number;
  /** Its regeneration entries with the time of their next tick. */
  regen: { amount: number; every: number; next: number; condition?: unknown }[];
  /** Assault Rumble boss: at 0 HP since this time (stays on the field, takes more damage, can't be healed). */
  zeroAt?: number;
  /** Battle time it was KO'd. */
  koAt?: number;
  /** Who landed the hit that sent it into its death-special wait: credited with the KO when it dies for good. */
  koBy?: U;
  /** Assault Rumble boss: damage that counts for the score (all of it at the max level; else only down to 0 HP). */
  scoreDmg?: number;
  /** Assault Rumble main boss: the gauges of its extra NEXT places (BossDef.places - 1 of them). */
  extra?: number[];
  /** Assault Rumble main boss: several of the other team can attack it at once. */
  mainBoss?: boolean;
  /** Its NEXT places (the own gauge first, then the extra ones). */
  qe: QE[];
}

/** What doesn't change during a battle, worked out once per team (stats from the team-building code). */
interface Template {
  uid: string; side: Side; slot: number; key: number; rec: UnitRecord; name: string; member: MemberConfig;
  base: U["base"]; keyB?: KeyBonus; abilities: Effect[]; special?: U["special"]; superSp?: U["superSp"];
  pattern: Pattern[]; resil: Resilience[]; targetRule: U["targetRule"];
}
const TEMPLATE_CACHE = new WeakMap<TeamConfig, { db: unknown; side: Side; list: Template[] }>();
function templates(db: { byId: Map<number, UnitRecord> }, team: TeamConfig, side: Side): Template[] {
  const hit = TEMPLATE_CACHE.get(team);
  if (hit && hit.db === db && hit.side === side) return hit.list;
  const list: Template[] = [];
  // empty places are filled by the units after them when the match starts (team.ts collapseMembers)
  collapseMembers(team.members.filter((m) => !!m && db.byId.has(m.unitId))).forEach((m, slot) => {
    if (!m) return;
    const rec = db.byId.get(m.unitId)!;
    const kit = kitFor(rec, m);
    const spLv = Math.min(Math.max(1, m.specialLevel ?? 10), kit.specials.length);
    const abLv = Math.min(Math.max(1, m.abilityLevel ?? 5), kit.abilities.length);
    list.push({
      uid: `${side === "atk" ? "A" : "D"}${slot + 1}`, side, slot, key: unitKey(side, slot), rec, name: shortName(rec.name), member: m,
      base: battleStats(rec, m, team.maxCc),
      keyB: keyBonusFor(rec, m),
      abilities: kit.abilities[abLv - 1] ?? [],
      special: specialOf(kit.specials[spLv - 1], m),
      superSp: kit.superSpecial,
      pattern: kit.pattern.length ? kit.pattern : [{ action: "attack", type: "Normal" }],
      resil: kit.resilience,
      targetRule: kit.target ?? { criteria: "near" },
    });
  });
  TEMPLATE_CACHE.set(team, { db, side, list });
  return list;
}

/** A member's special: its own charge time with special customizations (user 2026-12-12). */
function specialOf<S extends { cooldown: number }>(sp: S | undefined, m: MemberConfig): S | undefined {
  return sp && m.illegal && m.specialCt != null ? { ...sp, cooldown: m.specialCt } : sp;
}

/** A Grand Party leader's template: the leader's build, its GP ability as its abilities, no special. */
function leaderTemplate(db: { byId: Map<number, UnitRecord> }, team: TeamConfig, side: Side): (Template & { burst?: { uses: number; effects: Effect[] } }) | undefined {
  const l = team.leader;
  const rec = l && db.byId.get(l.member.unitId);
  if (!l || !rec) return undefined;
  return {
    uid: `${side === "atk" ? "A" : "D"}L`, side, slot: 8, key: unitKey(side, 8), rec, name: shortName(rec.name), member: l.member,
    base: battleStats(rec, l.member, team.maxCc),
    abilities: gpAbility(rec, l), burst: gpBurst(rec, l),
    pattern: [{ action: "attack", type: "Normal" }], resil: [], targetRule: { criteria: "near" },
  };
}

// ---------------------------------------------------------------------------------------------------------------
/** "1st sub character" -> 0, "2nd ..." -> 1, "3rd ..." -> 2 (the place in the bench line; see Battle.switchOut). */
export function subIndex(sw: string): number {
  const n = parseInt(sw, 10);
  return Number.isFinite(n) && n >= 1 ? n - 1 : 0;
}

/** Steps of 1/40 s for one point of special charge at a rate: a 32-bit counter adds it each step until it reaches 40, so
 *  -15% takes 46 steps, -30% 53 and +60% 26 [C game code 2026-12-31]. */
const STEPS_PER_POINT = new Map<number, number>();
function stepsPerPoint(rate: number): number {
  let n = STEPS_PER_POINT.get(rate);
  if (n === undefined) {
    const add = Math.fround(rate);
    n = 0;
    for (let sum = 0; sum < 40 && n < 1000; n++) sum = Math.fround(sum + add);
    STEPS_PER_POINT.set(rate, n);
  }
  return n;
}

export class Battle {
  t = 0;
  readonly units: U[] = [];
  readonly sides: Record<Side, U[]> = { atk: [], def: [] };
  private readonly dice: Dice;
  private readonly rules: GlobalRule[];
  /** Rules that apply to each unit (they depend on the unit and its side only). */
  private readonly ruleHits: Map<U, GlobalRule[]>;
  private rulesOf(u: U): GlobalRule[] {
    let r = this.ruleHits.get(u);
    if (!r) { r = this.rules.filter((x) => ruleMatches(x, u.rec, u.side)); this.ruleHits.set(u, r); }
    return r;
  }
  private readonly events: BattleEvent[] = [];
  private readonly frames: Frame[] = [];
  private readonly cutIns: CutIn[] = [];
  /** How many units the last applyEffect aimed at (0: nobody it applies to, so the effect doesn't go off). */
  private lastTargetCount = 0;
  private readonly unsupported: Record<string, number> = {};
  private readonly logOn: boolean;
  private wall = 0;
  private nextBeat = FIRST_BEAT;
  private nextAura = 0;
  private nextFrame = 0;
  private lastSecond = 0;
  private supersUsed: Record<Side, number> = { atk: 0, def: 0 };
  private teamSpecials: Record<Side, number> = { atk: 0, def: 0 };
  private teamKos: Record<Side, number> = { atk: 0, def: 0 };
  private pendingBench: { u: U; t: number; side: Side; tile: number; charge: number; gauge: number; haste: boolean; hasteAt: number }[] = [];
  private attackN = 0;
  private beats = 0;
  private readonly tieSpd = new Map<U, number>();
  private auraDirty = true;
  private koSinceCheck = false;
  /** A super special's effects are being applied (labels its timed levels in buffSources). */
  private firingSuper = false;
  /** A special (or GP burst) is going off right now. */
  private firing = false;

  private readonly o: SimOptions;

  constructor(db: { byId: Map<number, UnitRecord> }, atk: TeamConfig, def: TeamConfig, o: SimOptions) {
    this.o = o;
    this.dice = new Dice(streamSeeds(o.seed, o.seeds), o.recordDraws ?? o.recordEvents ?? true, o.force);
    this.mode = o.mode ?? "rumble";
    this.zeroMult = 1 + (o.assault?.zeroTakenPct ?? 0) / 100;
    const team = (side: Side) => (side === "atk" ? atk : def);
    const extraRules: GlobalRule[] = [];
    if (this.mode === "gp") {
      for (const side of ["atk", "def"] as const) {
        const tp = leaderTemplate(db, team(side), side);
        if (!tp) continue;
        const L = this.makeUnit(tp);
        L.where = "leader";
        L.pos = { x: side === "atk" ? -200 : 1280, y: 400 };
        L.hp = L.base.hp;
        this.leaders[side] = L;
        // the season's boost for this leader (src/engine/gp.ts leaderBoost)
        const lb = leaderBoost(tp.rec, o.gp?.season, team(side).leader?.boost);
        const boosted = lb.boosted;
        const so = o.gp?.[side];
        const c = gpCondition(tp.rec, team(side).leader);
        const need = burstNeed(c, lb.reqCutPct);
        const uses = Math.max(0, Math.min(burstUses(tp.rec, team(side).leader!, lb.extraUses), so?.usesLeft ?? Infinity));
        // a team's own launch time (the special timing search) comes before the battle's launch plan
        const own = team(side).gpLaunch;
        const launch: GpLaunch = own === "never" ? { mode: "never" } : own != null ? { mode: "after", at: own } : so?.launch ?? { mode: "ready" };
        this.gp[side] = {
          L, burst: tp.burst, cond: c, need, uses, boosted, base: byClock(c) ? 0 : Math.max(0, so?.startCharge ?? ((so?.startPct ?? 0) / 100) * need), mark: 0, launch,
          times: launch.mode === "times" ? [...launch.times].filter((x) => x >= 0).sort((a, b) => a - b) : [],
          res: { leaderUid: L.uid, name: L.name, unitId: tp.rec.id, boosted, need, uses, ...(c ? { cond: c } : {}), ...(byClock(c) ? { byClock: true } : {}), launches: [], readyAt: [], trace: [] },
        };
        // the season's stat boosts for a boosted leader's team (the rule's own side setting is replaced)
        for (const r of lb.rules) if (r.enabled) extraRules.push({ ...r, side });
        // a rule set's boosts for the team facing this leader (user 2026-12-01)
        for (const r of lb.foeRules) if (r.enabled) extraRules.push({ ...r, side: side === "atk" ? "def" : "atk" });
      }
    }
    // Grand Party: the season's rules for both teams (the last-30-s rule ...) besides the boosts
    if (this.mode === "gp") extraRules.push(...(o.gp?.season?.rules ?? []));
    this.rules = [...(o.rules ?? []), ...extraRules].filter((r) => r.enabled);
    this.ruleHits = new Map();
    this.logOn = o.recordEvents ?? true;
    for (const side of ["atk", "def"] as const) {
      for (const tp of templates(db, side === "atk" ? atk : def, side)) {
        const u = this.makeUnit(tp);
        const places = this.mainBossPlaces(u);
        if (places > 0) { u.mainBoss = true; u.extra = new Array<number>(places - 1).fill(0); }
        u.qe = Array.from({ length: Math.max(1, places) }, (_, k) => ({ u, k }));
        this.units.push(u);
        this.sides[side].push(u);
        for (const a of u.abilities) if (isGroupRevive(a.e)) this.revivePools.push({ owner: u, e: a.e, uses: a.e.repeat ?? 1 });
      }
    }
    for (const L of Object.values(this.leaders)) for (const a of L!.abilities) if (isGroupRevive(a.e)) this.revivePools.push({ owner: L!, e: a.e, uses: a.e.repeat ?? 1 });
  }
  private readonly mode: "rumble" | "gp" | "assault";
  /** Assault Rumble: damage taken by a boss at 0 HP is multiplied by this. */
  private readonly zeroMult: number;
  /** Grand Party leaders (not on the field; not in `units`). */
  private readonly leaders: Partial<Record<Side, U>> = {};
  /** Grand Party: each side's burst state. `base` = progress carried in (start charge), `mark` = the tally when the
   *  gauge last emptied (a launch). */
  private readonly gp: Partial<Record<Side, {
    L: U; burst?: { uses: number; effects: Effect[] }; cond?: Condition; need: number; uses: number; boosted: boolean;
    base: number; mark: number; launch: GpLaunch; times: number[]; readyNoted?: boolean;
    /** GpLaunch "game": the KOs (theirs, its own) at its last look, and whether it was full then. */
    seen?: [number, number]; wasFull?: boolean; res: GpSideResult;
  }>> = {};
  /** Grand Party tallies per side (burst gauges). */
  private readonly tally: Record<Side, Record<GpTally, number>> = { atk: newTally(), def: newTally() };
  private count(side: Side, k: GpTally, n = 1) { this.tally[side][k] += n; }
  /** Assault Rumble: the defending team is the bosses. */
  private boss(u: U) { return this.mode === "assault" && u.side === "def" && this.o.assault?.immortal !== false; }
  /** Units whose abilities work: the field units and the Grand Party leaders. */
  private abilityUnits(): U[] { const L = this.leaders; return L.atk || L.def ? [...this.units, ...(L.atk ? [L.atk] : []), ...(L.def ? [L.def] : [])] : this.units; }
  /**
   * A passive ability's Revive for a group of crew members (user, 2026-11-17): `repeat` uses in total for the whole
   * game, shared by every matching unit (the owner included when it matches); see revive().
   */
  private readonly revivePools: { owner: U; e: Effect & Record<string, any>; uses: number }[] = [];

  private makeUnit(tp: Template): U {
    const { side, slot, key } = tp;
    const pos = slot < 5 ? cellPos(START_CELLS[side][slot]!) : { x: side === "atk" ? -100 : 1180, y: 700 };
    return {
      uid: tp.uid, member: tp.member, side, slot, key, rec: tp.rec, name: tp.name, keyB: tp.keyB, special: tp.special, superSp: tp.superSp,
      pattern: tp.pattern, resil: tp.resil, targetRule: tp.targetRule,
      base: { ...tp.base }, // whole numbers, rounded up as in the game (battleStats)
      // "applies Lv. 5 ATK and Shield up buff to self" (Luffy 4012, Ace 4556): the Shield is given once, the ATK level
      // holds while the condition holds, so the two are split (before 2026-12-04 the ATK was given once, for good,
      // and again each time the condition came back)
      // (both keep the effect's index: its dice address)
      abilities: tp.abilities.flatMap((e, idx): [Effect, number][] => {
        const at = e.attributes ?? [];
        if (e.effect !== "buff" || !at.includes("Shield") || at.length < 2) return [[e, idx]];
        return [[{ ...e, attributes: at.filter((x) => x !== "Shield") }, idx], [{ ...e, attributes: ["Shield" as typeof at[number]] }, idx]];
      }).map(([e, idx]) => {
        const trig = !!triggerOf(e.condition) || !!(e as Ef).onArrival;
        const lvOnly = (e.attributes ?? []).every((x) => LEVEL_ATTRS.has(x));
        const aura = !trig && !e.attributes?.includes("Shield") && (e.effect === "buff" || e.effect === "debuff" || (e.effect === "penalty" && lvOnly));
        if (aura && (e.targeting as Record<string, unknown> | undefined)?.status) this.dynamicAuras = true;
        return { e, idx, fired: 0, on: false, holds: false, aura, noCheck: !!triggerOf(e.condition) || (!!(e as Ef).onArrival && !lateArrival(e)) };
      }),
      timing: (() => { const t = timingFor(tp.rec.id, this.dice, key, hitFrames(tp.rec.game?.attack)?.first, tp.rec.game?.attack?.frames); if (t.stayFrom === "borrowed") t.stay += TUNE.unmeasuredStayAdd; return t; })(),
      hitSpan: hitSpan(tp.rec.game?.attack),
      koSpan: koSpan(tp.rec.game?.attack),
      where: slot < 5 ? "field" : "bench",
      benchAt: slot,
      tile: slot < 5 ? slot : -1,
      hp: 0, pos, cell: slot < 5 ? { ...START_CELLS[side][slot]! } : { i: 0, j: 0 },
      from: pos, to: pos, t0: 0, t1: 0,
      phase: "idle", freeAt: 0, attackedBy: 0, gauge: 0, charge: 0, chargeProg: 0, chargeFull: stepsPerPoint(1), patIdx: 0,
      mods: [], aura: {}, statuses: [], shield: 0, haste: false, hasteAt: 0, downUntil: 0, lingerUntil: 0, outUntil: 0, knockUntil: 0, lastStand: false,
      hpCond: tp.abilities.some((e) => hasStatCond(e.condition)) || tp.superSp?.condition.type === "stat",
      revives: 0, onDeath: 0, revivesAb: 0, onDeathAb: 0, superUsed: false, actions: 0, specials: 0,
      cnt: { specialReceived: 0, specialReceivedCrew: 0, dmgReceived: 0, dmgTaken: 0, healed: 0, dbfReceived: {} },
      dealt: 0, taken: 0, healing: 0, kos: 0, regen: [], qe: [],
    };
  }

  /**
   * Assault Rumble main boss (docs/ASSAULT_RUNS.md, measured 2026-11-24): BossDef.places places in the NEXT queue
   * (Blackbeard 4, Akainu 3), 0 for any other unit. A boss saved before `places` existed: the first unit of a game
   * boss team gets 1 + the deck's additional behavior count.
   */
  private mainBossPlaces(u: U): number {
    if (this.mode !== "assault" || u.side !== "def") return 0;
    const b = u.member.boss;
    if (!b) return 0;
    if (b.places !== undefined) return Math.max(0, Math.floor(b.places));
    return u.slot === 0 && b.game ? 1 + (b.game.additionalBehaviors ?? 0) : 0;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Stats
  // -------------------------------------------------------------------------------------------------------------
  lv(u: U, attr: string): number {
    let l = u.aura[attr] ?? 0;
    for (const m of u.mods) if (m.attr === attr && m.end > this.t + 1e-9 && !m.owner?.abOff) l += m.level;
    return l;
  }
  has(u: U, name: string): boolean {
    // a Shield is a pool of HP, not a status; "Interval Healing" is the heal-over-time status (audit 2026-12-14:
    // "crew members with Shield" (4522, 4570, 4611) and "with Interval Healing" (4608) never matched before)
    if (name === "Shield") return u.shield > 0;
    if (name === "Interval Healing") name = "HoT";
    for (const s of u.statuses) if (s.name === name && s.end > this.t + 1e-9) return true;
    // "crew members with Stats Down Evasion" / "enemies with Confusion Evasion": an Evade that covers it
    if (name.endsWith(" Evasion")) {
      const what = name.slice(0, -" Evasion".length);
      for (const s of u.statuses) if (s.name === "Evade" && s.end > this.t + 1e-9 && evadeCovers(s.attrs, what)) return true;
    }
    return false;
  }
  status(u: U, name: string): Status | undefined {
    for (const s of u.statuses) if (s.name === name && s.end > this.t + 1e-9) return s;
    return undefined;
  }
  /** Half Stats or Half <which> on the unit: has(u, "Half Stats") || has(u, `Half ${which}`), in one pass with no new
   *  string (it runs for every stat read; perf 2026-12-22, same result). */
  private halved(u: U, which: string) {
    const half = HALF_NAME[which] ?? `Half ${which}`, t = this.t + 1e-9;
    for (const st of u.statuses) if ((st.name === "Half Stats" || st.name === half) && st.end > t) return true;
    return false;
  }
  /**
   * HP never goes over max HP [user 2026-11-18; C game code]. A higher HP level raises the max but not the HP (no free
   * heal; heals can now go up to it); a lower one (a buff ending, an HP down) brings the max down and the HP with it if it
   * was over. Run at every step of the battle and before each replay frame. Waiting bench units too: they get their HP
   * as the battle starts, with the HP levels that reach them then, and can only lose it as those end [C game code +
   * captures 2026-12-30: 15 of 15 entries].
   */
  capHp() {
    for (const u of this.units) {
      if (u.hp <= 0) continue;
      const m = this.maxHp(u);
      if (u.hp > m) u.hp = m;
    }
  }
  // A stat in battle, as the game works it out [C game code 2026-12-20]: whole numbers (the base is rounded down when the
  // unit is made, see makeUnit), base + buffs, halved and rounded down by Half Stats / Half X, at least 1 for ATK and
  // SPD and 0 for DEF and RCV.
  maxHp(u: U) { return Math.max(1, wholeStat(u.base.hp + PER_LEVEL.HP * this.lv(u, "HP"), TUNE.halfStatsHp && this.has(u, "Half Stats"))); }
  atk(u: U) { return Math.max(1, wholeStat(u.base.atk + PER_LEVEL.ATK * this.lv(u, "ATK"), this.halved(u, "ATK"))); }
  /** DEF never goes below 1 [C captures 2026-12-31]. */
  def(u: U) { return Math.max(1, wholeStat(u.base.def + PER_LEVEL.DEF * this.lv(u, "DEF"), this.halved(u, "DEF"))); }
  rcv(u: U) { return Math.max(0, wholeStat(u.base.rcv + PER_LEVEL.RCV * this.lv(u, "RCV"), this.halved(u, "RCV"))); }
  /** SPD with buffs; no cap (the game shows 258, 280: user 2026-12-02). */
  spd(u: U) { return Math.max(1, wholeStat(u.base.spd + PER_LEVEL.SPD * this.lv(u, "SPD"), this.halved(u, "SPD"))); }
  private chargeNeed(u: U) { return u.special ? keyedCharge(u.special.cooldown, u.keyB) : Infinity; }
  /** A share of the unit's full bar in whole points, rounded down, as the game adds and takes charge (+100% fills it)
   *  [C game code + captures 2026-12-20: a boost / delay is int(full bar x share); every Lilith delay (level 10, 20%) in
   *  three captures fits, e.g. bars 34/32/35 -> -6/-6/-7, and a 90% arrival charge on a 25 bar gave 22]. */
  private barShare(u: U, pct: number) { return pct >= 100 ? this.chargeNeed(u) : Math.floor(this.chargeNeed(u) * pct / 100 + 1e-9); }
  private ready(u: U) { return !!u.special && u.charge >= this.chargeNeed(u) - 1e-9; }

  // -------------------------------------------------------------------------------------------------------------
  // Main loop
  // -------------------------------------------------------------------------------------------------------------
  /** Set up the battle start (abilities on, HP full, on-arrival effects); run() calls it. */
  init() {
    if (this.inited) return;
    this.inited = true;
    if (this.o.gameTime) this.cutIn("ability", undefined, "RUMBLE ABILITY ACTIVATED!", CUT[this.speed].start);
    const field = this.units.filter((u) => u.where === "field");
    for (const u of field) { this.enterInit(u); u.hp = this.maxHp(u); }
    this.startPicks();
    this.refreshAuras();
    for (const u of field) { u.hp = this.maxHp(u); this.onArrival(u); }
    this.refreshAuras();
    for (const u of this.units) u.hp = this.maxHp(u); // the bench too: with the levels that reach it now (benchLevel)
  }
  /**
   * "The unit with the highest ATK" abilities pick their unit once, before the first turn, among all 8 units of a team
   * (a bench unit too), and keep it [C game code 2026-12-31; was: among the field units, with the levels built so far].
   * The order there: the season's rules, your leader's GP ability, your picks, your abilities, then the other team the
   * same way (so its picks see your team's debuffs, and no pick sees its own team's abilities).
   */
  private startPicks() {
    const picks = (u: U) => u.abilities.filter((a) => ["highest", "lowest"].includes(String(a.e.targeting?.priority)) && (a.e.effect === "buff" || a.e.effect === "debuff") && a.e.attributes?.every((x) => LEVEL_ATTRS.has(x)));
    if (!this.units.some((u) => picks(u).length)) return;
    for (const u of this.units) {
      u.aura = {};
      for (const r of this.rulesOf(u)) if (ruleActive(r, 0, BATTLE_LENGTH)) for (const b of ruleBuffs(r)) addLv(u.aura, b.attr, b.level);
    }
    const levels = (g: U) => {
      for (const a of g.abilities) {
        if (!a.aura || (a.e.condition && !this.cond(g, a.e.condition))) continue;
        for (const t of a.pick ?? this.named(g, a.e).filter((x) => !this.excluded(g, a.e, x))) {
          for (const at of a.e.attributes ?? []) if (LEVEL_ATTRS.has(at)) addLv(t.aura, at, (a.e.effect === "buff" ? 1 : -1) * (a.e.level ?? 1));
        }
      }
    };
    for (const side of ["atk", "def"] as const) {
      if (this.leaders[side]) levels(this.leaders[side]);
      for (const u of this.sides[side]) for (const a of picks(u)) {
        const tg = a.e.targeting as unknown as Record<string, unknown>, s = tg.priority === "lowest" ? 1 : -1, stat = String(tg.stat);
        a.pick = this.named(u, a.e).filter((x) => !this.excluded(u, a.e, x))
          .sort((x, y) => s * (this.statOf(x, stat) - this.statOf(y, stat)) || plainDist(u.pos, x.pos) - plainDist(u.pos, y.pos) || this.order(x, y))
          .slice(0, (tg.count as number | undefined) ?? 8);
        a.fixed = true;
      }
      for (const u of this.sides[side]) if (u.where === "field") levels(u);
    }
    for (const u of this.units) u.aura = {};
  }
  /** For the test: a side's burst progress now. */
  burstProgress(side: Side) { return this.gp[side] ? this.gpProgress(side) : undefined; }
  private inited = false;

  run(): SimResult {
    this.init();
    let winner: Side = "def";
    let reason: "wipe" | "timeout" = "timeout";
    // On the game's 1/40 s steps: every duration is whole steps (ticks()), and the loop jumps to the next step where
    // anything can change; gauges and special charge grow by the steps skipped, as they would step by step.
    let step = 0;
    const last = Math.round(BATTLE_LENGTH / TICK);
    for (;;) {
      this.t = step * TICK;
      if (this.shieldTimed) this.expireShields();
      for (const u of this.units) if (u.abOff ? u.where === "field" && this.auraOn(u) : u.lingerUntil > 0 && !this.auraOn(u)) this.auraDirty = true;
      if (this.t >= this.nextAura - 1e-9 || this.auraDirty) { this.refreshAuras(); this.nextAura = Math.floor(this.t / AURA_REFRESH + 1e-9) * AURA_REFRESH + AURA_REFRESH; }
      this.capHp();
      if (this.t >= this.nextPulse - 1e-9) this.pulses();
      const sec = Math.floor(this.t + 1e-9);
      if (sec > this.lastSecond) { this.lastSecond = sec; this.onSecond(); }
      this.chargePoints();
      // everyone where it stands now, before anything looks for a free tile (replay frames can't change a battle)
      for (const u of this.units) if (u.where === "field" && u.t1 > u.t0) this.updatePos(u);
      this.benchArrivals();
      this.returnsFromOut();
      if (this.t >= this.nextBeat - 1e-9) {
        this.beat();
        this.nextBeat += BEAT;
        // a special picked on this beat goes off on this step (its walk up takes no battle time)
        for (const u of this.units) if (u.where === "field" && u.act?.kind === "special" && this.t >= u.act.arrive - 1e-9) this.stepSpecial(u, u.act);
      }
      this.advanceActions();
      if (this.mode === "gp") this.gpStep();
      if (this.koSinceCheck) this.rumbleOuts(); // before the frame, so no frame shows a team with nobody on the field
      if (this.o.frameInterval && this.t >= this.nextFrame - 1e-9) { this.capHp(); this.snapshot(); this.nextFrame += this.o.frameInterval; }
      const w = this.koSinceCheck ? this.wiped() : undefined;
      this.koSinceCheck = false;
      if (w) { winner = w === "def" ? "atk" : "def"; reason = "wipe"; break; }
      if (step >= last) break;
      if (this.auraDirty) this.refreshAuras(); // stats as they stand now, for the growth up to the next stop
      const next = Math.min(last, Math.max(step + 1, Math.ceil(this.nextEvent() / TICK - 1e-6)));
      this.growGauges((next - step) * TICK);
      this.growCharge((next - step) * TICK);
      step = next;
    }
    if (reason === "timeout" && this.mode === "gp") winner = this.gpTimeoutWinner();
    // the replay's last frame is the battle's last moment (the final KOs show)
    if (this.o.frameInterval && (this.frames.at(-1)?.t ?? -1) < this.t - 1e-9) { this.capHp(); this.snapshot(); }
    this.logOn && this.log("end", `${winner === "atk" ? "Your team" : "The opponent"} wins (${reason === "wipe" ? "all enemies defeated" : "time out"}) at ${this.t.toFixed(1)}s`);
    return {
      winner, reason, time: Math.min(this.t, BATTLE_LENGTH), gameTime: !!this.o.gameTime, realTime: this.t + this.wall,
      cutIns: this.cutIns, events: this.events, frames: this.frames, decisions: this.dice.log ?? [],
      unsupported: this.unsupported,
      timings: Object.fromEntries(this.units.map((u) => [u.uid, { ...u.timing }])),
      units: this.units.map((u) => ({
        uid: u.uid, unitId: u.rec.id, member: u.member, name: u.name, side: u.side, slot: Number(u.uid.slice(1)), hp: u.zeroAt !== undefined ? 0 : Math.max(0, u.hp), maxHp: this.maxHp(u),
        alive: u.where !== "dead" && u.hp > 0, damageDealt: u.dealt, damageTaken: u.taken, healingDone: u.healing,
        actions: u.actions, specials: u.specials, kos: u.kos, ...(u.zeroAt !== undefined ? { zeroAt: u.zeroAt } : {}), ...(u.koAt !== undefined ? { koAt: u.koAt } : {}), ...(u.mainBoss ? { mainBoss: true } : {}),
        ...(u.where === "bench" ? { benched: true } : {}),
      })),
      mode: this.mode,
      ...(this.mode === "assault" ? { assault: this.assaultOutcome() } : {}),
      ...(this.mode === "gp" ? { gp: Object.fromEntries(Object.entries(this.gp).map(([s, g]) => [s, { ...g!.res, trace: this.gpTraceEnd(g!) }])) } : {}),
    };
  }

  /**
   * Grand Party's win rule (the game's data, every season: "Have the most standing teammates after the time limit of
   * 100 s"): at the time limit the team with more units not KO'd wins (field, bench and Forced Out count). A tie goes to
   * the defending team, as in Pirate Rumble [ASSUMED].
   */
  private gpTimeoutWinner(): Side {
    const standing = (s: Side) => this.sides[s].filter((u) => u.where !== "dead").length;
    return standing("atk") > standing("def") ? "atk" : "def";
  }

  /**
   * The HP level a waiting bench unit has: the rules and the abilities of the units on the field reach the bench too
   * (the levels under the bench portraits; user's Lv 10 videos, 2026-12-30). Its own ability isn't on.
   */
  private benchLevel(u: U, givers: U[]): number {
    const src = u.auraSrc; // (only while frames are recorded)
    const was = u.where;
    let l = 0;
    u.where = "field"; // to be found by targetsOf
    for (const r of this.rulesOf(u)) if (ruleActive(r, this.t, BATTLE_LENGTH)) for (const b of ruleBuffs(r)) if (b.attr === "HP") { l += b.level; src?.push({ attr: "HP", level: b.level, kind: "rule", label: ruleLabel(r, b) }); }
    for (const g of givers) if (g !== u) for (const a of g.abilities) {
      if (!a.aura || !a.holds || a.cut?.has("HP") || a.e.targeting?.count || !a.e.attributes?.includes("HP") || !this.named(g, a.e).includes(u)) continue;
      const hp = u.hp;
      if (hp <= 0) u.hp = 1;
      if (this.targetsOf(g, a.e, undefined, undefined).includes(u)) {
        const lv = e0(a.e) * (a.e.level ?? 1);
        l += lv;
        src?.push({ attr: "HP", level: lv, kind: "ability", from: g, label: `${g.uid} ${g.name}: ${g.where === "leader" ? "leader's GP ability" : "ability"}${a.e.condition ? ` (${shortCond(a.e.condition)})` : ""}` });
      }
      u.hp = hp;
    }
    u.where = was;
    return l;
  }

  /** Assault Rumble: the score's parts (src/engine/assault.ts). */
  private assaultOutcome() {
    const bosses = this.sides.def;
    let life = 0;
    for (const u of this.sides.atk) life += u.where === "dead" ? 0 : Math.max(0, Math.floor(u.hp));
    return {
      // all damage at the max level; below it only down to 0 HP (user's Lv 4 Blackbeard: 46,065 for 42,658 HP + heals)
      damage: bosses.reduce((s, u) => s + (u.scoreDmg ?? 0), 0),
      life: lifeScore(life, this.o.assault?.immortal !== false),
      defeated: bosses.length > 0 && bosses.every((u) => u.zeroAt !== undefined || u.where === "dead"),
      // when the first boss broke (the defeat bonus goes by it: src/engine/assault.ts defeatBonus)
      ...(() => { const ts = bosses.map((u) => u.zeroAt ?? u.koAt).filter((t): t is number => t !== undefined); return ts.length ? { firstBreakAt: Math.min(...ts) } : {}; })(),
    };
  }

  // -------------------------------------------------------------------------------------------------------------
  // Grand Party bursts
  // -------------------------------------------------------------------------------------------------------------
  /** The tally a side's burst gauge reads now (the battle clock for time conditions). */
  private gpValue(side: Side): number {
    const g = this.gp[side]!;
    const k = burstProgressKey(g.cond, side);
    if (!k) return 0;
    if (k === "time") return this.t;
    return this.tally[k.side][k.key];
  }
  /** Progress toward the next burst: carried-in charge + what happened since the gauge last emptied. */
  private gpProgress(side: Side): number {
    const g = this.gp[side]!;
    return g.base + this.gpValue(side) - g.mark;
  }
  private gpTraceEnd(g: NonNullable<Battle["gp"]["atk"]>): [number, number][] {
    const tr = [...g.res.trace];
    const side = g.L.side;
    // the gauge keeps counting past full (user, 2026-11-30)
    const p = this.gpProgress(side);
    if (!tr.length || tr[tr.length - 1]![0] < this.t) tr.push([this.t, p]);
    return tr;
  }

  /**
   * Each step: note the gauges (past full too: they keep counting until a launch, user 2026-11-30), launch bursts that
   * are due: when full ("ready"; "after": when full and not before its time), or at a pin's time whether full or not
   * [user 2026-11-30]. A launch empties the gauge
   * (charge past 100% is lost). When both sides launch at the same moment (both full at the start, or both waiting
   * for a special to end), the opponent's goes first (user 2026-12-01).
   */
  private gpStep() {
    for (const side of ["def", "atk"] as const) {
      const g = this.gp[side];
      if (!g) continue;
      const p = this.gpProgress(side);
      const tr = g.res.trace;
      const last = tr[tr.length - 1];
      if (!last || Math.abs(last[1] - p) > 1e-9 && (g.cond?.type !== "time" || this.t - last[0] >= 1 - 1e-9 || (p >= g.need && last[1] < g.need))) tr.push([this.t, p]);
      const full = p >= g.need - 1e-9;
      if (full && !g.readyNoted && g.uses > 0) {
        g.readyNoted = true;
        g.res.readyAt.push(this.t);
        this.logOn && this.log("effect", `${side === "atk" ? "Your" : "The opponent's"} GP burst is ready (${g.L.name})`, g.L);
      }
      const gameDue = g.launch.mode === "game" && this.gameLaunch(side, g, g.launch, full);
      if (g.uses <= 0 || !g.burst) continue;
      // a pin launches at its time, full or not: the charge is only information for the user [user 2026-11-30]
      const due = full && (g.launch.mode === "ready" || (g.launch.mode === "game" && gameDue) || (g.launch.mode === "after" && this.t >= g.launch.at - 1e-9));
      if (due || (g.launch.mode === "times" && !!g.times.length && g.times[0]! <= this.t + 1e-9)) {
        if (g.launch.mode === "times") g.times.shift();
        this.fireBurst(side, full);
      }
    }
  }

  /**
   * Whether the game's own opponent launches now (GpLaunch "game"). It looks at each step: the KOs since its last look
   * count, so one that fills the gauge can also be the one that launches it.
   */
  private gameLaunch(side: Side, g: NonNullable<Battle["gp"]["atk"]>, l: Extract<GpLaunch, { mode: "game" }>, full: boolean): boolean {
    const foeKos = this.teamKos[side], ownKos = this.teamKos[other(side)];
    const [foe0, own0] = g.seen ?? [0, 0];
    g.seen = [foeKos, ownKos];
    if (!full) { g.wasFull = false; return false; }
    const first = !g.wasFull;
    g.wasFull = true;
    const ahead = l.ahead ?? 0, [foeKo, ownKo, leading] = l.rates ?? this.o.gp?.season?.launchRates ?? GAME_LAUNCH_RATES;
    if (first && (l.no ?? 0) >= 2) return true;
    if (!first && foeKos === foe0 && ownKos === own0) return false;
    if (ahead < 0) return true;
    const pct = ahead === 0 ? (foeKos !== foe0 ? foeKo : ownKos !== own0 ? ownKo : 0) : ownKos !== own0 ? leading : 0;
    return pct > 0 && this.dice.chance("special", g.L.key, g.L.uid, "gp launch", pct / 100, foeKos, ownKos);
  }

  /** A GP burst goes off: the leader's burst effects, aimed like a special's (no range); the gauge empties. */
  private fireBurst(side: Side, full: boolean) {
    const g = this.gp[side]!;
    const L = g.L;
    g.uses--;
    g.res.launches.push({ t: this.t, full });
    // a time condition reads the battle clock: still full, the next use is ready at once
    if (!g.res.byClock) {
      g.mark = this.gpValue(side);
      g.base = 0;
      g.readyNoted = false;
      g.res.trace.push([this.t, 0]);
    }
    const use = g.res.launches.length;
    const effects = g.burst!.effects;
    const ev = this.logOn ? this.log("burst", `${side === "atk" ? "Your" : "The opponent's"} leader ${L.name} launches the GP burst${full ? "" : " (gauge not full)"}`, L) : undefined;
    if (this.o.gameTime) {
      const c = CUT[this.speed];
      this.cutIn("burst", L.uid, `${L.name}: GP burst`, c.intro + Math.max(1, effects.length) * c.part + c.outro);
    }
    this.fireParts(L, effects, use, undefined, ev, false);
  }

  private get speed() { return this.o.gameSpeed ?? "normal"; }

  private wiped(): Side | undefined {
    // a team loses when nobody is left on the field or bench (Forced Out units are rumbled out first: rumbleOuts)
    for (const s of ["def", "atk"] as const) if (!this.sides[s].some((u) => u.where === "field" || u.where === "bench")) return s;
    return undefined;
  }

  /**
   * The game's emergency rule (user, 2026-11-13): when a team has no unit on the field and at least one Forced Out,
   * all its Forced Out units are KO'd at once ("rumbled out"); the bench then comes in for each vacated tile as after
   * any KO, and a team with no bench has lost. "No unit on the field" counts a KO'd unit whose bench replacement is
   * still on its way as not on the field [interpretation]. Only as many go as units can come in for them; all of them
   * when the bench is empty [C game code 2026-12-30; was: always all].
   */
  private rumbleOuts() {
    for (const s of ["atk", "def"] as const) {
      const team = this.sides[s];
      if (team.some((u) => u.where === "field") || !team.some((u) => u.where === "out")) continue;
      const bench = team.filter((u) => u.where === "bench").length, coming = this.pendingBench.filter((p) => p.side === s).length;
      const outs = team.filter((u) => u.where === "out").slice(0, bench ? Math.max(0, bench - coming) : undefined);
      if (!outs.length) continue;
      this.logOn && this.log("effect", `${s === "atk" ? "Your team" : "The opponent"} has no unit left on the field: ${outs.map((u) => u.uid).join(", ")} (Forced Out) ${outs.length > 1 ? "are" : "is"} rumbled out`);
      for (const u of outs) this.ko(u);
    }
  }

  /** When the next regeneration or heal over time tick is due. */
  private nextPulse = Infinity;
  /**
   * Regeneration and heal over time [C game code 2026-12-30]: each entry has its own clock, from when the unit came onto
   * the field or the effect was given, and ticks after every full interval, the one at its very end included.
   * Regeneration checks its condition only at a tick; heal over time goes on while Forced Out.
   */
  private pulses() {
    let next = Infinity;
    for (const u of this.units) {
      if (u.hp <= 0 || (u.where !== "field" && u.where !== "out")) continue;
      for (const r of u.regen) {
        if (this.t >= r.next - 1e-9) {
          r.next += r.every;
          if (u.where === "field" && (!r.condition || this.cond(u, r.condition))) this.heal(u, u, r.amount, "regeneration");
        }
        if (r.next < next) next = r.next;
      }
      for (const s of u.statuses) if (s.name === "HoT") {
        if (this.t >= (s.level ?? 0) - 1e-9 && (s.level ?? 0) <= s.end + 1e-9) {
          s.level = (s.level ?? 0) + (s.pct ?? 1);
          this.heal(s.owner ?? u, u, s.amount ?? 0, "heal over time");
        }
        if (s.level! <= s.end + 1e-9 && s.level! < next) next = s.level!;
      }
    }
    this.nextPulse = next;
  }

  /** Whole seconds of battle time. */
  private onSecond() {
    // tidy expired entries now and then
    if (this.lastSecond % 5 === 0) for (const u of this.units) {
      u.mods = u.mods.filter((m) => m.end > this.t + 1e-9);
      u.statuses = u.statuses.filter((s) => s.end > this.t + 1e-9);
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Turn order (section 4)
  // -------------------------------------------------------------------------------------------------------------
  free(u: U): boolean {
    return u.where === "field" && u.hp > 0 && u.phase === "idle" && this.t >= u.freeAt - 1e-9 && u.attackedBy === 0
      && !this.has(u, "Action Bind") && this.t >= u.knockUntil - 1e-9 && this.t >= u.downUntil - 1e-9 && !u.lastStand;
  }
  /** Gauge points a second: the unit's SPD as it stands, buffs included [C game code + captures 2026-12-20: the game adds
   *  SPD x 0.2 every 1/40 s step, i.e. 8 x SPD a second; only the ratio between units matters, so the simulator counts
   *  SPD a second. Was the video fit 100 + 0.86 x (SPD - 100): within ~1 point of win rate on the test matchups]. */
  private rate(u: U) {
    return Math.max(0, Math.min(QUEUE.rateCap, this.spd(u)));
  }

  /** Special charge speed: points a second (Special CT levels) [C value, A shape]. */
  /** Special charge speed [C game code 2026-12-20]: with v = the unit's net Special CT effect in percent, 1 + v/100
   *  when faster, 1 / (1 + |v|/100) when slower (v capped at +-1000). */
  private chargeRate(u: U) {
    const v = Math.max(-1000, Math.min(1000, TUNE.ctPerLevel * 100 * this.lv(u, "Special CT")));
    return v >= 0 ? 1 + v / 100 : 1 / (1 + -v / 100);
  }
  /** Units whose special bar runs: on the field or Forced Out, full or not (a full bar just stays full)
   *  [C game code 2026-12-20; Jack: Forced Out and bound units keep charging]. */
  private charging(u: U) { return (u.where === "field" || u.where === "out") && !!u.special && u.hp > 0; }
  /** The bar's step counter [C game code 2026-12-20]: each step adds the rate it last read; at 40 the counter goes back to
   *  0 (the overflow is lost), the bar gains a point and the rate is read again. `chargeProg` is
   *  the steps since the last point (stepsPerPoint). */
  private growCharge(dt: number) {
    const n = Math.round(dt / TICK);
    if (n <= 0) return;
    for (const u of this.units) if (this.charging(u)) { u.chargeFull ??= stepsPerPoint(this.chargeRate(u)); u.chargeProg += n; }
  }
  /** Charge points reached by now. */
  private chargePoints() {
    for (const u of this.units) {
      if (u.chargeFull === undefined || u.chargeProg < u.chargeFull) continue;
      u.chargeProg = 0;
      u.chargeFull = stepsPerPoint(this.chargeRate(u));
      if (u.special) u.charge = Math.min(this.chargeNeed(u), u.charge + 1);
    }
  }
  /** Steps until the unit's next charge point. */
  private chargeSteps(u: U) { return Math.max(1, (u.chargeFull ??= stepsPerPoint(this.chargeRate(u))) - u.chargeProg); }

  private growGauges(dt: number) {
    for (const u of this.units) {
      if (u.extra ? !this.placesGrow(u) : !this.free(u)) continue;
      const g = this.rate(u) * dt;
      u.gauge = snap(u.gauge + g);
      if (u.extra) for (let k = 0; k < u.extra.length; k++) u.extra[k] = snap(u.extra[k]! + g);
    }
  }
  /**
   * A main boss's places keep filling while it acts, is under attack or flies back from a knock-back: in the videos its
   * places stay in the NEXT column (often on top) while it attacks, and it starts a turn at about every beat it is free
   * [M 2026-11-24; the knock-back C game code 2026-12-30]. They stop while it is Action Bound or waits on a death special.
   */
  private placesGrow(u: U) {
    return u.where === "field" && u.hp > 0 && !u.lastStand && !this.has(u, "Action Bind");
  }
  private gaugeOf(e: QE) { return e.k === 0 ? e.u.gauge : e.u.extra![e.k - 1]!; }
  /** Every NEXT place of the units. */
  private places(units: U[]): QE[] { const out: QE[] = []; for (const u of units) for (const e of u.qe) out.push(e); return out; }

  /** Earliest time after now at which anything can change: phases, statuses, buffs, beats, seconds, entries. */
  private nextEvent(): number {
    const t = this.t + 1e-9;
    let n = Math.min(this.nextBeat, this.nextAura, this.lastSecond + 1, Math.max(this.nextPulse, this.t));
    if (this.o.frameInterval) n = Math.min(n, this.nextFrame);
    for (const p of this.pendingBench) if (p.t < n) n = p.t;
    const at = (x: number) => { if (x > t && x < n) n = x; };
    for (const g of Object.values(this.gp)) { if (g!.times.length && g!.uses > 0) at(g!.times[0]!); if (g!.cond?.type === "time") at(g!.mark + g!.need - g!.base); }
    for (const u of this.units) {
      if (u.lingerUntil > t) at(u.lingerUntil);
      if (u.where === "out") { at(u.outUntil); if (this.charging(u)) at(this.t + this.chargeSteps(u) * TICK); continue; }
      if (u.where !== "field") continue;
      at(u.t1); at(u.freeAt); at(u.knockUntil); at(u.downUntil); if (u.knockCell) at(u.knockCell.t);
      if (this.charging(u)) at(this.t + this.chargeSteps(u) * TICK);
      const a = u.act;
      if (a) { at(a.arrive); if (a.begun === undefined) at(a.go + 2 * TICK); if (!a.hit) at(a.hitAt); at(a.leaveAt); }
      // (at() inlined for the two longest lists: perf 2026-12-22, the same comparisons)
      for (const m of u.mods) { const x = m.end; if (x > t && x < n) n = x; }
      for (const st of u.statuses) { const x = st.end; if (x > t && x < n) n = x; }
    }
    return n;
  }

  private order = (a: U, b: U) => (a.side === b.side ? a.slot - b.slot : a.side === "atk" ? -1 : 1);
  /** The queue's tie rule: the battle's first pick by raw SPD (key included, no buffs), later by SPD with buffs read
   *  at the previous beat; then your team first, lower slot. */
  private tied = (a: U, b: U) => this.tieOf(b) - this.tieOf(a) || this.order(a, b);
  private tieOf(u: U) { return this.beats === 0 ? u.base.spd : this.tieSpd.get(u) ?? this.spd(u); }
  /** Units waiting on their death special that haven't set off yet, in the queue's tie order (first = next to go). */
  private waiting(): U[] { return this.units.filter((u) => u.lastStand && u.where === "field" && !u.act).sort(this.tied); }

  private beat() {
    // Action Bind: a bound unit is off the NEXT queue until the first beat where it is no longer bound [user 2026-11-18]
    for (const u of this.units) u.boundAtBeat = this.has(u, "Action Bind");
    // a team already has no unit left (field, bench or Forced Out): the battle ends at this tick's wipe check, no turn
    if (this.koSinceCheck && (["atk", "def"] as const).some((s) => !this.sides[s].some((u) => u.where === "field" || u.where === "bench" || u.where === "out"))) return;
    // Ties (equal gauges): the very first pick by raw SPD (key included, no buffs); later by SPD with buffs
    // [user 2026-11-11]; then your team first, lower slot.
    // The tie SPD is read at the previous beat [LIKELY, run 9: Shanks goes 2nd although Imu's bind at 0 s has
    // lowered his SPD]: the order for the next beat is settled before the effects of this beat's action land.
    const tied = this.tied;
    // 1. units waiting on their death special (On Death): locked at the top, tied there, so in the queue's tie order
    //    [user 2026-11-17]. The first one goes and is this beat's only turn.
    const stands = this.waiting();
    if (stands.length) { this.deathTurn(stands[0]!); return; }
    const free = this.places(this.units.filter((u) => this.free(u)));
    // 2. Haste, 3. the gauge, then the tie rule (a main boss's places: in their order). The very first pick was settled
    //    while every gauge was still 0, so it goes by the tie rule alone [C captures 2026-12-30]
    const opening = this.beats === 0;
    free.sort((a, b) => (a.u.haste || b.u.haste) && a.u !== b.u ? this.hasteFirst(a.u, b.u) : (0
      || !opening && Math.abs(this.gaugeOf(b) - this.gaugeOf(a)) > 1e-6 ? this.gaugeOf(b) - this.gaugeOf(a) : a.u === b.u ? a.k - b.k : tied(a.u, b.u)));
    this.beats++;
    for (const u of this.units) this.tieSpd.set(u, this.spd(u));
    if (QUEUE.pick === "projList") {
      const listed = this.lockedList.filter((x) => free.includes(x));
      free.splice(0, free.length, ...listed, ...free.filter((x) => !listed.includes(x)));
    }
    // Only the first in line is asked. If it can't do anything it keeps its gauge, forgets its target, and nobody else
    // goes on this beat [C game code 2026-12-30; was: the next ones were tried].
    const e = free[0];
    if (e) {
      const own = e.u.gauge;
      if (!this.startAction(e.u)) e.u.last = undefined;
      // one of a main boss's extra places: that place starts over, the others keep their gauge
      else if (e.k > 0) { e.u.extra![e.k - 1] = 0; e.u.gauge = own; }
    }
    if (QUEUE.pick !== "projList" || !e) return; // (nobody could go: the list stays as it is)
    this.relist();
    const next = this.nextColumn().find((x) => this.free(x));
    if (next) this.logOn && this.log("wait", `next up: ${next.uid} (NEXT: ${this.nextColumn().slice(0, 5).map((x) => `${x.uid} ${Math.round(x.gauge + this.rate(x))}`).join(", ")})`);
  }
  private lockedList: QE[] = [];
  /** The turn list is sorted after each turn, and again when a unit comes in (bench, Switch, back from Forced Out), gets
   *  Haste or is up for its death special [C game code + captures 2026-12-31: 12 entries]. */
  private relist() { if (QUEUE.pick === "projList" && this.beats) this.lockedList = this.projectedOrder(); }
  /** Hasted units first; of two, the one hasted first (a second Haste moves it back), your team on a tie [C game code 2026-12-30]. */
  private hasteFirst(a: U, b: U) {
    return a.haste !== b.haste ? (a.haste ? -1 : 1) : Math.abs(a.hasteAt - b.hasteAt) > 1e-9 ? a.hasteAt - b.hasteAt : this.order(a, b);
  }

  /** In the NEXT column: on the field, not acting (a main boss: its places stay there while it acts), not bound. */
  private inColumn(u: U) {
    return u.where === "field" && u.hp > 0 && !u.lastStand && (!!u.mainBoss || (!u.act && u.phase === "idle")) && !this.queueHidden(u);
  }
  /** The places in order of gauge + `ahead` s of growth (only for gauges that `grow`). */
  private columnOrder(grow: (u: U) => boolean, ahead: number): QE[] {
    // each place's projected gauge worked out once, not on every comparison (perf 2026-12-22: the same numbers, so the
    // same order)
    const list = this.places(this.units.filter((u) => this.inColumn(u)));
    const projOf = new Map<QE, number>();
    for (const e of list) projOf.set(e, this.gaugeOf(e) + (grow(e.u) ? this.rate(e.u) * ahead : 0));
    return list.sort((a, b) => ((a.u.haste || b.u.haste) && a.u !== b.u ? this.hasteFirst(a.u, b.u) : projOf.get(b)! - projOf.get(a)! || (a.u === b.u ? a.k - b.k : this.order(a.u, b.u))));
  }
  private projectedOrder(): QE[] {
    // (an Action Bound unit keeps its gauge: it stops growing while bound, free() is false; it is off the list until a
    // beat finds it unbound, then back in its place [user 2026-11-18])
    return this.columnOrder((u) => (u.extra ? this.placesGrow(u) : this.free(u)), QUEUE.horizon);
  }
  /** Off the NEXT queue: Action Bound now, or bound at the last beat (it shows again from the first beat it's free). */
  private queueHidden(u: U): boolean { return !!u.boundAtBeat || this.has(u, "Action Bind"); }
  /** The NEXT column: units waiting on their death special first (until they set off), in the queue's tie order [user
   *  2026-11-17]; then units on the field not acting (being attacked included), by gauge + 1 s of own growth [M]. */
  nextColumn(): U[] {
    return [...this.waiting(), ...this.columnOrder(() => true, QUEUE.nextHorizon).map((e) => e.u)];
  }

  /** `death`: a death special's target (deathTurn): the unit goes up to it and fires, as for any special. */
  private startAction(u: U, death?: U): boolean {
    const confused = !death && this.has(u, "Confusion");
    const step = u.pattern[u.patIdx % u.pattern.length]!;
    let kind: Action["kind"] = "attack";
    let type: Action["type"] = "Normal";
    let target: U | undefined;
    let heal: Action["heal"];
    let range: number | undefined;
    /** The enemy it remembers is right next to it, or is the Provoker: it attacks from its own tile. */
    let dash = false;
    if (death) {
      kind = "special";
      target = death;
    } else if (confused && this.ready(u) && !this.has(u, "Special Bind")) {
      // (under Special Bind a full bar can't fire, so it counts as not full: the unit attacks and keeps the bar [user])
      this.confusedStep(u, true);
      return true;
    } else if (this.ready(u) && !this.has(u, "Special Bind") && this.specialUsable(u) && (target = this.specialTarget(u))) {
      kind = "special";
    } else {
      type = step.action === "attack" ? step.type : "Normal";
      if (step.action === "heal") {
        // the teammate missing the most HP, under attack or not; nobody hurt it can heal: a Normal attack instead, and the
        // pattern moves on [C game code + captures 2026-12-30]. Confused: an enemy instead [C game code 2026-12-31]
        target = this.toHeal(u, step, confused);
        if (target) { kind = "heal"; heal = step; u.last = undefined; }
      } else if (step.range && !confused) {
        // An Assault Rumble boss's range attack [C user 2026-11-24, Akainu]: the hit lands on every enemy within range of
        // it, with no Damage over Time or Paralysis check, and it walks back; same timings as a normal attack. It goes to
        // the tile in front of the front-most enemy, busy or not [L game code 2026-12-30: how skill-like attacks pick].
        range = TUNE.bossRange[step.range];
        target = this.frontMost(other(u.side))[0];
        if (!target) return false;
      }
      if (!target) {
        const pick = this.chooseTarget(u, confused);
        // the last one standing, Confused: it steps back one tile and its turn is used up [C game code 2026-12-31]
        if (!pick && confused && !this.sides[u.side].some((m) => m !== u && m.hp > 0 && (m.where === "field" || m.where === "out"))) { this.confusedStep(u, false); return true; }
        if (!pick) return false;
        target = pick.target;
        dash = pick.dash;
        if (confused) kind = "confused";
      }
    }
    // Paralysis: a 70% chance to lose the attack, a Confused one too: it walks up, stands there for
    // TUNE.paralyzeStand without hitting and walks home; a heal is lost the same way [C game code +
    // captures 2026-12-30; was: attacks always lost, heals never]. A full special and a boss's range attack still go ahead.
    const lost = kind !== "special" && range === undefined && this.has(u, "Paralysis")
      && this.dice.chance("dice", u.key, u.uid, "paralyzed", TUNE.paralyzeChance, u.actions + 1);
    // Where to stand
    const attackSide = kind === "confused" ? other(u.side) : u.side;
    const melee = kind === "confused" || (kind === "attack" && range === undefined);
    const cell = dash ? u.cell
      : kind === "special" ? this.specialTile(u, target) ?? nearestCell(u.pos)
      : kind === "heal" ? (target === u ? u.cell : this.tileFrom(target.cell, HEAL_TILES[u.side], u) ?? u.cell)
      : range !== undefined ? this.tileFrom(target.cell, HEAL_TILES[u.side], u) ?? u.cell
      : this.attackTile(u, target, attackSide);
    // The pick only decides the tile it goes to: it attacks the first enemy it can next to that tile, now and then not the
    // one it picked, which it still remembers [C game code + captures 2026-12-31]
    if (melee && !dash) target = this.nextTo(u, cell, kind === "confused" ? u.side : other(u.side)) ?? target;
    const tile = melee ? this.attackSpot(u, target, attackSide) : target === u && kind === "heal" ? { ...u.pos } : cellPos(cell);
    u.gauge = 0;
    u.haste = false;
    u.actions++;
    const n = ++this.attackN;
    // The action has started at the pick: the unit is busy, its target already locked (attackedBy) [C captures].
    // At the target it first waits: TUNE.dotWait with Damage over Time (whose tick it takes on arrival; a heal has neither), and
    // TUNE.fullExtra before a Full attack; the attack itself is timed like a Normal one [C game code + captures 2026-12-30].
    const dot = melee && this.dotLevel(u) > 0;
    const wait = (dot ? TUNE.dotWait : 0) + (type === "Full" && kind !== "special" && kind !== "heal" && !lost ? ticks(TUNE.fullExtra) : 0);
    // A special stops the battle clock from its pick: the walk up and the special itself take no battle time; the
    // clock runs again as the caster heads back [C game code + captures 2026-12-20, Jack 2026-12-20]
    const start = this.t;
    // (no free tile around the target: it attacks from where it stands, but heads home as if from that tile [C game code +
    // captures 2026-12-31])
    const way = dash || (kind === "heal" && target === u) || (melee && this.standsOn(cell)) ? [] : this.walk(u, cell);
    let steps = way.reduce((n, l) => n + l.n, 0);
    const walked = steps;
    // (the measured timings below already hold one step for each of the two short last moves)
    if (melee) { const n = moveSteps(way.at(-1)?.p ?? u.pos, tile); way.push({ p: tile, n }); steps += n - 2; } else if (steps) steps--;
    const arrive = kind === "special" ? start : start + steps * TICK;
    const go = arrive + wait; // the action proper starts after the waits
    const act: Action = {
      kind, target, type, heal, tile, cell, n, hit: false, arrive, go,
      // the damage lands one step after the attack's first hit frame; it heads home two steps after its last frame
      hitAt: lost ? Infinity : kind === "special" ? arrive : kind === "heal" ? go + TUNE.healHit : go + ticks(u.timing.windup) + TICK,
      leaveAt: kind === "special" ? arrive : kind === "heal" ? go + (lost ? TUNE.paralyzeStand - TICK : TUNE.healStay) : go + (lost ? TUNE.paralyzeStand : ticks(u.timing.stay)) + 2 * TICK,
      ...(dot ? { dotDue: true, dotEnd: arrive + TUNE.dotWait } : {}),
      ...(death ? { death: true } : {}),
      ...(range !== undefined ? { range } : {}),
      // only a regular attack that isn't lost takes hold of its target
      ...(lost ? { lost: true } : {}),
      ...(lost || kind === "special" ? { released: true } : {}),
      // Counter is checked as the attack starts [C game code 2026-12-30]
      ...(melee && !lost && this.status(target, "Counter") ? { counter: this.status(target, "Counter")!.amount ?? 1 } : {}),
    };
    u.act = act;
    if (!u.mainBoss) u.attackedBy = 0;
    u.phase = "toAttack";
    // the tile it will go home to is its own from now on (after something done for a teammate it stays there)
    u.cell = { ...cell };
    if (!dash && kind !== "special" ? kind !== "heal" || target.side !== u.side : kind === "special" && target.side !== u.side && !death) u.cell = this.homeTile(u, cell);
    this.moveTo(u, tile, start, arrive);
    if (arrive > start && way.length > 1) { let n = 0; u.legs = way.map((l) => ({ p: l.p, t: Math.min(arrive, start + (n += l.n) * TICK) })); u.legs[u.legs.length - 1]!.t = arrive; }
    if (kind !== "heal" && !act.released) target.attackedBy++;
    if (lost) this.logOn && this.log("paralyzed", `${u.uid} ${u.name} is paralyzed: no ${kind === "heal" ? "heal" : "attack"}`, u);
    if (kind !== "special") u.patIdx++;
    this.logOn && this.log("action", `${u.uid} ${u.name}: ${death ? "death special" : kind === "special" ? "special" : kind === "heal" ? `heal (${heal!.area} lv${heal!.level})` : `${range !== undefined && step.action === "attack" ? `${step.range} Range ` : ""}${type} attack${kind === "confused" ? " (Confused)" : ""}`} -> ${target.uid} ${target.name}`, u, target);
    if (kind === "special") this.runOn(u, walked);
    return true;
  }

  /** The tiles units stand on; `bodies`: a KO'd unit's too while its slot is empty [C game code 2026-12-31]. */
  private takenMap(bodies: boolean, self?: U): Uint8Array {
    const m = new Uint8Array(COLS * ROWS);
    for (const o of this.units) if (o !== self && (o.where === "field" || (bodies && o.body)) && inField(o.cell)) m[cellKey(o.cell)] = 1;
    return m;
  }
  private standsOn(c: Cell, self?: U): U | undefined {
    return this.units.find((o) => o !== self && o.where === "field" && o.cell.i === c.i && o.cell.j === c.j);
  }
  /** The first tile without a unit among those given as steps on the grid from `c` (its own is free to `self`). */
  private tileFrom(c: Cell, steps: Steps, self?: U): Cell | undefined {
    for (const [di, dj] of steps) {
      const n = { i: c.i + di, j: c.j + dj };
      if (inField(n) && !this.standsOn(n, self)) return n;
    }
    return undefined;
  }
  /** Where a regular attack is made from (most units keep two columns away: field.ts keepsAway); none free: the first on the field. */
  private attackTile(u: U, target: U, side: Side): Cell {
    const k = keepsAway(u.rec.id) === 2 ? 2 : 1;
    const steps = ATTACK_TILES[side].map(([di, dj]) => [di * k, dj] as const);
    return this.tileFrom(target.cell, steps) ?? steps.map(([di, dj]) => ({ i: target.cell.i + di, j: target.cell.j + dj })).find(inField) ?? { ...u.cell };
  }
  /**
   * The way to a tile, as straight moves with their steps [C game code 2026-12-31; captures: 405 of 411 walks within 1
   * step]: tile by tile (field.ts route), a tile someone stands on left out, then the tile itself once more.
   */
  private walk(u: U, to: Cell): { p: Vec; n: number }[] {
    const foes = this.sides[other(u.side)].filter((e) => this.onField(e)).map((e) => e.cell.i);
    const line = u.side === "atk" ? Math.min(COLS, ...foes) : Math.max(1, ...foes);
    const out: { p: Vec; n: number }[] = [];
    let p = u.pos;
    const go = (c: Cell) => { const q = cellPos(c); out.push({ p: q, n: moveSteps(p, q) }); p = q; };
    for (const c of route(u.cell, to, u.side, line, this.takenMap(true))) if (!this.standsOn(c, u)) go(c);
    go(to);
    return out;
  }
  /**
   * From the pick of a special until it goes off, its user walks up: moves, knock-backs, the clock, statuses and gauges
   * stand still, but attacks and heals already under way at their target go on [C game code + captures 2026-12-31].
   */
  private runOn(u: U, steps: number) {
    const dt = steps * TICK, now = this.t + 1e-9;
    const on = this.units.filter((o) => o !== u && o.where === "field" && o.act && o.act.kind !== "special" && o.act.arrive <= now);
    for (const o of on) { const a = o.act!; a.arrive -= dt; a.go -= dt; a.hitAt -= dt; a.leaveAt -= dt; if (a.dotEnd !== undefined) a.dotEnd -= dt; }
    for (const p of this.pendingBench) p.t = Math.max(this.t, p.t - dt);
    for (const o of this.units) if (o.lingerUntil > this.t) o.lingerUntil = Math.max(this.t, o.lingerUntil - dt);
    const due = (o: U) => (o.where === "field" && o.act ? (o.act.hit ? o.act.leaveAt : Math.min(o.act.hitAt, o.act.leaveAt)) : Infinity);
    for (let k = 0; k < 40; k++) {
      let next: U | undefined;
      for (const o of on) if (due(o) <= now && (!next || due(o) < due(next) - 1e-9)) next = o;
      if (!next) return;
      this.stepAction(next, next.act!);
    }
  }

  /** Enemies on the field within a damage range (range units) of the unit, nearest first. */
  private enemiesWithin(u: U, r: number): U[] {
    return this.sides[other(u.side)].filter((e) => this.onField(e) && inRadius(u.pos, e.pos, r, HIT_REACH))
      .sort((a, b) => rangeDist(u.pos, a.pos) - rangeDist(u.pos, b.pos) || this.order(a, b));
  }

  private moveTo(u: U, to: Vec, t0: number, t1: number) {
    u.from = { ...u.pos };
    u.to = { ...to };
    u.t0 = t0;
    u.t1 = Math.max(t0, t1);
    u.legs = undefined;
  }
  private updatePos(u: U) {
    if (u.t1 <= u.t0 || this.t >= u.t1 - 1e-9) { u.pos.x = u.to.x; u.pos.y = u.to.y; return; }
    if (this.t <= u.t0) return;
    let a = u.from, b = u.to, t0 = u.t0, t1 = u.t1;
    if (u.legs) for (const l of u.legs) { b = l.p; t1 = l.t; if (this.t < t1) break; a = b; t0 = t1; }
    const f = t1 > t0 ? Math.min(1, (this.t - t0) / (t1 - t0)) : 1;
    u.pos.x = a.x + (b.x - a.x) * f;
    u.pos.y = a.y + (b.y - a.y) * f;
  }

  /** A special turn: it fires on "arriving", which is the moment it was picked (the clock is stopped through the walk up
   *  and the special), then walks back. */
  private stepSpecial(u: U, a: Action) {
    if (this.t >= a.arrive - 1e-9) {
      this.updatePos(u); // at the tile it fires from (the walk up took no battle time)
      this.release(u);
      if (a.death) { this.deathFires(u, a.target); return; }
      const isSuper = this.superReady(u);
      this.fireSpecial(u, a.target, isSuper);
      // walks home as after an attack; from a teammate's side it doesn't: it stays there [C game code 2026-12-31]
      if (u.where !== "field") return;
      // (nor when its own special binds it)
      if (a.target.side !== u.side && !this.has(u, "Action Bind")) this.goHome(u);
      else this.stay(u);
    }
  }

  private advanceActions() {
    for (const u of this.units) {
      if (u.where !== "field") continue;
      this.updatePos(u);
      if (u.knockCell && this.t >= u.knockCell.t - 1e-9) { u.cell = u.knockCell.c; u.knockCell = undefined; }
      // the end of a knock-back: its gauge starts over, and its tile is the one it came down on [C game code + captures 2026-12-31]
      if (u.knockUntil > 0 && this.t >= u.knockUntil - 1e-9) {
        u.knockUntil = 0;
        if (!u.lastStand) u.gauge = 0;
        u.cell = nearestCell(u.pos);
      }
      const a = u.act;
      if (!a) {
        if (u.phase === "back" && this.t >= u.t1 - 1e-9) { u.phase = "idle"; u.freeAt = this.t + ticks(TUNE.homeSettle); }
        continue;
      }
      if (a.kind === "special") { this.stepSpecial(u, a); continue; }
      this.stepAction(u, a);
    }
  }
  private stepAction(u: U, a: Action) {
    if (a.dotDue && this.t >= a.arrive - 1e-9) {
      a.dotDue = false;
      this.tickDot(u); // may KO it: the action never happens
      if (u.where !== "field" || u.act !== a) return;
    }
    if (a.begun === undefined && this.t >= a.go + 2 * TICK - 1e-9) {
      a.begun = this.t;
      // its target is held (again) from here, whatever let it go on the way
      if (a.kind !== "heal" && !a.released && !a.target.mainBoss) a.target.attackedBy = 1;
    }
    if (!a.hit && this.t >= a.hitAt - 1e-9) {
      a.hit = true;
      if (a.kind === "heal") this.doHeal(u, a);
      else if (a.range !== undefined) {
        // the unit it walked up to, and every other enemy within range of the boss
        const hit = this.enemiesWithin(u, a.range);
        if (this.onField(a.target) && !hit.includes(a.target)) hit.unshift(a.target);
        for (const e of hit) { if (u.where !== "field") break; this.doHit(u, { ...a, target: e }, `@${e.uid}`); }
      }
      else this.doHit(u, a);
      if (u.where !== "field" || u.act !== a) return;
    }
    if (this.t >= a.leaveAt - 1e-9) {
      if (a.counter !== undefined && this.counterHit(u, a)) return;
      this.release(u);
      if (a.kind === "heal" && sameCell(a.cell, u.cell)) this.stay(u);
      else this.goHome(u, a.kind === "heal" || a.range !== undefined ? undefined : a.cell);
    }
  }
  /** Done where it stands, which is its tile now. */
  private stay(u: U) { u.cell = nearestCell(u.pos); u.phase = "idle"; u.freeAt = this.t + ticks(TUNE.homeSettle); }

  /**
   * An attack on a unit that is gone from its place (a bench unit came in for it, a Switch, Forced Out) is over at once,
   * and the attacker walks home [C game code + captures 2026-12-31; was: it went on to its end].
   */
  private targetGone(t: U) {
    for (const o of this.units) {
      const a = o.act;
      if (!a || a.target !== t || a.lost || a.range !== undefined || (a.kind !== "attack" && a.kind !== "confused")) continue;
      a.leaveAt = Math.min(a.leaveAt, Math.max(this.t, a.go) + 2 * TICK);
      if (!a.hit) a.hitAt = Infinity;
      a.counter = undefined;
    }
    t.attackedBy = 0;
  }

  /**
   * A unit in the middle of its turn (walking, attacking, healing, heading home) that an enemy special damages, or that
   * gets Action Bound: the rest of the turn is lost, its target is freed, and it stays where it stands (its tile is still
   * the one it was to go home to); its gauge starts over from there [C captures 2026-12-30: 6 of 7; game code 2026-12-31:
   * only damage; was: anything a special does]. Not an Assault Rumble boss: the code reads as if it lost its turn too,
   * but in the videos its attacks still land while it is being hit [open].
   */
  private interrupt(u: U) {
    if (u.where !== "field" || u.lastStand || this.boss(u) || (!u.act && u.phase !== "back" && this.t >= u.freeAt - 1e-9) || u.act?.kind === "special") return;
    this.updatePos(u);
    this.release(u);
    u.cell = nearestCell(u.pos); // it stays where it was stopped [C game code + captures 2026-12-31]
    this.moveTo(u, u.pos, this.t, this.t);
    u.phase = "idle";
    u.freeAt = this.t;
  }

  /** The end of its action: its target is free again, even with another attacker on the way, which takes hold of it anew as
   *  its own attack begins (a main boss: free of this one attacker), and remembers it if the attack had begun, hit or not.
   *  The attacker is free of any hold too [C game code + captures 2026-12-31]. */
  private release(u: U) {
    const a = u.act;
    if (!a) return;
    if (!a.lost && this.t >= a.go - 1e-9 && (a.kind === "attack" || a.kind === "confused")) a.target.last = u;
    if (a.kind !== "heal" && !a.released) { if (!this.units.some((o) => o !== u && o.act?.target === a.target && o.act.begun === this.t)) this.letGo(a.target); if (!u.mainBoss) u.attackedBy = 0; }
    u.act = undefined;
  }
  private letGo(t: U) { t.attackedBy = t.mainBoss ? Math.max(0, t.attackedBy - 1) : 0; }
  /** Walks to its tile, first back onto the tile it attacked from (`via`). */
  private goHome(u: U, via?: Cell) {
    const to = cellPos(u.cell);
    let mid = 0, n = 0;
    if (via) { const v = cellPos(via); mid = moveSteps(u.pos, v) - 1; if (!sameCell(via, u.cell)) n = moveSteps(v, to); }
    else if (dist(u.pos, to) >= 1) n = moveSteps(u.pos, to);
    const from = this.t;
    u.phase = "back";
    this.moveTo(u, to, from, from + (mid + n) * TICK);
    if (via && mid && n) u.legs = [{ p: cellPos(via), t: from + mid * TICK }, { p: to, t: u.t1 }];
    if (u.t1 <= from) { this.updatePos(u); this.stay(u); }
  }

  /** The tile it walks home to from the one it acted at: the first free of HOME_TILES. "Back" is the unit's own way even
   *  after a Confused attack made from the enemy side of its teammate [user 2026-11-18]. */
  private homeTile(u: U, from: Cell): Cell {
    const taken = this.takenMap(true); // (its own is the one it acts at)
    for (const [di, dj] of HOME_TILES[u.side]) {
      const c = { i: from.i + di, j: from.j + dj };
      if (inField(c) && !taken[cellKey(c)]) return c;
    }
    return this.freeBehind(u.side, from, taken) ?? { ...u.cell };
  }
  /** The first free tile, a KO'd unit's not counting as one, straight back from `c`: column by column, in each its row,
   *  then the ones above and below, further and further away [C game code 2026-12-31]. */
  private freeBehind(side: Side, c: Cell, taken: Uint8Array): Cell | undefined {
    for (let k = 0; k < COLS; k++) for (let r = 0; r < ROWS; r++) for (const s of r ? [-r, r] : [0]) {
      const n = { i: c.i - k * ahead(side), j: c.j + s };
      if (inField(n) && !taken[cellKey(n)]) return n;
    }
    return undefined;
  }

  /** Where a regular attack is made from: straight across from the target, on `cellSide`'s side of it, at the distance
   *  the unit keeps (field.ts stopDistance). Any spot, taken or not [C game code + captures 2026-12-30]. */
  private attackSpot(u: U, target: U, cellSide: Side): Vec {
    return { x: target.pos.x - ahead(cellSide) * stopDistance(u.rec.id, sizeOf(u), sizeOf(target)), y: target.pos.y };
  }
  /** A special goes off from the tile in front of its enemy target, or behind its teammate or its own, counted from where
   *  that unit stands; free or not (specialTarget looks for a free one first). */
  private specialTile(u: U, target: U, taken = true): Cell | undefined {
    const c = nearestCell(target.pos), n = { i: c.i - ahead(u.side), j: c.j };
    return inField(n) && (taken || !this.standsOn(n, u)) ? n : undefined;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Targets (section 5)
  // -------------------------------------------------------------------------------------------------------------
  side(s: Side) { return this.sides[s]; }
  private onField(u: U) { return u.where === "field" && u.hp > 0 && !u.lastStand && this.t >= u.downUntil - 1e-9; }
  private missing(u: U) { return Math.max(0, this.maxHp(u) - u.hp); }

  /**
   * A regular attack's target [C game code + captures 2026-12-30, 2026-12-31]. The lowest-placed Provoker, if it can be
   * attacked now. Else, of the enemies that can be attacked, those in their team's two front columns (none there: all of
   * them): first the one the unit remembers (its last target, or whoever last finished attacking it), else by the unit's
   * rule; the closest one for "nearest" and on a tie, then the lowest slot (147 of 147). A Confused unit goes by the same
   * rules among its own teammates, whatever their column. `dash`: the Provoker, or the enemy right next to it, is the one
   * it remembers: it attacks from its own tile, without walking up.
   */
  private chooseTarget(u: U, confused = false): { target: U; dash: boolean } | undefined {
    const side = confused ? u.side : other(u.side);
    const enemies = this.sides[side].filter((e) => this.onField(e));
    // (an Assault Rumble main boss can be attacked by several at once [M 2026-11-24], still only while it is idle)
    // (a unit still stopped by a knock-back can't be targeted [C captures 2026-12-20: it stays locked until it can act])
    const can = (e: U) => this.open(u, e);
    const provokes = this.provoker(u, enemies);
    if (u.last && this.nextTo(u, u.cell, side) === u.last) return { target: u.last, dash: true };
    if (provokes) return { target: (u.last = provokes), dash: false };
    let pool = enemies.filter(can);
    if (!pool.length) return undefined;
    if (pool.length > 1 && !confused) {
      const depth = (e: U) => e.cell.i * ahead(u.side);
      const first = Math.min(...enemies.map(depth));
      const near = pool.filter((e) => depth(e) <= first + 1);
      if (near.length) pool = near;
    }
    if (u.last && pool.includes(u.last)) return { target: u.last, dash: false };
    const crit = u.targetRule.criteria, sign = u.targetRule.comparator === "lowest" ? 1 : -1;
    const byStat = crit && crit !== "near";
    return { target: (u.last = pool.sort((a, b) => (byStat ? sign * (this.statOf(a, crit) - this.statOf(b, crit)) : 0) || plainDist(u.pos, a.pos) - plainDist(u.pos, b.pos) || this.order(a, b))[0])!, dash: false };
  }

  /** Whether `u` can attack `e` now: idle, not stopped by a knock-back, nobody's target (a main boss: always). */
  private open(u: U, e: U): boolean {
    return e !== u && e.phase === "idle" && this.t >= e.freeAt - 1e-9 && this.t >= e.knockUntil - 1e-9 && (e.attackedBy === 0 || !!e.mainBoss);
  }
  private provoker(u: U, enemies: U[]): U | undefined {
    const p = enemies.find((e) => this.has(e, "Provoke"));
    return p && this.open(u, p) ? p : undefined;
  }
  /** Who an attack made from tile `at` hits: the Provoker, else the first enemy that can be attacked on the tiles next to it. */
  private nextTo(u: U, at: Cell, side: Side): U | undefined {
    const enemies = this.sides[side].filter((e) => this.onField(e)), k = keepsAway(u.rec.id) === 2 ? 2 : 1;
    let next = this.provoker(u, enemies);
    if (!next) for (const [di, dj] of ATTACK_TILES[side]) if ((next = enemies.find((e) => e.cell.i === at.i + di * k && e.cell.j === at.j + dj && this.open(u, e)))) break;
    return next;
  }

  /** A side's units on the field, the front-most first; level with each other: the later slot [C game code 2026-12-31]. */
  private frontMost(side: Side): U[] {
    return this.sides[side].filter((e) => this.onField(e)).sort((a, b) => front(side, b.pos) - front(side, a.pos) || b.slot - a.slot);
  }
  /** Who a pattern heal goes to: the teammate, itself included, missing the most HP, the lower slot on a tie. Undefined
   *  (a Normal attack instead) when nobody is hurt, there is no free tile next to it, or the heal reaches nobody hurt from
   *  there. A Confused unit's goes to the other team [C game code 2026-12-31]. */
  private toHeal(u: U, h: Extract<Pattern, { action: "heal" }>, confused: boolean): U | undefined {
    const team = this.sides[confused && h.area !== "Self" ? other(u.side) : u.side].filter((m) => this.onField(m)); // (a Self heal heals itself, Confused or not)
    let best: U | undefined, most = 1e-9;
    for (const m of h.area === "Self" ? team.filter((m) => m === u) : team) { const miss = this.missing(m); if (miss > most + 1e-9) { best = m; most = miss; } }
    if (!best || h.area === "Self") return best;
    const at = this.tileFrom(best.cell, HEAL_TILES[u.side], u);
    return at && team.some((m) => this.missing(m) > 0 && inRadius(cellPos(at), m === u ? cellPos(at) : m.pos, TUNE.healRange[h.area]!, HIT_REACH)) ? best : undefined;
  }
  /**
   * Whether a full special would do anything: at least one part whose condition holds has someone to work on (a heal:
   * someone hurt; a cleanse: someone with the stat down; a charge delay: someone with charge; Damage over Time: someone
   * below the cap; Switch: someone on the bench). If not, the unit takes its normal turn and keeps the full bar
   * [C game code 2026-12-30; was: it always fired].
   */
  private specialUsable(u: U, inRangeOnly = false): boolean {
    return (this.superReady(u) ? u.superSp! : u.special!).effects.some((e: Ef) => {
      if (e.condition && e.condition.type !== "trigger" && !this.cond(u, e.condition)) return false;
      const at = (e.attributes ?? []) as string[];
      if (at.includes("Switch")) return !!this.benchLine(u.side)[subIndex(String((e.targeting as Record<string, unknown> | undefined)?.["switch"] ?? "1st"))];
      const on = this.targetsOf(u, e.range && !inRangeOnly ? { ...e, range: undefined } : e, undefined, undefined);
      if (heals(e)) return on.some((x) => this.missing(x) > 0);
      if (e.effect === "cleanse") return on.some((x) => this.cleansable(u, x, at));
      if (e.effect === "hinderance" && at.length === 1 && at[0] === "Special CT") return on.some((x) => x.charge > 0);
      return on.length > 0;
    });
  }

  /**
   * Who a special goes up to [C game code; captures: the tile in front of that unit in 81 of 90 specials]: one that
   * damages, the front-most enemy, busy or not, whatever the unit's own target rule; a heal, the teammate missing the most
   * HP; anything else, the front-most unit of the side its first part is for. The first of (at most five) such
   * units with a free tile there from which some part of the special reaches someone; then the same with taken tiles; none:
   * the special is held [C game code 2026-12-31; was: the first with a free tile, whatever it reaches].
   */
  private specialTarget(u: U): U | undefined {
    const parts = (this.superReady(u) ? u.superSp! : u.special!).effects;
    // no damage and no healing for the team: the side its first part is for decides [C game code + capture 2026-12-31; was: the
    // enemies when any part was for them]
    const foes = parts.some((e) => e.effect === "damage" && e.type !== "time") || (!parts.some(healsTeam) && !!parts[0] && sideOf(parts[0]) === "enemies");
    const order = !foes && parts.some(healsTeam)
      ? this.sides[u.side].filter((m) => this.onField(m)).sort((a, b) => this.missing(b) - this.missing(a) || this.order(a, b))
      : this.frontMost(foes ? other(u.side) : u.side);
    // (only parts with a range can miss everyone: without one the first tile will do)
    const reaches = (at: Vec) => {
      const was = u.pos;
      u.pos = at;
      const ok = this.specialUsable(u, true);
      u.pos = was;
      return ok;
    };
    const ranged = parts.some((e) => e.range);
    for (const taken of [false, true]) for (const e of order.slice(0, 5)) {
      const at = this.specialTile(u, e, taken);
      if (at && (!ranged || reaches(cellPos(at)))) return e;
    }
    return undefined;
  }

  statOf(u: U, stat: string): number {
    switch (stat) {
      case "HP": return u.hp;
      case "ATK": return this.atk(u);
      case "DEF": return this.def(u);
      case "SPD": return this.spd(u);
      case "RCV": return this.rcv(u);
      case "Special CT": return u.special ? u.charge / this.chargeNeed(u) : 0;
      default: return 0;
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Regular hits (sections 6, 7)
  // -------------------------------------------------------------------------------------------------------------
  /** `tag`: a range attack's target (its own guard / miss / crit / blow rolls). */
  private doHit(u: U, a: Action, tag = "") {
    const tgt = a.target;
    const n = u.actions;
    // a miss cancels everything else (no guard, crit or blow away) [C game code 2026-12-20]
    const miss = this.dice.chance("dice", u.key, u.uid, "miss" + tag, clamp01(TUNE.base.miss - TUNE.missPerLevel * this.lv(u, "Accuracy")), n);
    if (miss) { this.logOn && this.log("miss", `${u.uid} misses ${tgt.uid}`, u, tgt); return; }
    const guard = this.dice.chance("dice", u.key, u.uid, "guard" + tag, clamp01(TUNE.base.guard + TUNE.chancePerLevel * this.lv(tgt, "Guard")), n);
    if (this.mode === "gp") {
      this.count(u.side, "attacks");
      this.count(u.side, a.type === "Full" ? "attacksFull" : a.type === "Power" ? "attacksPower" : "attacksNormal");
    }
    const crit = this.dice.chance("dice", u.key, u.uid, "crit" + tag, clamp01(TUNE.base.crit + TUNE.chancePerLevel * this.lv(u, "Critical Hit")), n);
    const alive = tgt.where === "field" && tgt.hp > 0 && this.t >= tgt.downUntil - 1e-9;
    // the hit's damage comes first, then what it sets off [C game code + captures 2026-12-31; was: the other way round]
    const setOff = () => {
      if (crit) this.trigger(u, "Critical Hit");
      if (guard) this.trigger(tgt, "Guard");
      if (this.mode === "gp") { if (crit) this.count(u.side, "crits"); if (guard) this.count(tgt.side, "guards"); }
      this.trigger(u, "hit");
    };
    if (!alive) { this.logOn && this.log("hit", `${u.uid}'s attack lands on the fallen ${tgt.uid}`, u, tgt); setOff(); return; }
    const { raw, dmg } = this.regularDamage(u, tgt, a.type, crit, guard);
    this.logOn && this.log("hit", `${u.uid} ${a.type}${crit ? " CRIT" : ""}${guard ? " (guarded)" : ""} -> ${tgt.uid}: ${fmt(dmg)}${tgt.shield > 0 ? " (into Shield)" : ""}`, u, tgt, dmg);
    this.damage(u, tgt, dmg, { regular: true, reflect: true, shield: true });
    setOff();
    // Blow Away (not on a guarded hit [A])
    if ((!guard || QUEUE.guardedBlowAway) && tgt.where === "field" && tgt.hp > 0 && !tgt.lastStand &&
        this.dice.chance("dice", u.key, u.uid, "blow" + tag, clamp01(TUNE.base.blow + TUNE.chancePerLevel * this.lv(u, "Blow Away")), n)) {
      this.knockBack(u, tgt);
      this.trigger(u, "Blow Away");
      if (this.mode === "gp") this.count(u.side, "blowAways");
    }
  }

  /** A regular hit's damage before Shield / Reflect (section 7). Public for the formula checks. */
  regularDamage(u: U, tgt: U, type: keyof typeof TYPE_MULT, crit: boolean, guard: boolean) {
    // rounded down twice, as the game does: the attack type, then the crit [C game code 2026-12-20]
    const hit = Math.floor(this.atk(u) * TYPE_MULT[type]);
    const raw = crit ? Math.floor(hit * 1.5) : hit;
    const dmg = this.factors(u, tgt, Math.floor(raw / (1 + (this.def(tgt) * (guard ? 2 : 1)) ** 2 / DEF_K)));
    return { raw, dmg };
  }
  /** ATK-based special damage (section 7): floor(ATK x amount) / DEF curve, then the same factors. */
  specialDamage(u: U, tgt: U, amount: number, defbypass = false) {
    const raw = Math.floor(this.atk(u) * amount);
    return this.factors(u, tgt, defbypass ? raw : Math.floor(raw / (1 + this.def(tgt) ** 2 / DEF_K)));
  }
  unit(uid: string) { return this.units.find((u) => u.uid === uid)!; }
  /** Test hook: add buff levels / statuses as if an effect had landed. */
  addMod(u: U, attr: string, level: number, dur = Infinity) { u.mods.push({ attr, level, end: this.t + ticks(dur) }); }
  addStatusFor(u: U, name: string, dur = Infinity) { u.statuses.push({ name, end: this.t + ticks(dur) }); if (name === "Ability Bind") this.refreshAuras(); }

  /** Percentage factors after the DEF step: multiplied together, then rounded down once [C game code 2026-12-30; run 9's
   *  21,464 and 2,140 only fit that way; was: rounded down after each]. */
  private factors(src: U, tgt: U, d: number): number {
    let k = 1;
    for (const r of this.rules) {
      if (r.effect.kind === "buff" || !ruleActive(r, this.t, BATTLE_LENGTH)) continue;
      if (r.effect.kind === "damage" && this.rulesOf(src).includes(r)) k *= 1 + r.effect.percent / 100;
      else if (r.effect.kind === "taken" && this.rulesOf(tgt).includes(r)) k *= 1 + r.effect.percent / 100;
      else if (r.effect.kind === "both") {
        if (this.rulesOf(src).includes(r)) k *= 1 + r.effect.percent / 100;
        if (this.rulesOf(tgt).includes(r)) k *= 1 - r.effect.percent / 100;
      }
    }
    let resist = 1;
    for (const r of tgt.resil) if (r.type === "damage" && matchesAttr(src, r.attribute)) resist *= 1 - r.percentage / 100;
    // Rumble key: damage taken from (and dealt to) the color / class pair of the game's key ability [C data]; units
    // without the game's data: against what their damage resilience names. Multiplies with the resilience [L].
    if (tgt.keyB?.taken && (tgt.keyB.vs ? tgt.keyB.vs.some((a) => matchesAttr(src, a)) : resist !== 1)) resist *= 1 - tgt.keyB.taken;
    k *= resist;
    for (const r of src.resil) if (r.type === "dmgboost" && matchesAttr(tgt, r.attribute)) k *= r.amount;
    if (src.keyB?.dealt && keyVs(src, tgt)) k *= 1 + src.keyB.dealt;
    return Math.abs(k - 1) < 1e-7 ? d : Math.floor(d * k + 1e-6);
  }

  /**
   * Counter [C game code 2026-12-30]: once the attack is over, missed or not, the countering unit's own ATK x the
   * Counter's amount goes through the attacker's DEF (at least 1; no color or class factors), and the attacker is held
   * for TUNE.counterHold before it walks home. Not when either is KO'd or off the field. True: it was held or KO'd.
   */
  private counterHit(u: U, a: Action): boolean {
    const mult = a.counter!, t = a.target;
    a.counter = undefined;
    if (t.where !== "field" || t.hp <= 0 || u.hp <= 0) return false;
    const d = Math.max(1, Math.floor(Math.floor(this.atk(t) * mult) / (1 + this.def(u) ** 2 / DEF_K)));
    a.leaveAt += ticks(TUNE.counterHold);
    this.logOn && this.log("effect", `${t.uid} counters: ${fmt(d)} to ${u.uid}`, t, u, d);
    this.sentBack(t, u, d, true);
    return true;
  }
  /** Damage a Counter or a Damage Reflect sends to the attacker: counts as damage dealt [C game code 2026-12-30]. */
  private sentBack(from: U, to: U, d: number, shield: boolean) {
    this.damage(undefined, to, d, { regular: false, reflect: false, shield, by: from });
    this.trigger(from, "hit");
  }

  /** Summed Damage over Time level, capped at TUNE.dotMaxLevel. */
  dotLevel(u: U): number {
    let level = 0;
    for (const s of u.statuses) if (s.name === "Damage Over Time" && s.end > this.t + 1e-9) level += s.level ?? 1;
    return Math.min(TUNE.dotMaxLevel, level);
  }
  /** The Damage over Time tick, taken as the unit arrives for a regular attack (stepAction) [C game code + captures 2026-12-31; was: as its turn started]. */
  private tickDot(u: U) {
    const level = this.dotLevel(u);
    if (level <= 0) return;
    const dmg = Math.floor(this.maxHp(u) * TUNE.dotPerLevel * level);
    this.logOn && this.log("effect", `${u.uid} takes ${fmt(dmg)} Damage over Time`, u, u, dmg);
    this.damage(undefined, u, dmg, { regular: false, reflect: false, shield: true }); // a Shield absorbs it [C game code 2026-12-30]
  }

  private knockBack(src: U, tgt: U) {
    // Two columns straight back from its tile, anyone there or not. On or past the last column of its own side it only
    // counts as thrown and stays where it is. It moves after the attack's last hit frame, and is stopped until
    // TUNE.knockStun after it [C game code 2026-12-31; captures: 40 of 40].
    const a = src.act, late = a ? Math.max(0, this.t - a.hitAt) : 0;
    const last = this.t + Math.max(0, src.hitSpan * TICK - late), i = tgt.cell.i - KNOCK_COLUMNS * ahead(tgt.side);
    const c = { i: Math.min(COLS, Math.max(1, i)), j: tgt.cell.j };
    this.moveTo(tgt, tgt.side === "atk" ? (c.i > 1 ? cellPos(c) : tgt.pos) : c.i < COLS ? cellPos(c) : tgt.pos, last + TICK, last + TUNE.knockStun - TICK);
    tgt.knockCell = { c, t: last };
    tgt.knockUntil = last + TUNE.knockStun;
    // a knock-back frees the target from the attack: it no longer counts as under attack (run 3: Buggy goes while the
    // Pacifista that blew him away is still in its stay) [L]
    if (a && a.target === tgt && !a.released) { if (tgt.mainBoss) a.released = true; this.letGo(tgt); }
    this.logOn && this.log("effect", `${tgt.uid} is blown away`, src, tgt);
  }
  /**
   * A Confused unit with a full bar, or with no teammate left, doesn't attack: it steps to the first free tile next to its
   * own, one column back first, and its turn is used up [C game code 2026-12-31; was: knocked back two columns, 2026-11-13].
   * With a full bar it also loses the charge and stands there for TUNE.confusedStand.
   */
  private confusedStep(u: U, full: boolean) {
    u.gauge = 0;
    u.haste = false;
    const c = this.tileFrom(u.cell, HEAL_TILES[u.side], u);
    let end = this.t;
    if (c) { end += moveSteps(u.pos, cellPos(c)) * TICK; this.moveTo(u, cellPos(c), this.t, end); u.cell = c; }
    if (full) { u.charge = 0; end += TUNE.confusedStand; }
    else if (this.dotLevel(u) > 0) { end += TUNE.dotWait; }
    u.freeAt = end + ticks(TUNE.homeSettle);
    this.logOn && this.log("effect", `${u.uid} is Confused: ${full ? "its special fails, the charge is lost" : "no teammate left, it steps back"}`, u, u);
    if (!full) this.tickDot(u);
  }

  // -------------------------------------------------------------------------------------------------------------
  // Damage, KO, healing
  // -------------------------------------------------------------------------------------------------------------
  private damage(src: U | undefined, tgt: U, dmg: number, o: { regular: boolean; reflect: boolean; shield: boolean; special?: boolean; by?: U }) {
    if (tgt.where !== "field" || tgt.hp <= 0 || dmg <= 0 || this.t < tgt.downUntil - 1e-9) return;
    // Damage Reflect: takes less of any attack or special, and sends back the part it was spared x the Reflect's amount
    // (at least 1, no DEF or Shield) [C game code 2026-12-30; was the attacker's full hit through its own DEF]
    const refl = o.reflect && src && src !== tgt ? this.status(tgt, "Damage Reflect") : undefined;
    let spared = 0;
    if (refl) { const d = Math.floor(dmg * (1 - (refl.pct ?? 0) / 100)); spared = dmg - d; dmg = d; }
    if (o.shield && tgt.shield > 0) {
      if (dmg >= tgt.shield) { this.useShield(tgt, tgt.shield); this.logOn && this.log("effect", `${tgt.uid}'s Shield breaks`, tgt); }
      else this.useShield(tgt, dmg);
      dmg = 0;
    }
    if (dmg > 0 && tgt.zeroAt !== undefined) dmg = Math.floor(dmg * this.zeroMult); // Assault Rumble: a boss at 0 HP takes more
    if (dmg > 0) {
      // a unit waiting on its death special can't fall below 1 HP (user, 2026-11-14)
      const lost = tgt.lastStand ? Math.min(dmg, Math.max(0, tgt.hp - 1)) : dmg;
      if (this.mode === "assault" && tgt.side === "def") tgt.scoreDmg = (tgt.scoreDmg ?? 0) + (this.boss(tgt) ? lost : Math.min(lost, Math.max(0, tgt.hp)));
      tgt.hp -= lost;
      tgt.taken += lost;
      if (src) src.dealt += lost;
      if (this.mode === "gp") {
        this.count(tgt.side, "dmgReceived", lost);
        if (src && src.side !== tgt.side) this.count(src.side, "dmgDealt", lost);
      }
      tgt.cnt.dmgTaken += lost;
    }
    // a hit a Shield absorbs counts as taking damage too [C game code 2026-12-30]
    tgt.cnt.dmgReceived++;
    // hits received: any of them, absorbed, tick or sent back too; a special's count once per part (applyEffect) [C game
    // code 2026-12-30]
    if (this.mode === "gp" && !o.special) { this.count(tgt.side, "hitsReceived"); if (src && src.side !== tgt.side) this.count(src.side, "hitsDealt"); }
    this.hpMoved(tgt);
    this.trigger(tgt, "takes damage");
    if (refl && src && spared > 0 && src.where === "field" && src.hp > 0 && tgt.hp > 0) {
      const d = Math.max(1, Math.floor(spared * (refl.amount ?? 0)));
      this.logOn && this.log("effect", `${tgt.uid} sends ${fmt(d)} back to ${src.uid}`, tgt, src, d);
      this.sentBack(tgt, src, d, false);
    }
    if (tgt.hp <= 0 && this.boss(tgt)) {
      // Assault Rumble (max assault level): a boss at 0 HP stays on the field and keeps acting; all damage still counts
      tgt.hp = ZERO_HP;
      if (tgt.zeroAt === undefined) {
        tgt.zeroAt = this.t;
        this.auraDirty = true;
        this.logOn && this.log("effect", `${tgt.uid} ${tgt.name} is at 0 HP: it stays in the battle and now takes ${Math.round((this.zeroMult - 1) * 100)}% more damage`, src, tgt);
      }
      return;
    }
    if (tgt.hp <= 0 && !tgt.lastStand) this.zeroHp(tgt, src);
  }

  /** HP conditions go by the HP at every step: abilities are read again; a super special's, once met, stays met [C game code 2026-12-30]. */
  private hpMoved(u: U) {
    if (!u.hpCond) return;
    this.auraDirty = true;
    if (u.superSp?.condition.type === "stat" && this.cond(u, u.superSp.condition)) u.superMet = true;
  }

  /**
   * On Death (user, 2026-11-14): a unit with a death special that would be KO'd stays at exactly 1 HP, waiting. It is
   * not attackable, its HP can't fall below 1, it counts as alive, and it is first in the queue from then on: at the
   * next beat with an enemy to aim at it sets off for it like any special (deathTurn) [user 2026-11-17]. Revive comes
   * after the death special (kept from before).
   */
  private zeroHp(u: U, by?: U) {
    // Ability Bind: a death special from the unit's own ability is off while bound (it is an ability); one given by a
    // special still works. The bind has to be on at the moment of the KO (bind first, then the killing hit).
    const bound = this.has(u, "Ability Bind");
    if ((bound ? u.onDeath - u.onDeathAb : u.onDeath) > 0 && !u.lastStand) {
      u.onDeath--;
      if (!bound && u.onDeathAb > 0) u.onDeathAb--;
      u.hp = 1;
      u.lastStand = true;
      this.relist();
      u.koBy = by; // credited when it dies for good after its death special, not if it revives (user 2026-12-04)
      u.charge = this.chargeNeed(u);
      this.release(u);
      u.act = undefined;
      if (u.phase === "toAttack") this.goHome(u); // an action it had started is dropped
      this.auraDirty = true; // HP-conditioned abilities
      this.logOn && this.log("effect", `${u.uid} is waiting at 1 HP to use its death special`, u);
      return;
    }
    if (this.revive(u)) return;
    this.ko(u, by);
  }
  private revivePct = new Map<U, number>();

  /**
   * A unit that would be KO'd (after its death special, if any) is revived (HP only) by, in this order [interpretation
   * of the order]: its own Revive (an unconditional self-only ability Revive, or one given by a special), else the first
   * of its team's group Revive pools (revivePools, by unit order) that works [user 2026-11-17]: the owner's ability is
   * on (abilityOn: on the field, no Ability Bind; the owner may be this very unit), its condition holds, the unit
   * matches the targets, and a use is left. An owner KO'd for good never revives anyone again; an owner Forced Out or
   * on the bench is not on the field, so its pool doesn't work while it is away [interpretation]. Returns true when revived.
   */
  private revive(u: U): boolean {
    if ((this.has(u, "Ability Bind") ? u.revives - u.revivesAb : u.revives) > 0) { // an ability's own Revive is off while bound
      u.revives--;
      if (u.revivesAb > 0 && !this.has(u, "Ability Bind")) u.revivesAb--;
      this.risen(u, this.revivePct.get(u) ?? TUNE.reviveDefault);
      this.logOn && this.log("effect", `${u.uid} revives with ${fmt(u.hp)} HP`, u);
      return true;
    }
    for (const p of this.revivePools) {
      const o = p.owner;
      if (p.uses <= 0 || o.side !== u.side || !this.abilityOn(o)) continue;
      if (p.e.condition && !this.cond(o, p.e.condition)) continue;
      if (!this.named(o, p.e).includes(u) || this.excluded(o, p.e, u)) continue;
      p.uses--;
      this.risen(u, p.e.amount ?? TUNE.reviveDefault);
      this.logOn && this.log("effect", `${o.uid} ${o.name}'s ability revives ${u.uid} ${u.name} with ${fmt(u.hp)} HP`, o, u);
      return true;
    }
    return false;
  }

  /** Back up with a share of its max HP; whatever it was doing is over, and it is out of reach for TUNE.reviveTime. */
  private risen(u: U, pct: number) {
    u.hp = Math.max(1, Math.floor(this.maxHp(u) * pct / 100));
    this.auraDirty = true;
    this.updatePos(u);
    this.release(u);
    u.cell = nearestCell(u.pos);
    this.moveTo(u, u.pos, this.t, this.t);
    u.phase = "idle";
    u.freeAt = this.t;
    u.downUntil = this.t + TUNE.reviveTime;
    u.cnt.healed++;
    this.trigger(u, "receives healing");
  }

  /**
   * A waiting unit's turn (user, 2026-11-14 / 2026-11-17). It aims like any special; with no enemy
   * to aim at it is over at once (it dies or is revived) [C game code 2026-12-30; was: everyone waited]. Confusion, Action Bind or Special Bind at
   * its turn (a target found): the attempt fails and it dies without the special. Otherwise it sets off for the
   * target as for any special (startAction), HP still 1 and still not attackable, and fires on arrival (deathFires).
   * No special at all (can't happen with the game's data): the attempt fails at once, so it never waits for ever.
   */
  private deathTurn(u: U): boolean {
    // (an Ability Bind that lands after the KO doesn't stop it any more [C game code 2026-12-30])
    const target = u.special ? this.specialTarget(u) : undefined;
    const stop = !u.special ? "no special" : !target ? "no target" : ["Confusion", "Action Bind", "Special Bind"].find((s) => this.has(u, s));
    if (stop || !target) {
      this.logOn && this.log("effect", `${u.uid} can't use its death special (${stop})`, u);
      this.deathEnds(u, false);
      return true;
    }
    return this.startAction(u, target);
  }

  private deathFires(u: U, target: U) {
    if (this.auraDirty) this.refreshAuras(); // abilities "when HP is below 1%" are on at 1 HP
    this.fireSpecial(u, target, this.superReady(u));
    // its special just won the battle (it lives on at 1 HP), or it was revived: it stays where it fired
    if (!this.deathEnds(u, true) && u.where === "field") this.stay(u);
  }

  /**
   * After the death special (fired) or a failed attempt: if the enemy has nobody left on the field or bench (an enemy
   * waiting on its own death special is on the field), its team wins with it still alive (the wipe check ends the
   * battle); else it dies, or a Revive it has left brings it back. Returns true when it lives on after a Revive.
   */
  private deathEnds(u: U, fired: boolean): boolean {
    u.lastStand = false;
    if (fired && !this.sides[other(u.side)].some((e) => e.where === "field" || e.where === "bench")) {
      this.koSinceCheck = true;
      return false;
    }
    if (u.where !== "field") return false;
    const by = u.koBy;
    u.koBy = undefined;
    if (this.revive(u)) return true;
    this.ko(u, by);
    return false;
  }

  private ko(u: U, by?: U) {
    u.hp = 0;
    u.koAt = this.t;
    u.body = u.tile >= 0 && u.where === "field"; // in the way until a bench unit takes its slot
    u.where = "dead";
    u.lastStand = false;
    this.release(u);
    u.act = undefined;
    // "When enemies / crew members are defeated": every KO, by anyone or anything (ticks, sent back damage, rumble-outs),
    // counts for every unit on the field and the leader of the other team / of its own [C game code 2026-12-30; was: only
    // the unit that made the KO, and no rumble-outs]
    if (by && by.side !== u.side) by.kos++;
    this.teamKos[other(u.side)]++;
    if (this.mode === "gp") this.count(u.side, "kos");
    for (const x of [...this.abilityUnits()]) if (x !== u) this.trigger(x, "defeated", x.side === u.side ? "crew" : "enemies");
    u.lingerUntil = this.t + (this.firing ? 0 : TUNE.auraLinger);
    if (this.firing) this.auraDirty = true;
    this.logOn && this.log("ko", `${u.uid} ${u.name} is defeated`, by, u);
    const struck = by?.act?.target === u && by.act.kind !== "special";
    if (u.tile >= 0) this.pendingBench.push({ u, t: (struck ? Math.min(this.t, by!.act!.hitAt) + by!.koSpan * TICK : this.t) + TUNE.benchDelay, side: u.side, tile: u.tile, charge: u.charge, gauge: u.gauge, haste: u.haste, hasteAt: u.hasteAt });
    u.tile = -1;
    this.auraDirty = true;
    this.koSinceCheck = true;
  }

  /**
   * Shields (user 2026-12-04): a Shield given for a time ("Shield Lv.4 (20 s)") is gone at that time, whatever is left
   * of it; one from an ability held by a condition ("When HP is below 60%, ... Shield up buff", "For the first 30
   * seconds, ... Shield") is taken off when the condition stops and given again when it holds again. Hits use up the
   * part that ends first.
   */
  private shieldTimed = false;
  /** Set while an ability's condition-held Shield is being given (refreshAuras). */
  private shieldKey: object | undefined;
  private addShield(t: U, amount: number, end = Infinity, special = false, owner?: U) {
    if (amount <= 0) return;
    this.syncShield(t);
    // a special's Shield replaces the one another special gave, bigger or not; ability Shields are kept apart
    // [C game code 2026-12-30; was: they add up]
    if (special) this.dropShield(t, (p) => !!p.special);
    // of the ability Shields of several units only the first counts [C game code 2026-12-30]
    else if (owner && t.shieldParts!.some((p) => p.owner && p.owner !== owner)) return;
    t.shieldParts!.push({ left: amount, end, key: this.shieldKey, ...(special ? { special } : {}), ...(owner ? { owner } : {}) });
    if (!owner?.abOff) t.shield += amount;
    if (end < Infinity) this.shieldTimed = true;
  }
  /** A shield set from outside (tests, older code): its untracked part counts as a Shield until broken. */
  private syncShield(t: U) {
    const parts = (t.shieldParts ??= []);
    const sum = shieldSum(parts);
    if (t.shield > sum + 1e-9) parts.push({ left: t.shield - sum, end: Infinity });
  }
  private useShield(t: U, dmg: number) {
    this.syncShield(t);
    const parts = t.shieldParts!.sort((a, b) => +!!b.special - +!!a.special || a.end - b.end); // a special's first [C game code 2026-12-30]
    let rest = dmg;
    for (const p of parts) { if (p.owner?.abOff) continue; const k = Math.min(p.left, rest); p.left -= k; rest -= k; if (rest <= 0) break; }
    t.shieldParts = parts.filter((p) => p.left > 1e-9);
    t.shield = Math.max(0, t.shield - dmg);
  }
  private dropShield(t: U, gone: (p: ShieldPart) => boolean) {
    if (!t.shieldParts?.length) return;
    const lost = t.shieldParts.filter(gone).reduce((n, p) => n + p.left, 0);
    if (lost <= 0) return;
    t.shieldParts = t.shieldParts.filter((p) => !gone(p));
    t.shield = Math.max(0, t.shield - lost);
    this.logOn && this.log("effect", `${t.uid}'s Shield ends (${fmt(lost)} left)`, t);
  }
  private expireShields() {
    let any = false;
    for (const u of this.units) if (u.shieldParts?.length) {
      this.dropShield(u, (p) => p.end <= this.t + 1e-9);
      if (u.shieldParts?.some((p) => p.end < Infinity)) any = true;
    }
    this.shieldTimed = any;
  }

  /**
   * Switches a unit's own ability effects (levels and Shields it gave) off or back on [C game code 2026-12-30: Ability
   * Bind and Forced Out only pause them; was: they were gone for good]. A KO'd or Forced Out unit's go on for
   * TUNE.auraLinger.
   */
  private setAbOff() {
    for (const u of this.units) {
      const off = !this.auraOn(u);
      if (off === !!u.abOff) continue;
      u.abOff = off;
      for (const t of this.units) if (t.shieldParts?.some((p) => p.owner === u)) t.shield = shieldSum(t.shieldParts);
    }
  }
  /** Its abilities' lasting effects work: on the field (or just gone from it) and not Ability Bound. */
  private auraOn(u: U) {
    return u.where === "leader" || ((u.where === "field" || this.t < u.lingerUntil - 1e-9) && !this.has(u, "Ability Bind"));
  }

  private heal(src: U, tgt: U, amount: number, what: string) {
    if ((tgt.where !== "field" && !(tgt.where === "out" && what === "heal over time")) || tgt.hp <= 0) return;
    if (tgt.lastStand) return; // waiting on its death special: stays at exactly 1 HP [interpretation, user 2026-11-14]
    if (tgt.zeroAt !== undefined) return; // an Assault Rumble boss at 0 HP never goes back up (user, 2026-11-22)
    // every heal counts as receiving healing: ticks, regeneration, abilities' too, and one that gives nothing (RCV Bind)
    // [C game code 2026-12-30; was: only an attack pattern's or a special's, user 2026-12-14]
    tgt.cnt.healed++;
    if (amount > 0 && !this.has(tgt, "RCV Bind")) {
      const before = tgt.hp;
      tgt.hp = Math.max(before, Math.min(this.maxHp(tgt), tgt.hp + Math.floor(amount)));
      const got = tgt.hp - before;
      src.healing += got;
      if (this.logOn && got > 0) this.log("heal", `${tgt.uid} +${fmt(got)} HP (${what})`, src, tgt, got);
      this.hpMoved(tgt);
    }
    this.trigger(tgt, "receives healing");
  }

  private doHeal(u: U, a: Action) {
    if (u.where !== "field") return;
    const h = a.heal!;
    const amt = Math.floor(HEAL_MULT[Math.min(3, Math.max(1, h.level)) - 1]! * this.rcv(u));
    const who = h.area === "Self" ? [u] : this.sides[u.side].filter((m) => this.onField(m) && inRadius(u.pos, m.pos, TUNE.healRange[h.area]!, HIT_REACH));
    // beyond the plain reach it fades, as damage and specials' heals do (field.ts healShare)
    for (const m of who) this.heal(u, m, Math.floor(amt * (m === u || h.area === "Self" ? 1 : healShare(u.pos, m.pos, TUNE.healRange[h.area]!))), `heal lv${h.level}`);
    this.trigger(u, "heal");
    if (this.mode === "gp") this.count(u.side, "heals");
  }

  // -------------------------------------------------------------------------------------------------------------
  // Bench, Forced Out, Switch (sections 11, 12)
  // -------------------------------------------------------------------------------------------------------------
  private benchArrivals() {
    if (!this.pendingBench.length) return;
    const due = this.pendingBench.filter((p) => p.t <= this.t + 1e-9);
    if (!due.length) return;
    this.pendingBench = this.pendingBench.filter((p) => p.t > this.t + 1e-9);
    let any = false;
    const came = new Set<U>();
    for (const p of due) {
      const next = this.benchLine(p.side)[0];
      if (!next) continue;
      p.u.body = false;
      this.targetGone(p.u);
      this.placeOnTile(next, p.tile);
      next.charge = Math.min(p.charge, this.chargeNeed(next));
      next.gauge = p.gauge; // [L]
      next.haste = p.haste; next.hasteAt = p.hasteAt; // Haste too [C game code 2026-12-31]
      this.enterInit(next);
      came.add(next);
      any = true;
      this.logOn && this.log("enter", `${next.uid} ${next.name} comes in from the bench`, next);
    }
    if (any) {
      if (this.o.gameTime) this.cutIn("bench", undefined, "RUMBLE IN!", CUT[this.speed].bench);
      this.refreshAuras();
      for (const p of due) {
        const u = this.sides[p.side].find((x) => x.tile === p.tile && x.where === "field");
        if (u && came.has(u)) { this.onArrival(u); this.giveTimeBoons(u); }
      }
      this.relist();
    }
  }

  /** Nobody remembers a unit that was replaced. */
  private forget(u: U) { for (const o of this.units) if (o.last === u) o.last = undefined; }

  private placeOnTile(u: U, tile: number) {
    // its slot's start tile, or the first free one behind it [C game code + captures 2026-12-31: 32 of 32]
    const start = START_CELLS[u.side][tile]!;
    this.putOn(u, this.freeBehind(u.side, start, this.takenMap(true, u)) ?? start);
    u.where = "field";
    u.tile = tile;
  }
  private putOn(u: U, c: Cell) {
    u.cell = { ...c };
    u.pos = cellPos(c);
    this.moveTo(u, u.pos, this.t, this.t);
    u.knockCell = undefined;
    u.phase = "idle";
    u.freeAt = this.t;
  }

  /** A unit coming onto the field. What it can do a number of times (Revive, death special) is only set the first time. */
  private enterInit(u: U) {
    for (const a of u.abilities) { a.on = false; }
    u.regen = u.resil.flatMap((r) => (r.type === "healing" ? [{ amount: r.amount, every: Math.max(1, r.interval || 1), next: this.t + Math.max(1, r.interval || 1), condition: r.condition }] : []));
    for (const r of u.regen) this.nextPulse = Math.min(this.nextPulse, r.next);
    // the first special point after coming in takes the usual time, whatever its charge speed [C captures 2026-12-31]
    u.chargeProg = 0;
    u.chargeFull = stepsPerPoint(1);
    if (u.entered) return;
    u.entered = true;
    for (const e of u.abilities) {
      const ef = e.e;
      if (ef.effect === "boon" && ef.attributes?.includes("Revive") && !ef.condition && targetsSelf(ef)) { u.revives = u.revivesAb = ef.repeat ?? 1; this.revivePct.set(u, ef.amount ?? 50); }
      if (ef.effect === "boon" && (ef.attributes as string[] | undefined)?.includes("On Death") && (!ef.condition || this.cond(u, ef.condition))) u.onDeath = u.onDeathAb = ef.repeat ?? 1;
    }
  }

  private returnsFromOut() {
    for (const u of this.units) {
      if (u.where !== "out" || this.t < u.outUntil - 1e-9) continue;
      u.where = "field";
      this.putOn(u, this.freeBehind(u.side, u.cell, this.takenMap(true, u)) ?? u.cell);
      this.auraDirty = true;
      this.logOn && this.log("enter", `${u.uid} returns to the field`, u);
      this.giveTimeBoons(u);
      this.relist();
    }
  }

  private forceOut(u: U, dur: number) {
    if (u.lastStand) return; // waiting on its death special: stays on the field [interpretation]
    this.updatePos(u);
    this.release(u);
    this.targetGone(u);
    u.act = undefined;
    u.cell = nearestCell(u.pos); // it comes back to where it was when it went
    u.where = "out";
    u.outUntil = this.t + ticks(dur);
    u.lingerUntil = this.t + (this.firing ? 0 : TUNE.auraLinger);
    this.auraDirty = true;
    this.koSinceCheck = true; // a team with only Forced Out units left loses
  }

  /** A side's bench units still waiting, in the order they come in: [0] is A/D6 on the HUD, [1] A/D7, [2] A/D8. */
  private benchLine(side: Side): U[] {
    return this.sides[side].filter((b) => b.where === "bench").sort((a, b) => a.benchAt - b.benchAt);
  }

  /**
   * Switch with the `which`-th sub character (0 = "1st"): the bench unit in that place of the bench line, i.e. the next
   * one to come in for "1st" (bench place 6), the one after it for "2nd" (place 7) [user 2026-11-18]. No unit waiting in
   * that place: no switch [interpretation]. The two swap places: the outgoing unit takes the incoming one's place in
   * the bench line, not the back of it [user 2026-11-18].
   */
  private switchOut(u: U, which: number) {
    if (u.where !== "field" || u.lastStand) return;
    const inc = this.benchLine(u.side)[which];
    if (!inc) {
      this.logOn && this.log("effect", `${u.uid} ${u.name} has no ${["1st", "2nd", "3rd"][which] ?? `${which + 1}th`} sub character waiting: no switch`, u);
      return;
    }
    const tile = u.tile;
    this.release(u);
    this.targetGone(u);
    u.act = undefined;
    u.where = "bench";
    u.tile = -1;
    u.benchAt = inc.benchAt; // takes the incoming unit's place in the bench line
    // it loses every status and what specials gave it, and its charge; its arrival effects can go off again [C game code
    // 2026-12-30; was: all kept]
    u.statuses = [];
    u.mods = u.mods.filter((m) => m.owner);
    this.dropShield(u, () => true);
    for (const o of this.units) o.mods = o.mods.filter((m) => m.owner !== u || m.via !== "ability");
    for (const a of u.abilities) a.on = false;
    inc.where = "field";
    inc.tile = tile;
    this.putOn(inc, this.freeBehind(u.side, u.cell, this.takenMap(true, inc)) ?? u.cell);
    inc.charge = Math.min(u.charge, this.chargeNeed(inc));
    // the turn gauge and Haste go to the incoming unit
    inc.gauge = u.gauge; inc.haste = u.haste; inc.hasteAt = u.hasteAt;
    u.charge = 0; u.gauge = 0; u.haste = false; u.last = undefined;
    this.forget(u);
    this.enterInit(inc);
    this.refreshAuras();
    this.onArrival(inc);
    this.relist();
    this.auraDirty = true;
    this.logOn && this.log("enter", `${u.uid} switches with ${inc.uid} ${inc.name}`, u, inc);
    if (this.o.gameTime) this.cutIn("bench", undefined, "RUMBLE IN!", CUT[this.speed].bench); // the switched-in unit rumbles in
  }

  // -------------------------------------------------------------------------------------------------------------
  // Abilities (sections 8, 11)
  // -------------------------------------------------------------------------------------------------------------
  private abilityOn(u: U) { return u.where === "leader" || (u.where === "field" && !this.has(u, "Ability Bind")); }

  /** Ability auras and rules -> level maps; edge-triggered ability effects. */
  private refreshAuras() {
    this.auraDirty = false;
    // Which conditions hold, and who is on the field: the aura levels only change when this signature does.
    let sig = "";
    this.setAbOff();
    for (const u of this.abilityUnits()) {
      const on = this.abilityOn(u);
      sig += u.where === "bench" ? "3" : u.where !== "field" ? (u.abOff ? "0" : "4") : on ? "2" : "1";
      if (!on) continue;
      for (const a of u.abilities) {
        const e = a.e;
        if (a.noCheck ?? (!!triggerOf(e.condition) || ((e as Ef).onArrival && !lateArrival(e)))) continue;
        const held = a.holds;
        a.holds = !e.condition || this.cond(u, e.condition);
        if (a.aura && a.holds !== held) {
          a.cut = a.dodged = undefined;
          if (!a.fixed) a.pick = undefined;
          // Evade "Stats Down" works against a unit's ability too, rolled as it comes on [C game code 2026-12-30; was:
          // specials only]
          if (a.holds && e.effect === "debuff" && u.where !== "leader") for (const x of this.targetsOf(u, e, undefined, undefined)) {
            if (this.has(x, "Stats Down Evasion") && this.evades(x, "Stats Down", u, [2000 + ++a.fired, a.idx])) (a.dodged ??= new Set()).add(x);
          }
        }
        sig += a.holds ? "1" : "0";
      }
    }
    for (const r of this.rules) sig += ruleActive(r, this.t, BATTLE_LENGTH) ? "1" : "0";
    const benchToo = sig !== this.auraSig || this.dynamicAuras;
    if (benchToo) {
      this.auraSig = sig;
      const src = !!this.o.frameInterval; // where each level comes from: only for the replay, never in win-rate runs
      for (const u of this.units) { u.aura = {}; if (src) u.auraSrc = []; }
      // a Forced Out unit keeps what the others' abilities and the rules give it, not its own [C captures 2026-12-31]
      const givers = this.abilityUnits().filter((x) => this.auraOn(x)), outs = this.units.filter((x) => x.where === "out");
      for (const u of outs) u.where = "field";
      for (const u of this.units) {
        if (u.where !== "field") continue;
        for (const r of this.rulesOf(u)) if (ruleActive(r, this.t, BATTLE_LENGTH)) {
          for (const b of ruleBuffs(r)) {
            addLv(u.aura, b.attr, b.level);
            if (src) u.auraSrc!.push({ attr: b.attr, level: b.level, kind: "rule", label: ruleLabel(r, b) });
          }
        }
      }
      for (const u of givers) {
        for (const a of u.abilities) {
          if (!a.aura || !a.holds) continue;
          const e = a.e;
          const sign = e.effect === "buff" ? 1 : -1;
          const label = src ? `${u.uid} ${u.name}: ${u.where === "leader" ? "leader's GP ability" : "ability"}${e.condition ? ` (${shortCond(e.condition)})` : ""}` : "";
          // "the 2 teammates with the highest ATK": picked once, when it comes on [C game code 2026-12-30]
          const on = e.targeting?.priority || e.targeting?.count ? (a.pick ??= this.targetsOf(u, e, undefined, undefined)) : this.targetsOf(u, e, undefined, undefined);
          for (const t of on) if (!a.dodged?.has(t) && t.where === "field") for (const at of e.attributes ?? []) if (LEVEL_ATTRS.has(at) && !a.cut?.has(at)) {
            addLv(t.aura, at, sign * (e.level ?? 1));
            if (src) t.auraSrc!.push({ attr: at, level: sign * (e.level ?? 1), kind: "ability", from: u, label });
          }
        }
      }
      for (const u of outs) u.where = "out";
    }
    if (benchToo) {
      const givers = this.abilityUnits().filter((x) => this.auraOn(x) && x.abilities.some((a) => a.aura && a.holds && a.e.attributes?.includes("HP")));
      for (const u of this.units) if (u.where === "bench") { const l = this.benchLevel(u, givers); if (l) u.aura.HP = l; }
    }
    // anything else: given once, when the condition turns true [C for time boons]
    for (const u of this.abilityUnits()) {
      if (!this.abilityOn(u)) continue;
      for (const a of u.abilities) {
        const e = a.e;
        if (a.aura || triggerOf(e.condition)) continue;
        if ((e as Ef).onArrival) {
          // "when remaining time becomes 50 s or less, or when appearing on the field while it is" (game text): also
          // given when the condition turns true, once per appearance (onArrival sets `on` for the arrival itself)
          if (lateArrival(e) && a.holds && !a.on) { a.on = true; this.applyEffect(u, e, a.idx, -1, undefined, "ability"); }
          continue;
        }
        // a Shield ability with a condition is held by it: taken off when it stops (user 2026-12-04)
        const held = !!e.condition && e.effect === "buff" && !!e.attributes?.includes("Shield");
        if (a.holds && !a.on) {
          a.on = true;
          this.shieldKey = held ? a : undefined;
          this.applyEffect(u, e, a.idx, -1, undefined, "ability");
          this.shieldKey = undefined;
        } else if (!a.holds) {
          if (a.on && held) for (const t of this.units) this.dropShield(t, (p) => p.key === a);
          a.on = false;
        }
      }
    }
  }
  private auraSig = "";
  /** Some aura targets depend on stats or statuses (highest ATK, ...): those are rebuilt every time. */
  private dynamicAuras = false;

  private onArrival(u: U) {
    if (!this.abilityOn(u)) return;
    for (const a of u.abilities) {
      if (!(a.e as Ef).onArrival) continue;
      const holds = !a.e.condition || this.cond(u, a.e.condition);
      if (lateArrival(a.e)) a.on = holds; // a later turn of the condition fires it once more only after a new appearance
      if (holds) this.applyEffect(u, a.e, a.idx, -1, undefined, "ability");
    }
  }

  /** A unit coming onto the field gets the time-conditioned boons already given to its team [C]. */
  private giveTimeBoons(newcomer: U) {
    for (const u of this.abilityUnits()) {
      if (!this.abilityOn(u) || u === newcomer) continue;
      for (const a of u.abilities) if (a.on && a.e.effect === "boon" && this.targetsOf(u, a.e, undefined, undefined).includes(newcomer)) this.applyEffect(u, a.e, a.idx, -1, undefined, "ability", newcomer);
    }
  }

  /**
   * Ability triggers: each event fires the effect until it has fired `count` times [C] ("The first N times ...").
   * While the unit's abilities are off (Ability Bind, bench, Forced Out) the event does nothing and is not counted:
   * a "first 1 times" trigger missed while bound still fires the next time after the bind (user 2026-12-04).
   * `team`: for "defeated", whose unit went down ("enemies" / "crew"); a condition without `team` reads as enemies.
   */
  private trigger(u: U, event: string, team?: "enemies" | "crew") {
    if (!this.abilityOn(u)) return;
    for (const a of u.abilities) {
      const c = triggerOf(a.e.condition);
      if (!c || lc(c.stat as string) !== lc(event)) continue;
      if (team && (lc(c.team as string | undefined).startsWith("crew") ? "crew" : "enemies") !== team) continue;
      if (a.busy || (c.count !== undefined && a.fired >= c.count)) continue; // (busy: it doesn't set itself off again)
      if (c !== a.e.condition && !this.cond(u, a.e.condition)) continue; // the conditions joined to it
      a.fired++;
      // a trigger can go off inside a special's effect (its DoT / hinderance lands): keep that effect's target count
      const n = this.lastTargetCount;
      a.busy = true;
      this.applyEffect(u, a.e, a.idx, a.fired, undefined, "trigger");
      a.busy = false;
      this.lastTargetCount = n;
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Conditions
  // -------------------------------------------------------------------------------------------------------------
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cond(u: U, c: any): boolean {
    const cmp = lc(c.comparator);
    const n = c.count ?? 0;
    switch (c.type as string) {
      case "time":
        if (cmp === "first") return this.t < (c.whole ? n + 1 : n) - 1e-9; // whole seconds [C game code 2026-12-30]
        if (cmp === "remaining") return BATTLE_LENGTH - this.t <= n + 1e-9;
        if (cmp === "after") return this.t >= (c.whole ? n + 1 : n) - 1e-9;
        return false;
      case "stat": {
        const pct = (u.hp / this.maxHp(u)) * 100;
        // the limit itself counts ("50% or less") [C game code 2026-12-30]
        return cmp === "above" ? pct >= n - 1e-9 : cmp === "below" ? pct <= n + 1e-9 : Math.abs(pct - n) < 0.5;
      }
      case "crew": case "enemies": {
        // composition ("N or more [Navy] crew members"): the whole team of 8, bench and KO'd included. Otherwise
        // ("N or more crew members remaining"): every unit not KO'd, bench included; the data's counts of 6-8
        // ("7 or more crew members remaining", 876) can't be met by the 5 field places alone [C from the data]
        const mine = c.type === "crew" ? u.side : other(u.side);
        const count = (s: Side) => {
          let k = 0;
          for (const x of this.sides[s]) if ((c.composition || x.where !== "dead") && (!c.targets?.length || c.targets.some((g: string) => matchesToken(x, g)))) k++;
          return k;
        };
        let v = count(mine);
        if (c.relative) v -= count(other(mine));
        if (cmp === "remaining") return this.sides[mine].filter((x) => x.where !== "dead").length <= n;
        // "more crew members remaining than enemies" has no count: strictly more, i.e. at least 1 more
        const need = c.relative && c.count === undefined && cmp === "more" ? 1 : n;
        // "differs": a gap of the count or more, either way (4701, 4703)
        return cmp === "more" ? v >= need : cmp === "less" ? v <= need : cmp === "differs" ? Math.abs(v) >= Math.max(1, n) : v === need;
      }
      case "character": {
        // "When Shanks is on your crew": anywhere on that team, field, bench, Forced Out or KO'd (user, 2026-11-13)
        const s = lc(c.team).startsWith("enem") ? other(u.side) : u.side; // the data has "enemies" and "enemy"
        return this.sides[s].some((x) => x !== u && hasFamily(x.rec, c.families ?? []));
      }
      case "defeat": return this.teamKos[u.side] >= n;
      case "debuff": return this.has(u, c.stat ?? c.attribute ?? "");
      case "multi": {
        const subs = (c.conditions ?? []) as Condition[];
        return lc(c.conjunction) === "or" ? subs.some((s) => this.cond(u, s)) : subs.every((s) => this.cond(u, s));
      }
      // "During Assault Rumble ..." (328 effect parts): only in that mode
      case "mode": return (this.mode === "assault" && lc(c.mode) === "assault rumble") || (this.mode === "gp" && lc(c.mode) === "grand party");
      case "trigger": return true;
      default:
        this.skip(`condition ${c.type}`);
        return false;
    }
  }

  private superReady(u: U): boolean {
    if (!u.superSp || u.superUsed || this.supersUsed[u.side] >= SUPERS_PER_TEAM) return false;
    const c = u.superSp.condition;
    const n = c.count ?? 0;
    switch (c.type) {
      // "After this character receives enemies' / crew members' Rumble Specials N times" (team "enemy" / "crew": 4615, 4634)
      case "specialreceived": return (lc((c as { team?: string }).team).startsWith("crew") ? u.cnt.specialReceivedCrew : u.cnt.specialReceived) >= n;
      case "dmgreceived": return u.cnt.dmgReceived >= n;
      case "dmgtaken": return u.cnt.dmgTaken >= n;
      case "heal": return u.cnt.healed >= n;
      case "special": return this.teamSpecials[lc(c.team).startsWith("enem") ? other(u.side) : u.side] >= n;
      case "time": return BATTLE_LENGTH - this.t <= n;
      case "dbfreceived": return (u.cnt.dbfReceived[c.attribute ?? ""] ?? 0) >= n;
      case "stat": return !!u.superMet || this.cond(u, c); // once met it stays met [C game code 2026-12-30]
      default: return false;
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Specials (section 10)
  // -------------------------------------------------------------------------------------------------------------
  private fireSpecial(u: U, target: U, isSuper: boolean) {
    const sp = isSuper ? u.superSp! : u.special!;
    const waiting = this.pendingBench.length;
    u.charge = 0;
    u.specials++;
    this.teamSpecials[u.side]++;
    if (this.mode === "gp") this.count(u.side, "specials");
    if (isSuper) { u.superUsed = true; this.supersUsed[u.side]++; }
    const use = u.specials;
    const ev = this.logOn ? this.log("special", `${u.uid} ${u.name} uses its ${isSuper ? "SUPER special" : "special"} (#${use})`, u, target) : undefined;
    // for the replay only (no effect on the battle): the walk up, which takes no battle time, from where it set off to
    // where it fires from
    if (ev) ev.walkUp = { from: { ...u.from }, to: { ...u.pos } };
    if (this.o.gameTime) {
      const s = CUT[this.speed];
      this.cutIn(isSuper ? "superSpecial" : "special", u.uid, `${u.name}: ${isSuper ? "super special" : "special"}`, s.intro + Math.max(1, sp.effects.length) * s.part + s.outro);
    }
    // units that went down shortly before keep falling through the special's stop: what their abilities gave ends before
    // its effects land [C capture 2026-12-31]
    if (this.units.some((o) => o.lingerUntil > this.t)) {
      for (const o of this.units) if (o.lingerUntil > this.t) o.lingerUntil = this.t;
      this.refreshAuras(); this.capHp();
    }
    this.fireParts(u, sp.effects, use, target, ev, isSuper);
    this.benchAfterSpecial(waiting);
  }
  /**
   * Bench entries after a special [C captures 2026-12-30]: units it KO'd are replaced TUNE.benchDelaySpecial after its
   * stop, by how many of that team went down. Entries already on their way when it began (`waiting` of them) wait for its
   * stop to end and come in right after it (6 of 6), and then so do the ones it KO'd (4 of 4).
   */
  private benchAfterSpecial(waiting: number) {
    if (waiting) { for (const p of this.pendingBench) p.t = Math.min(p.t, this.t + TICK); return; }
    for (const s of ["atk", "def"] as const) {
      const fallen = this.pendingBench.filter((p) => p.side === s);
      for (const p of fallen) p.t = this.t + TUNE.benchDelaySpecial[Math.min(fallen.length, TUNE.benchDelaySpecial.length) - 1]!;
    }
  }

  /** The effects of a special (or a GP burst) one after another, noting what each did for the replay's captions. */
  private fireParts(u: U, effects: Effect[], use: number, target: U | undefined, ev: BattleEvent | undefined, isSuper: boolean) {
    const hitBy = new Set<U>();
    const went: Effect[] = []; // effects that went off: condition met and someone to apply to
    const partKos: string[][] = []; // who each of those KO'd
    const partHp: Record<string, number>[] = []; // HP each of those changed (uid -> HP after it)
    const partTargets: string[][] = []; // who each of those landed on
    const partKinds: ("up" | "down" | "hit")[] = []; // what each did to them: helped, hindered, or damaged
    const everyone = [...this.sides.atk, ...this.sides.def];
    const hpBefore = new Map(everyone.map((x) => [x, x.hp]));
    const shieldBefore = new Map(everyone.map((x) => [x, x.shield]));
    const partShield: Record<string, number>[] = []; // shield each part changed (uid -> shield after it)
    const partShieldHit: Record<string, number>[] = []; // damage each part sent into a shield (uid -> damage)
    const partOut: string[][] = []; // who each part Forced Out
    const wasOut = new Set(everyone.filter((x) => x.where === "out"));
    this.firingSuper = isSuper;
    this.firing = true;
    const partOf = new Map<Effect, number>(); // the parts of one effect (its repeats, its stats) share a caption
    for (const { e, whole, idx } of singleParts(effects)) {
      if (e.condition && e.condition.type !== "trigger" && !this.cond(u, e.condition)) continue;
      const logged = this.events.length;
      const landed = this.applyEffect(u, e, idx, use, target, "special");
      for (const t of landed) hitBy.add(t);
      const changed: Record<string, number> = {};
      for (const x of everyone) if (x.hp !== hpBefore.get(x)) { changed[x.uid] = x.hp; hpBefore.set(x, x.hp); }
      const shieldChanged: Record<string, number> = {};
      for (const x of everyone) if (x.shield !== shieldBefore.get(x)) { shieldChanged[x.uid] = x.shield; shieldBefore.set(x, x.shield); }
      const intoShield: Record<string, number> = {};
      for (const x of this.events.slice(logged)) if (x.kind === "hit" && x.target && x.amount && /\(into Shield\)/.test(x.text)) intoShield[x.target] = (intoShield[x.target] ?? 0) + x.amount;
      const nowOut = everyone.filter((x) => x.where === "out" && !wasOut.has(x));
      for (const x of nowOut) wasOut.add(x);
      const known = partOf.get(whole);
      if (this.lastTargetCount > 0 && known !== undefined) {
        Object.assign(partHp[known]!, changed); Object.assign(partShield[known]!, shieldChanged);
        for (const [k, v] of Object.entries(intoShield)) partShieldHit[known]![k] = (partShieldHit[known]![k] ?? 0) + v;
        partOut[known]!.push(...nowOut.map((x) => x.uid));
        partKos[known]!.push(...this.events.slice(logged).filter((x) => x.kind === "ko" && x.target).map((x) => x.target!));
        for (const x of landed) if (!partTargets[known]!.includes(x.uid)) partTargets[known]!.push(x.uid);
      } else if (this.lastTargetCount > 0) {
        partOf.set(whole, went.length);
        went.push(whole);
        partShieldHit.push(intoShield);
        partOut.push(nowOut.map((x) => x.uid));
        partKos.push(this.events.slice(logged).filter((x) => x.kind === "ko" && x.target).map((x) => x.target!));
        partHp.push(changed);
        partShield.push(shieldChanged);
        partTargets.push(landed.map((x) => x.uid));
        partKinds.push(e.effect === "damage" && e.type !== "time" ? "hit" : e.effect === "debuff" || e.effect === "hinderance" || e.effect === "penalty" || e.effect === "damage" ? "down" : "up");
      } else if (partHp.length) { Object.assign(partHp[partHp.length - 1]!, changed); Object.assign(partShield[partShield.length - 1]!, shieldChanged); Object.assign(partShieldHit[partShieldHit.length - 1]!, intoShield); partOut[partOut.length - 1]!.push(...nowOut.map((x) => x.uid)); }
    }
    this.firingSuper = this.firing = false;
    if (ev) { ev.parts = effectLines(went); ev.partKos = partKos; ev.partHp = partHp; ev.partTargets = partTargets; ev.partKinds = partKinds; ev.partShield = partShield; ev.partShieldHit = partShieldHit; ev.partOut = partOut; } // one caption per effect that goes off
    for (const t of hitBy) if (t.side !== u.side) t.cnt.specialReceived++; else if (t !== u) t.cnt.specialReceivedCrew++;
  }

  /** Resolve targets of an effect (section 10 "Targets", 12b "Targeting"). */
  targetsOf(u: U, e: Effect & Record<string, any>, aim: U | undefined, address: [number, number] | undefined): U[] {
    const tg = (e.targeting ?? { targets: [] }) as Effect["targeting"] & Record<string, any>;
    // (a unit being revived, or for someone else's special one waiting on its death special, can't be reached [C game
    // code 2026-12-30]; without an `address` it is about who an ability's levels go to, which they keep)
    let pool = this.named(u, e).filter((x) => x.where === "field" && (x.hp > 0 || x.lastStand) && (!address || x === u || (this.t >= x.downUntil - 1e-9 && !(this.firing && x.lastStand))));
    if (isDot(e)) pool = pool.filter((x) => this.dotLevel(x) < TUNE.dotMaxLevel); // at the cap: no more
    if (tg.excludes?.length) pool = pool.filter((x) => !this.excluded(u, e, x));
    // "enemies with Paralysis and Damage Over Time": the data lists the statuses; a unit with any of them counts [A]
    if (tg.status) { const sts = ([] as unknown[]).concat(tg.status).map(String); pool = pool.filter((x) => sts.some((st) => this.has(x, st))); }
    return this.targetsRest(u, e, pool, aim, address);
  }

  /** Everyone an effect names (its side, tokens, families, self), wherever they are and whatever their HP. */
  private named(u: U, e: Effect & Record<string, any>): U[] {
    // (who is meant never changes during a battle: worked out once per unit and effect, perf 2026-12-30)
    let m = this.namedOf.get(u);
    if (!m) this.namedOf.set(u, (m = new Map()));
    let l = m.get(e);
    if (!l) m.set(e, (l = this.findNamed(u, e)));
    return l;
  }
  private namedOf = new Map<U, Map<Effect, U[]>>();
  private findNamed(u: U, e: Effect & Record<string, any>): U[] {
    const tg = (e.targeting ?? { targets: [] }) as Effect["targeting"] & Record<string, any>;
    const toks = (tg.targets ?? []).map(String).filter((x) => x.trim());
    const wantsEnemy = sideOf(e) === "enemies"; // one reading of sides for the simulator and the effect check (spec.ts)
    // a "family" written like a tag ("[Vegapunk]", 4544) is a tag
    const fams = ((tg.families ?? []) as string[]).filter((f) => !f.startsWith("["));
    const groups = [...toks.filter((x) => x !== "self" && x !== "crew" && x !== "enemies"), ...((tg.families ?? []) as string[]).filter((f) => f.startsWith("["))];
    let pool: U[];
    if (!toks.length && !tg.families?.length) pool = e.effect === "boon" || e.effect === "penalty" ? [u] : this.sides[wantsEnemy ? other(u.side) : u.side];
    else if (toks.length === 1 && toks[0] === "self" && !tg.families?.length) pool = [u];
    else {
      const side = this.sides[wantsEnemy ? other(u.side) : u.side];
      // "crew" / "enemies" next to named characters only names the side ("Broggy crew member", 32 effects): the whole
      // side only when nothing narrower is named
      const whole = !groups.length && !fams.length && (toks.includes("crew") || toks.includes("enemies"));
      pool = groups.length ? side.filter((x) => groups.some((g) => matchesToken(x, g))) : whole ? [...side] : [];
      if (fams.length) for (const x of side) if (!pool.includes(x) && hasFamily(x.rec, fams)) pool.push(x);
      if (toks.includes("self") && !pool.includes(u)) pool.push(u);
    }
    return pool;
  }

  /** `x` is left out by the effect's "excludes". */
  private excluded(u: U, e: Effect, x: U): boolean {
    return !!e.targeting?.excludes?.some((g) => (g === "self" ? x === u : matchesToken(x, String(g))));
  }

  /** Range, stat priority and count (targetsOf). */
  private targetsRest(u: U, e: Effect & Record<string, any>, pool: U[], aim: U | undefined, address: [number, number] | undefined): U[] {
    const tg = (e.targeting ?? { targets: [] }) as Effect["targeting"] & Record<string, any>;
    // range: always around the unit that acts, from where it stands [C game code; captures]
    if (e.range && u.where === "field") pool = pool.filter((x) => inRange(u.side, u.pos, x.pos, e.range!.direction, e.range!.size, farther(e) ? HIT_REACH : 1));
    const pr = tg.priority as string | undefined;
    const stat = tg.stat as string | undefined;
    if (pr && stat && (pr === "above" || pr === "below" || pr === "exactly")) {
      const v = (x: U) => (tg.percentage !== undefined ? (stat === "HP" ? (x.hp / this.maxHp(x)) * 100 : this.statOf(x, stat) * (stat === "Special CT" ? 100 : 1)) : this.statOf(x, stat));
      const lim = tg.percentage ?? tg.amount ?? 0;
      pool = pool.filter((x) => (pr === "above" ? v(x) > lim : pr === "below" ? v(x) < lim : Math.abs(v(x) - lim) < 1e-6 || (stat === "Special CT" && v(x) >= lim)));
    }
    const count = tg.count as number | undefined;
    // random rank over all units by fixed slot (section 1 rule 2): same picks whatever is alive
    const rank = (x: U) => (address ? this.dice.u("special", u.key, "rank", address[0], address[1], x.key) : x.key / 64);
    if (pr && stat && (pr === "highest" || pr === "lowest")) {
      const s = pr === "lowest" ? 1 : -1;
      if (count && heals(e)) pool = pool.filter((x) => this.missing(x) > 0); // a heal: only the hurt ones [C game code 2026-12-30]
      // a tie goes to the one nearest the user [C game code 2026-12-30; was: random]
      const near = (x: U) => (u.where === "field" ? Math.round(plainDist(u.pos, x.pos)) : 0);
      pool.sort((a, b) => s * (this.statOf(a, stat) - this.statOf(b, stat)) || near(a) - near(b) || rank(a) - rank(b));
      if (count) pool = pool.slice(0, count);
    } else if (count && pool.length > count) {
      pool.sort((a, b) => rank(a) - rank(b));
      pool = pool.slice(0, count);
      if (address && this.dice.log) this.dice.log.push({ stream: "special", unit: u.uid, what: `special#${address[0]}.${address[1]} random targets`, options: pool.length, value: 0 });
    }
    return pool;
  }

  /**
   * Apply one effect. `use` = which use of the special (1, 2, ...) or trigger firing; addresses the special stream.
   * Returns the units it landed on.
   */
  private applyEffect(u: U, e: Effect & Record<string, any>, idx: number, use: number, aim: U | undefined, via: "special" | "ability" | "trigger", only?: U): U[] {
    const special = via === "special";
    const addr: [number, number] | undefined = [special ? use : 1000 + use, (via === "special" ? 0 : 100) + idx];
    let targets = this.targetsOf(u, e, aim ?? (special ? undefined : undefined), addr);
    if (only) targets = targets.filter((x) => x === only);
    // levels from a trigger go to everyone it names, on the field or not (a unit that comes in later has them); a
    // "highest ATK" one to who was picked at the battle start [C game code 2026-12-31; was: whoever was on the field]
    if (via === "trigger" && (e.effect === "buff" || e.effect === "debuff") && e.attributes?.every((x) => LEVEL_ATTRS.has(x))) {
      const tg = e.targeting as Record<string, unknown> | undefined;
      const pick = u.abilities.find((a) => a.fixed && a.idx === idx)?.pick;
      if (pick) targets = pick.filter((x) => x.where !== "dead");
      else if (!e.range && !tg?.priority && !tg?.count && !tg?.status) targets = this.named(u, e).filter((x) => x.where !== "dead" && !this.excluded(u, e, x));
    }
    this.lastTargetCount = targets.length;
    if (special && e.effect === "damage" && e.type !== "time") for (const t of targets) if (t.side !== u.side) this.interrupt(t);
    const attrs = (e.attributes ?? []) as string[];
    const dur = e.duration ? e.duration : via === "special" ? Infinity : Infinity;
    const end = this.t + ticks(dur);
    const landed: U[] = [];
    const grp = {}; // this use of the effect
    // damage and heals fall off beyond the plain range (field.ts edgeShare)
    const share = (t: U) => (e.range && u.where === "field" ? edgeShare(u.side, u.pos, t.pos, e.range.direction, e.range.size) : 1);
    const chance = (t: U, what: string, p: number) => p >= 100 || this.dice.chance("special", u.key, u.uid, `${via}:${what}`, p / 100, addr[0], addr[1], t.key);
    switch (e.effect) {
      case "buff": case "debuff": {
        const sign = e.effect === "debuff" ? -1 : 1;
        for (const t of targets) {
          if (e.chance !== undefined && !chance(t, "buff", e.chance)) continue;
          if (sign < 0 && u.where !== "leader" && this.evades(t, "Stats Down", u, addr)) continue; // an ability's too [C game code 2026-12-30]
          for (const at of attrs) {
            if (at === "Shield") { this.addShield(t, TUNE.shieldPerLevel * (e.level ?? 1), end, special, special || u.where === "leader" ? undefined : u); continue; }
            if (LEVEL_ATTRS.has(at)) t.mods.push({ attr: at, level: sign * (e.level ?? 1), end, owner: via === "special" ? undefined : u, by: u, via: special && this.firingSuper ? "super" : via, grp });
          }
          if (sign < 0 && t.where === "field") for (const at of attrs) t.cnt.dbfReceived[at] = (t.cnt.dbfReceived[at] ?? 0) + 1;
          landed.push(t);
        }
        if (this.logOn && targets.length) this.log("effect", `${u.uid}: ${e.effect} ${attrs.join("/")} ${e.level ?? ""} -> ${targets.map((x) => x.uid).join(", ")}`, u);
        break;
      }
      case "damage": {
        const per = e.spread && targets.length ? 1 / targets.length : 1;
        let hit: U | undefined; // someone it hit
        for (const t of targets) {
          if (e.chance !== undefined && !chance(t, "damage", e.chance)) continue;
          if (e.type === "time") {
            if (this.blocked(t, "Damage Over Time", u, addr, special)) continue;
            t.statuses.push({ name: "Damage Over Time", end, level: e.level ?? 1 });
            if (this.mode === "gp" && t.side !== u.side) { this.count(u.side, "statusesApplied"); this.count(t.side, "statusesReceived"); }
            t.cnt.dbfReceived["Damage Over Time"] = (t.cnt.dbfReceived["Damage Over Time"] ?? 0) + 1;
            landed.push(t);
            // "The first N times this character receives Damage Over Time" (Dorry & Broggy 4664/4665, Reiju 3966/3967):
            // most DoT comes in this way (damage type "time"), not as a hinderance
            this.trigger(t, "receives Damage Over Time");
            continue;
          }
          const kind = e.type === "fixed" ? "Fixed Damage" : e.type === "cut" ? "Percentage Damage" : e.defbypass ? "Damage Ignoring DEF" : undefined;
          // the resistance to that kind of damage is part of the amount [C game code 2026-12-30]
          let keep = per;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          for (const r of t.resil as any[]) if (r.type === "dmgtype" && kind && r.attribute === kind) keep *= 1 - r.percentage / 100;
          let raw: number;
          let curve = false; // reduced by DEF
          if (e.type === "fixed") raw = (e.amount ?? 0) * keep;
          else if (e.type === "cut") raw = t.hp * (e.amount ?? 0) / 100 * keep;
          else if (e.type === "random") { // "between 100 and 2,100": a whole number, reduced by DEF [C game code 2026-12-30]
            const [lo, hi] = e.amountrange ?? [e.amount ?? 0, e.amount ?? 0];
            raw = Math.floor(lo + (hi - lo + 1) * this.dice.u("special", u.key, "randomDmg", addr[0], addr[1], t.key)) * keep;
            curve = true;
          } else { raw = this.atk(u) * (e.amount ?? 0) * keep; curve = !e.defbypass; }
          let d = Math.floor(raw + 1e-6);
          const part = share(t);
          if (part < 1) d = Math.floor(d * part);
          if (curve) d = Math.floor(d / (1 + this.def(t) ** 2 / DEF_K));
          d = this.factors(u, t, d);
          // Evade "Fixed Damage" / "Percentage Damage" / "Damage Ignoring DEF": the hit does 0 instead; specials only
          const evaded = special && !!kind && this.evades(t, kind, u, addr);
          this.logOn && this.log("hit", `${u.uid} special -> ${t.uid}: ${evaded ? `0 (evades ${kind})` : fmt(d)}${!evaded && t.shield > 0 && !e.defbypass ? " (into Shield)" : ""}`, u, t, evaded ? 0 : d);
          if (!evaded) {
            // at least 1; a boss in Break takes 0 percentage damage (user 2026-12-30). Only damage ignoring DEF goes past a
            // Shield [C game code 2026-12-30; was: fixed damage too]
            this.damage(u, t, d > 0 || t.zeroAt === undefined ? Math.max(1, d) : 0, { regular: false, reflect: true, shield: !e.defbypass, special: true });
            hit = t;
          }
          landed.push(t);
        }
        // "lands a hit" / "when dealing damage" counts special damage too: once per part of the special, however many
        // enemies it hits; Damage over Time doesn't count [C game code 2026-12-30]
        if (special && hit) {
          this.trigger(u, "hit");
          if (this.mode === "gp") { this.count(hit.side, "hitsReceived"); if (hit.side !== u.side) this.count(u.side, "hitsDealt"); }
        }
        break;
      }
      case "recharge": {
        const iv = e.interval ?? e["interva"] ?? e["interva:"]; // (one entry of the data has the key misspelled: 4587)
        const atOnce = e.type !== "Special CT" && !(iv && e.duration);
        // a special's heal at once is left out when nobody it names is hurt [C game code 2026-12-30]
        if (atOnce && special && !targets.some((t) => this.missing(t) > 0)) { this.lastTargetCount = 0; break; }
        for (const t of targets) {
          if (e.chance !== undefined && !chance(t, "recharge", e.chance)) continue;
          const a = e.amount ?? 0;
          if (e.type === "Special CT") { if (t.special) t.charge = Math.min(this.chargeNeed(t), t.charge + this.barShare(t, a)); }
          else {
            const amt = e.type === "RCV" ? a * this.rcv(u) : e.type === "percentage" ? (this.maxHp(t) * a) / 100 : a;
            if (!atOnce) { t.statuses.push({ name: "HoT", end, amount: amt, pct: iv, level: this.t + iv, owner: u }); this.nextPulse = Math.min(this.nextPulse, this.t + iv); }
            else this.heal(u, t, Math.floor(amt) * share(t), via === "special" ? "special" : "ability");
          }
          landed.push(t);
        }
        // "when healing": a special's or ability's heal at once too, once per part [C game code 2026-12-30]
        if (atOnce && landed.length) this.trigger(u, "heal"); // (a triggered heal too [C game code 2026-12-31])
        break;
      }
      case "hinderance": case "penalty": {
        for (const t of targets) {
          // a special's own-side stat penalty is a stat debuff too: Evade "Stats Down" stops it (user, 2026-11-13)
          const statPenalty = e.effect === "penalty" && attrs.some((at) => LEVEL_ATTRS.has(at) && at !== "Special CT");
          const penaltyEvaded = statPenalty && special && this.evades(t, "Stats Down", u, addr);
          for (const at of attrs) {
            if (e.effect === "penalty" && LEVEL_ATTRS.has(at) && at !== "Special CT") { if (penaltyEvaded) continue; t.mods.push({ attr: at, level: -(e.level ?? 1), end, by: u, via: special && this.firingSuper ? "super" : via, grp }); continue; }
            if (e.effect === "penalty" && at === "HP") {
              // it pays with its Shield first, and it counts as taking damage [C game code 2026-12-30]
              if (t.zeroAt === undefined) this.damage(undefined, t, t.hp - Math.max(1, Math.trunc(t.hp * (1 - (e.amount ?? 0) / 100))), { regular: false, reflect: false, shield: true });
              continue;
            }
            if (at === "Special CT") { // delay: a percentage of the bar
              // the one Evade that also works against abilities (e.g. Imu's passive rewind) (user, 2026-11-13)
              if (e.effect === "hinderance" && this.evades(t, "Special CT Delay", u, addr)) continue;
              // a resistance to it ("Completely evades Special CT delay", Saintess Gunko 4663; audit 2026-12-14)
              if (e.effect === "hinderance" && t.resil.some((r) => r.type === "debuff" && (r.attribute as string) === "Special CT Delay" && this.dice.chance("special", u.key, u.uid, "resist:Special CT Delay", ((r as { chance?: number }).chance ?? 100) / 100, addr[0], addr[1], t.key))) continue;
              if (e.effect === "hinderance" && e.chance !== undefined && !chance(t, at, e.chance)) continue;
              if (t.special) t.charge = Math.max(0, t.charge - this.barShare(t, e.amount ?? 0));
              // "After this character receives Special CT Delay 3 times" (super special, Yamato & Momonosuke 4476):
              // a delay that lands counts (a special's own-side penalty doesn't) (2026-12-04)
              if (e.effect === "hinderance") t.cnt.dbfReceived["Special CT Delay"] = (t.cnt.dbfReceived["Special CT Delay"] ?? 0) + 1;
              continue;
            }
            if (!HINDERANCES.has(at)) { this.skip(`${e.effect} ${at}`); continue; }
            const p = e.chance ?? 100; // the chance to land it (Paralysis included)
            if (e.effect === "hinderance") {
              if (!chance(t, at, p)) continue;
              if (at === "Damage Over Time" && this.dotLevel(t) >= TUNE.dotMaxLevel) continue;
              if (this.blocked(t, at, u, addr, special)) continue;
            }
            this.addStatus(t, at, end, e, u);
            t.cnt.dbfReceived[at] = (t.cnt.dbfReceived[at] ?? 0) + 1;
            if (this.mode === "gp" && t.side !== u.side) { this.count(u.side, "statusesApplied"); this.count(t.side, "statusesReceived"); }
            this.trigger(t, `receives ${at}`);
          }
          landed.push(t);
        }
        if (this.logOn && targets.length) this.log("effect", `${u.uid}: ${attrs.join("/")} -> ${targets.map((x) => x.uid).join(", ")}`, u);
        break;
      }
      case "boon": {
        for (const t of targets) {
          if (e.chance !== undefined && !chance(t, "boon", e.chance)) continue;
          for (const at of attrs) this.boon(u, t, at, e, end, special);
          landed.push(t);
        }
        // one group of Provokers per team: it ends on everyone this one doesn't name [C game code 2026-12-30]
        if (attrs.includes("Provoke") && targets.length) for (const x of this.sides[targets[0]!.side]) if (!targets.includes(x)) x.statuses = x.statuses.filter((s) => s.name !== "Provoke");
        break;
      }
      case "cleanse": {
        // one roll for the whole use [C game code 2026-12-30]
        if (e.chance !== undefined && !(e.chance >= 100 || this.dice.chance("special", u.key, u.uid, `${via}:cleanse`, e.chance / 100, addr[0], addr[1], u.key))) { this.lastTargetCount = 0; break; }
        for (const t of targets) {
          this.cleanse(u, t, attrs);
          t.statuses = t.statuses.filter((s) => !attrs.includes(s.name));
          landed.push(t);
        }
        break;
      }
      case "evade": {
        // one entry per kind: a second one adds its time, and the higher chance counts [C game code 2026-12-30]
        for (const t of targets) {
          const fresh: string[] = [];
          for (const at of attrs) {
            const on = t.statuses.find((s) => s.name === "Evade" && s.end > this.t + 1e-9 && s.attrs!.includes(at));
            if (!on) { fresh.push(at); continue; }
            on.attrs = on.attrs!.filter((x) => x !== at);
            t.statuses.push({ name: "Evade", end: Math.max(on.end, this.capped(on.end + end - this.t)), chance: Math.max(on.chance ?? 100, e.chance ?? 100), attrs: [at] });
          }
          if (fresh.length) t.statuses.push({ name: "Evade", end, chance: e.chance ?? 100, attrs: fresh });
          t.statuses = t.statuses.filter((s) => s.name !== "Evade" || s.attrs!.length);
          landed.push(t);
        }
        break;
      }
      default:
        this.skip(`effect ${e.effect}`);
    }
    return landed;
  }

  /** The stat downs of `t` a cleanse takes ("all": every stat; an enemy's special takes stat ups instead). */
  private cleansable(u: U, t: U, attrs: string[]): boolean {
    const down = t.side === u.side ? 1 : -1, all = attrs.includes("all");
    return t.mods.some((m) => m.level * down < 0 && m.end > this.t + 1e-9 && (all || attrs.includes(m.attr)))
      || Object.entries(t.aura).some(([at, l]) => l * down < 0 && (all || attrs.includes(at))) || t.statuses.some((s) => s.end > this.t + 1e-9 && attrs.includes(s.name));
  }
  /**
   * A cleanse [C game code 2026-12-30]: each effect behind a stat down on `t` is switched off as a whole, for everyone it is
   * on; an ability's too, until its condition fails and holds again. "all" is the game's "remove stat-reducing effects":
   * every stat down, but no binds, Paralysis, Confusion, Half Stats or DoT (user, 2026-12-14).
   */
  private cleanse(u: U, t: U, attrs: string[]) {
    const down = t.side === u.side ? 1 : -1, all = attrs.includes("all");
    const gone = t.mods.filter((m) => m.level * down < 0 && (all || attrs.includes(m.attr)));
    if (gone.length) for (const x of this.units) x.mods = x.mods.filter((m) => !gone.some((g) => g === m || (g.grp && g.grp === m.grp && g.attr === m.attr)));
    for (const g of this.abilityUnits()) for (const a of g.abilities) {
      if (!a.aura || !a.holds || (e0(a.e) > 0) === (down > 0) || !this.auraOn(g)) continue;
      const hit = (a.e.attributes ?? []).filter((at) => LEVEL_ATTRS.has(at) && (all || attrs.includes(at)) && !a.cut?.has(at));
      if (!hit.length || !(a.pick ?? this.targetsOf(g, a.e, undefined, undefined)).includes(t)) continue;
      for (const at of hit) (a.cut ??= new Set()).add(at);
      this.auraSig = "";
      this.auraDirty = true;
    }
  }

  private addStatus(t: U, at: string, end: number, e: Effect & Record<string, any>, u: U) {
    switch (at) {
      case "Forced Out": this.forceOut(t, e.duration ?? 5); return;
      case "Damage Over Time": t.statuses.push({ name: at, end, level: e.level ?? 1 }); return;
      case "Action Bind": // empties the turn gauge (a main boss's every place) [C game code 2026-12-30; was: it held]
        this.interrupt(t);
        t.gauge = 0;
        if (t.extra) t.extra.fill(0);
      // falls through
      case "Special Bind": case "Paralysis": case "Ability Bind": {
        // a second one adds its duration to the one still running: 5 s left + a 10 s bind = 15 s (user 2026-11-25;
        // Paralysis too, and at most TUNE.statusMax [C game code 2026-12-30])
        const on = t.statuses.find((s) => s.name === at && s.end > this.t + 1e-9);
        if (on) on.end = Math.max(on.end, this.capped(on.end + end - this.t));
        else t.statuses.push({ name: at, end: this.capped(end), owner: u });
        if (at === "Ability Bind") this.auraDirty = true;
        return;
      }
      case "Half Stats": case "Half ATK": case "Half DEF": case "Half SPD": case "Half RCV": this.addHalf(t, at, end, u); return;
      // a new Confusion or RCV Bind replaces the old one, longer or not [C game code 2026-12-30]
      default: this.replace(t, { name: at, end, owner: u });
    }
  }

  private replace(t: U, s: Status) { t.statuses = t.statuses.filter((x) => x.name !== s.name); t.statuses.push(s); }
  /** An end time at most TUNE.statusMax away; one that never ends stays. */
  private capped(end: number) { return end < Infinity ? Math.min(end, this.t + ticks(TUNE.statusMax)) : end; }

  /** Half Stats: each halved stat has its own time, and a second one adds to it [C game code 2026-12-30; was: the longest
   *  counted]. "Half Stats" holds the time all four share; what a stat has beyond it stays under its own name. */
  private addHalf(t: U, at: string, end: number, u: U) {
    const left = (name: string) => t.statuses.reduce((m, s) => (s.name === name && s.end > this.t + 1e-9 ? Math.max(m, s.end) : m), this.t);
    const all = left("Half Stats");
    const ends = HALF_ONE_STAT.map((h) => Math.max(all, left(h)) + (at === "Half Stats" || at === h ? end - this.t : 0));
    const shared = Math.min(...ends);
    t.statuses = t.statuses.filter((s) => s.name !== "Half Stats" && !HALF_ONE_STAT.includes(s.name));
    if (shared > this.t + 1e-9) t.statuses.push({ name: "Half Stats", end: shared, owner: u });
    HALF_ONE_STAT.forEach((h, i) => { if (ends[i]! > shared + 1e-9) t.statuses.push({ name: h, end: ends[i]!, owner: u }); });
  }

  private boon(u: U, t: U, at: string, e: Effect & Record<string, any>, end: number, special = false) {
    switch (at) {
      case "Haste": t.haste = true; t.hasteAt = this.t; this.relist(); return;
      case "Provoke": // the time adds up [C game code 2026-12-30]
        this.replace(t, { name: "Provoke", end: this.capped((this.status(t, "Provoke")?.end ?? this.t) + end - this.t) }); this.trigger(t, "receives Provoke"); return; // Ju Peter (Assault): "after receiving Provoke"
      case "Counter": this.replace(t, { name: "Counter", end, amount: e.amount ?? 1 }); return;
      case "Damage Reflect": this.replace(t, { name: "Damage Reflect", end, pct: e.percentage ?? 0, amount: e.amount ?? 0 }); return;
      case "Revive": // a group Revive ability is a shared pool (revivePools), not one revive per target
        if (u.abilities.some((a) => a.e === e) && isGroupRevive(e)) return;
        t.revives = Math.max(t.revives, e.repeat ?? 1); this.revivePct.set(t, e.amount ?? 50); return;
      case "On Death": t.onDeath = Math.max(t.onDeath, e.repeat ?? 1); return;
      case "Shield": this.addShield(t, TUNE.shieldPerLevel * (e.level ?? 1), end, special, special || u.where === "leader" ? undefined : u); return;
      case "Switch": {
        const sw = String((e.targeting as Record<string, unknown> | undefined)?.["switch"] ?? "1st");
        this.switchOut(t, subIndex(sw));
        return;
      }
      default:
        // "Reduce Special Bind ... for 20 seconds" cuts 20 s off the bind running now: 28 s left → 8 s, 15 s → gone.
        // Not an immunity: a bind landing afterwards runs its full time (user 2026-12-14).
        if (HINDERANCES.has(at) || at === "Silence") {
          const cut = e.duration ?? 0;
          let gone = false;
          for (const s of t.statuses) if (s.name === at && s.end > this.t + 1e-9) { s.end -= cut; if (s.end <= this.t + 1e-9) gone = true; }
          if (gone) {
            t.statuses = t.statuses.filter((s) => !(s.name === at && s.end <= this.t));
            if (at === "Ability Bind") this.auraDirty = true;
          }
          return;
        }
        this.skip(`boon ${at}`);
    }
  }

  /** A hinderance is stopped by debuff resilience, an immunity or (from a special only) an Evade (section 10). */
  private blocked(t: U, at: string, u: U, addr: [number, number], evadable: boolean): boolean {
    if (this.has(t, `Immune: ${at}`)) return true;
    // (Cracker 3600 resists Special Bind only below 50% HP)
    for (const r of t.resil) if (r.type === "debuff" && r.attribute === at && (!r.condition || this.cond(t, r.condition)) && this.dice.chance("special", u.key, u.uid, `resist:${at}`, r.chance / 100, addr[0], addr[1], t.key)) return true;
    return evadable && this.evades(t, at, u, addr);
  }
  /**
   * Evade (user, 2026-11-13): while it lasts, each time `what` tries to land on `t` the Evade's chance is rolled; on
   * success it doesn't land ("Stats Down": no new stat debuff, the ones already on stay; a hinderance isn't applied;
   * "Fixed Damage" / "Percentage Damage" / "Damage Ignoring DEF": the hit does 0). `hit` numbers the repeats of one hit.
   */
  private evades(t: U, what: string, u: U, addr: [number, number], hit = 0): boolean {
    for (const s of t.statuses) {
      if (s.name !== "Evade" || s.end <= this.t || !evadeCovers(s.attrs, what)) continue;
      if (this.dice.chance("special", u.key, u.uid, hit ? `evade:${what}#${hit}` : `evade:${what}`, (s.chance ?? 100) / 100, addr[0], addr[1], t.key)) {
        this.logOn && this.log("effect", `${t.uid} evades ${what} from ${u.uid}`, u, t);
        return true;
      }
    }
    return false;
  }

  private skip(what: string) { this.unsupported[what] = (this.unsupported[what] ?? 0) + 1; }

  // -------------------------------------------------------------------------------------------------------------
  // Output
  // -------------------------------------------------------------------------------------------------------------
  private cutIn(kind: CutIn["kind"], actor: string | undefined, text: string, length: number) {
    this.cutIns.push({ kind, t: this.t, wall: this.t + this.wall, length, actor, text });
    this.wall += length;
  }

  private log(kind: BattleEvent["kind"], text: string, actor?: U, target?: U, amount?: number): BattleEvent | undefined {
    if (!this.logOn) return undefined;
    const ev: BattleEvent = { t: this.t, wall: this.o.gameTime ? this.t + this.wall : undefined, kind, text, actor: actor?.uid, target: target?.uid, amount };
    this.events.push(ev);
    return ev;
  }

  /**
   * Where a stat's net level comes from, for the replay's breakdown: aura parts (abilities, rules; refreshAuras) and
   * the timed levels, one entry per source (same source and end merged). The levels sum to `net`; anything left over
   * shows as "Other" (nothing should be: lv() has no cap).
   */
  private sourcesOf(u: U, at: string, net: number): BuffSource[] {
    const out: BuffSource[] = [];
    const add = (s: BuffSource) => {
      const same = out.find((x) => x.label === s.label && x.kind === s.kind && (x.remaining === undefined ? s.remaining === undefined : s.remaining !== undefined && Math.abs(x.remaining - s.remaining) < 1e-6));
      if (same) same.level += s.level; else out.push(s);
    };
    for (const a of u.auraSrc ?? []) if (a.attr === at) add({ level: a.level, kind: a.kind, from: a.from?.uid, label: a.label });
    for (const m of u.mods) {
      if (m.attr !== at || m.end <= this.t + 1e-9 || m.owner?.abOff) continue;
      const how = m.via === "super" ? "super special" : m.via === "special" ? "special" : m.via === "trigger" ? "ability (triggered)" : "ability";
      add({
        level: m.level, kind: !m.by ? "other" : m.via === "special" || m.via === "super" ? "special" : "ability", from: m.by?.uid,
        label: m.by ? `${m.by.uid} ${m.by.name}: ${how}` : "Other", remaining: Number.isFinite(m.end) ? m.end - this.t : undefined,
      });
    }
    let sum = 0;
    for (const s of out) sum += s.level;
    if (Math.abs(net - sum) > 1e-9) out.push({ level: net - sum, kind: "other", label: "Other" });
    return out.filter((s) => s.level !== 0);
  }

  private snapshot() {
    const units: UnitSnapshot[] = this.units.map((u) => {
      const buffs: Record<string, number> = {};
      const buffEnds: Record<string, number> = {};
      const buffSources: Record<string, BuffSource[]> = {};
      for (const at of LEVEL_ATTRS) {
        const l = this.lv(u, at);
        if (!l) continue;
        buffs[at] = l;
        // seconds until the soonest timed part of it ends (abilities and rules have none)
        let soon = Infinity;
        for (const m of u.mods) if (m.attr === at && m.end > this.t + 1e-9 && Number.isFinite(m.end)) soon = Math.min(soon, m.end - this.t);
        if (Number.isFinite(soon)) buffEnds[at] = soon;
        buffSources[at] = this.sourcesOf(u, at, l);
      }
      return {
        uid: u.uid, x: u.pos.x, y: u.pos.y, hp: u.zeroAt !== undefined ? 0 : Math.max(0, u.hp), maxHp: this.maxHp(u),
        ct: u.special ? Math.min(u.charge, this.chargeNeed(u)) : 0, ctMax: u.special ? this.chargeNeed(u) : 0,
        state: u.where === "dead" ? "dead" : u.where === "bench" ? "bench" : u.where === "out" ? "forced" : u.act || u.phase !== "idle" ? "acting" : "idle",
        targetUid: u.act && u.act.kind !== "heal" ? u.act.target.uid : undefined,
        // in position: from 0.2 s after arriving until it leaves (the game's attack strip shows then [M])
        engaged: !!u.act && (u.act.kind === "attack" || u.act.kind === "confused") && this.t >= u.act.arrive - 1e-9 && this.t < u.act.leaveAt,
        shield: u.shield, gauge: u.gauge, superReady: this.superReady(u),
        activity: u.lastStand && u.where === "field" ? (u.act ? `Death special ${u.act.target.uid}` : "Waiting to use its death special")
          : u.act && u.act.dotEnd !== undefined && this.t >= u.act.arrive - 1e-9 && this.t < u.act.dotEnd - 1e-9 ? `Damage over Time (then ${u.act.kind === "heal" ? "healing" : "attacking"} ${u.act.target.uid})`
          : u.act?.lost && this.t >= u.act.arrive - 1e-9 ? "Paralyzed"
          : !u.act && this.has(u, "Action Bind") ? "Action Bound"
          : u.act ? `${u.act.kind === "special" ? "Special" : u.act.kind === "heal" ? "Healing" : "Attacking"} ${u.act.target.uid}` : u.attackedBy ? "Being attacked" : u.phase === "back" ? "Returning" : "",
        occupied: !this.free(u),
        buffs,
        buffEnds,
        buffSources,
        outFor: u.where === "out" ? Math.max(0, u.outUntil - this.t) : undefined,
        stats: { atk: this.atk(u), def: this.def(u), spd: this.spd(u), rcv: this.rcv(u) },
        // an Evade lists what it covers by the site's names ("Stats Down", "Half Stats", "Damage Ignoring DEF" ...)
        statuses: u.statuses.filter((s) => s.end > this.t + 1e-9).map((s) => ({ attr: s.name, remaining: Number.isFinite(s.end) ? s.end - this.t : 999, level: s.level, chance: s.chance !== undefined ? s.chance / 100 : undefined, ...(s.name === "Evade" ? { evades: [...(s.attrs ?? [])] } : {}) })),
      };
    });
    const queue = this.nextColumn().slice(0, 5).map((u) => u.uid);
    const supersLeft = { atk: SUPERS_PER_TEAM - this.supersUsed.atk, def: SUPERS_PER_TEAM - this.supersUsed.def };
    const gp = this.mode === "gp" ? Object.fromEntries(Object.entries(this.gp).map(([s, g]) => [s, { progress: this.gpProgress(s as Side), need: g!.need, uses: g!.uses }])) : undefined;
    // Assault Rumble: the Damage Score so far (the game shows it during the battle), as the outcome counts it
    const score = this.mode === "assault" ? this.units.reduce((s, u) => s + (u.side === "def" ? u.scoreDmg ?? 0 : 0), 0) : undefined;
    this.frames.push({ t: this.o.gameTime ? this.t + this.wall : this.t, clock: this.t, units, queue, supersLeft, ...(gp ? { gp } : {}), ...(score !== undefined ? { score } : {}) });
  }
}

// ---------------------------------------------------------------------------------------------------------------
type Ef = Effect & Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
function other(s: Side): Side { return s === "atk" ? "def" : "atk"; }
function clamp01(x: number) { return x < 0 ? 0 : x > 1 ? 1 : x; }
function addLv(m: Record<string, number>, at: string, l: number) { m[at] = (m[at] ?? 0) + l; }
/** "Rule: ATK +4 for QCK (last 30 s)": a battle rule's buff, for buffSources. */
function ruleLabel(r: GlobalRule, b: { attr: string; level: number }): string {
  if (r.effect.kind === "game") return `Rule: ${b.attr} ${b.level >= 0 ? "+" : ""}${b.level} (${GAME_RULES[r.effect.id]?.text ?? "game rule"})`;
  const v = r.target.value;
  const who = r.target.by === "all" ? "everyone" : r.target.by === "style" ? `${v}-Style` : r.target.by === "tag" ? `[${v.replace(/ \/ Devil Fruit User$/, "").replace(/^Former \/ /, "")}]` : v;
  return `Rule: ${b.attr} ${b.level >= 0 ? "+" : ""}${b.level} for ${who}${r.lastSeconds !== undefined ? ` (last ${r.lastSeconds} s)` : ""}`;
}
/** A condition in a few words ("HP below 50%", "first 40 s", "5+ [Navy] on the team"), for buffSources labels. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function shortCond(c: any): string {
  const n = c.count;
  const cmp = lc(c.comparator);
  const tg = c.targets?.length ? ` ${c.targets.map(String).map((x: string) => x.trim()).join("/")}` : "";
  switch (c.type as string) {
    case "time": return cmp === "first" ? `first ${n} s` : cmp === "remaining" ? `last ${n} s` : `after ${n} s`;
    case "stat": return `HP ${cmp === "above" ? "above" : cmp === "below" ? "below" : "at"} ${n}%`;
    case "crew": case "enemies": {
      const who = c.type === "crew" ? "crew" : "enemies";
      if (cmp === "remaining") return `${n} or fewer ${who} left`;
      if (cmp === "differs") return `${n ?? 1}+ more or fewer ${who} left`;
      if (c.relative) return n === undefined ? (cmp === "exactly" ? "even numbers left" : `more ${who} left`) : `${n}+ more ${who} left`;
      const k = cmp === "more" ? `${n}+` : cmp === "less" ? `${n} or fewer` : `exactly ${n}`;
      return c.composition ? `${k}${tg} ${who === "crew" ? "on the team" : "enemies on their team"}` : `${k}${tg} ${who} left`;
    }
    case "character": return `with ${(c.families ?? []).join(" or ")}${lc(c.team).startsWith("enem") ? " as an enemy" : ""}`;
    case "defeat": return `after ${n} KOs`;
    case "debuff": return `while it has ${c.stat ?? c.attribute ?? "?"}`;
    case "multi": return ((c.conditions ?? []) as unknown[]).map(shortCond).join(lc(c.conjunction) === "or" ? " or " : " and ");
    default: return "conditional";
  }
}
/**
 * The Evade kinds whose Evade "Half Stats" also covers: the data has no separate Evade kind for them, so Half Stats
 * evades them all (user, 2026-11-13; scripts/check-effects.ts reports it if such an Evade kind ever appears).
 */
export const HALF_ONE_STAT = ["Half ATK", "Half DEF", "Half SPD", "Half RCV"];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
/** An aura's sign: 1 raises stats, -1 lowers them. */
const e0 = (e: Effect) => (e.effect === "buff" ? 1 : -1);
const shieldSum = (parts: ShieldPart[]) => parts.reduce((n, p) => n + (p.owner?.abOff ? 0 : p.left), 0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function hasStatCond(c: any): boolean { return !!c && (c.type === "stat" || !!c.conditions?.some(hasStatCond)); }
/** An Evade status with these kinds covers `what`. */
function evadeCovers(attrs: string[] | undefined, what: string): boolean {
  if (!attrs) return false;
  return attrs.includes(what) || (HALF_ONE_STAT.includes(what) && attrs.includes("Half Stats"));
}
function targetsSelf(e: Effect) { const t = e.targeting?.targets ?? []; return !t.length || (t.length === 1 && t[0] === "self"); }
/** An ability's Revive for others / a group (a team pool, revivePools); trigger and on-arrival ones stay as before. */
function isGroupRevive(e: Effect): boolean {
  const tg = e.targeting as (Effect["targeting"] & Record<string, any>) | undefined;
  return e.effect === "boon" && !!e.attributes?.includes("Revive") && !triggerOf(e.condition) && !(e as Ef).onArrival
    && (!targetsSelf(e) || !!tg?.families?.length);
}

/** Resilience attribute (color / class / all) matches a unit. Dual units have no color. */
/** `owner`'s Rumble key damage bonus applies against `other` (its key pair; without one, its damage resilience). */
function keyVs(owner: U, other: U): boolean {
  const vs = owner.keyB?.vs;
  return vs ? vs.some((a) => matchesAttr(other, a)) : owner.resil.some((r) => r.type === "damage" && matchesAttr(other, r.attribute));
}
function matchesAttr(u: U, attr: string | undefined): boolean {
  if (!attr || attr === "all") return true;
  return u.rec.color === attr || (u.rec.classes as string[]).includes(attr);
}

/** Token matches never change during a battle: cached per unit record. */
const TOKEN_CACHE = new WeakMap<UnitRecord, Map<string, boolean>>();
export function matchesToken(u: U, tok: string): boolean {
  let m = TOKEN_CACHE.get(u.rec);
  if (!m) { m = new Map(); TOKEN_CACHE.set(u.rec, m); }
  let v = m.get(tok);
  if (v === undefined) { v = matchesTokenRaw(u, tok); m.set(tok, v); }
  return v;
}

/**
 * A target / condition token (docs/TAGS.md). Every form found in the data (2026-11-13):
 * - one name: color "[STR]", class "Slasher" (also "[Free Spirit]"), style "ATK-Style", tag "[Straw Hat Pirates]" / "Giant";
 * - several names in one token are ALL required (the site: "to [PSY] [Straw Hat Pirates] crew members"): "[PSY] Powerhouse",
 *   "DEF-Style [Straw Hat Pirates]", "[QCK] [Logia-type]"; "/" is either-or in one place: "Cerebral/Free Spirit [Straw Hat Pirates]";
 * - a comma list is either-or (the site's "[Elbaph Arc], [Straw Hat Pirates] crew members", "5 or more Powerhouse, Fighter crew members");
 * - the words "enemies" / "crew" only name the side ("Cerebral enemies", "[INT] enemies"); a missing "]" is tolerated.
 */
function matchesTokenRaw(u: U, tok: string): boolean {
  return tok.split(",").map((x) => x.trim()).filter(Boolean).some((term) => matchesTerm(u, term));
}
const SIDE_WORDS = new Set(["enemies", "enemy", "crew", "members", "member", "characters", "character"]);
function matchesTerm(u: U, term: string): boolean {
  if (matchesName(u, term)) return true; // a whole name, brackets or not
  const need: string[][] = []; // each entry: alternatives, one of which must match
  const rest = term.replace(/\[([^\]]*)\]?/g, (_, n: string) => { need.push([n]); return " "; });
  for (const w of rest.replace(/Free Spirit/g, "Free_Spirit").split(/\s+/)) {
    if (!w || SIDE_WORDS.has(w.toLowerCase())) continue;
    need.push(w.split("/").filter(Boolean).map((x) => x.replace(/_/g, " ")));
  }
  return need.length > 0 && need.every((alts) => alts.some((n) => matchesName(u, n)));
}
const CLASS_NAMES = new Set(["Fighter", "Slasher", "Shooter", "Striker", "Driven", "Free Spirit", "Cerebral", "Powerhouse"]);
/** One name: color, class, style or tag. */
function matchesName(u: U, raw: string): boolean {
  const n = raw.replace(/^\[|\]$/g, "").trim();
  if (!n) return false;
  if (/^(STR|DEX|QCK|PSY|INT)$/.test(n)) return u.rec.color === `[${n}]`; // dual units have no color
  if (n.endsWith("-Style")) return u.rec.style === n.slice(0, -6);
  if (CLASS_NAMES.has(n)) return (u.rec.classes as string[]).includes(n);
  return hasTag(u.rec, n);
}
/**
 * A named character ("Broggy crew member", "When Shanks is on your crew"). The kits spell some names differently from
 * the database's families: "Edward Newgate (Whitebeard)" (family "Edward Newgate"), "Senor Pink" ("Señor Pink"),
 * "Lao G." ("Lao G"), "Kuween" (family "Kyuin", unit name "Kuween"), "Don Krieg" ("Krieg"). So: either part of
 * "X (Y)", accents and dots ignored, against the unit's families or its short name. A VS form has only its chosen
 * half's names (`ownFamilies`): 4529.2 Nusjuro is not "Roronoa Zoro" here, although both names count for team
 * legality (user, 2026-11-13).
 */
const normName = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\./g, "").replace(/\s+/g, " ").trim().toLowerCase();
const FAMILY_CACHE = new WeakMap<UnitRecord, Set<string>>();
/** The names a condition asks for, each "X (Y)" as both parts, normalized: cached per list (the lists are the kits' own,
 *  so the same array every time; perf 2026-12-22, same result as normalizing on every call). */
const QUERY_CACHE = new WeakMap<readonly string[], string[]>();
function queryNames(names: readonly string[]): string[] {
  let q = QUERY_CACHE.get(names);
  if (!q) {
    q = [];
    for (const n of names) {
      const m = /^(.*?)\s*\((.*)\)\s*$/.exec(n);
      for (const x of m ? [m[1]!, m[2]!] : [n]) if (x) q.push(normName(x));
    }
    QUERY_CACHE.set(names, q);
  }
  return q;
}
export function hasFamily(rec: UnitRecord, names: readonly string[]): boolean {
  let own = FAMILY_CACHE.get(rec);
  if (!own) { own = new Set([...(rec.ownFamilies ?? rec.families), shortName(rec.name)].map(normName)); FAMILY_CACHE.set(rec, own); }
  for (const x of queryNames(names)) if (own.has(x)) return true;
  return false;
}

/**
 * A tag by the name the game's text uses. The database merges some tags with a qualifier: "[Navy]" is stored as
 * "Former / Navy", "[Royalty]" as "Former / Royalty", "[Logia-type]" as "Logia-type / Devil Fruit User"; so a name
 * matches a stored tag that equals it or has it as one of its " / " parts. Exact parts only: "[Giant]" is not
 * "Ancient Giant" or "Giant Pirate Crew" (user), "[Zoan-type]" is not "Mythical Zoan-type", "[Navy]" is not "Navy Admiral".
 */
export function hasTag(rec: UnitRecord, name: string): boolean {
  const k = name.trim().toLowerCase();
  for (const t of rec.tags) {
    const l = t.toLowerCase();
    if (l === k) return true;
    if (l.includes(" / ") && l.split(" / ").some((p) => p.trim() === k)) return true;
  }
  return false;
}

/** Run one battle. */
export function simulateBattle(db: { byId: Map<number, UnitRecord> }, atk: TeamConfig, def: TeamConfig, o: SimOptions): SimResult {
  return new Battle(db, atk, def, o).run();
}
