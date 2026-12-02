/**
 * The full Grand Party (docs/GP_FULL_PLAN.md, user 2026-12-01): each side has 3 teams, in match order, and one GP
 * leader for all three. The game makes the leader one of the 24 units (its team and place are shown, even on a hidden
 * team); "Leader isn't on my teams" (`leader.free`) keeps a leader of its own, as the one-match version always did.
 * The opponent's teams can be hidden (nothing shown but the leader, if it's on one).
 *
 * The One match view reads match k of the setup: its two teams, each carrying a copy of its side's leader.
 */
import type { UnitRecord } from "../data/schema";
import { clashReason, shortName } from "./team";
import { AUTHORS_MAX, cleanAuthor, cleanTitle } from "./teamCode";
import type { GpAt, GpLeaderConfig, MemberConfig, Side, TeamConfig } from "./types";

type Db = { byId: Map<number, UnitRecord> };

export const GP_MATCHES = 3;

/** One side of a Grand Party: its 3 teams in match order and its leader. */
export interface GpSideParty {
  teams: TeamConfig[];
  leader?: GpLeaderConfig;
  /** Opponent: which teams are hidden ("???" in the game). */
  hidden?: boolean[];
  /** Full GP runs: each team's launch plan (by team, so it moves with it): once full and not before this many s, or
   *  never (saving it for the next match); unset / null: as soon as it's full. */
  plan?: (GpPlan | null)[];
  /** Opponent teams on "best": the launch time found worst for you (Run the GP searches it first). */
  planFound?: (GpAt | null)[];
}
/** A team's launch plan in the full GP: a time (once full, not before), "never", or (theirs) "best": the time that's
 *  worst for you, searched before each GP run (user 2026-12-01: assume they launch at their best). */
export type GpPlan = GpAt | "best";

/** Both sides, which match the One match view shows, and which view is on. */
export interface GpSetup {
  atk: GpSideParty;
  def: GpSideParty;
  /** The match the One match view shows (0-2). */
  match: number;
  view: "one" | "full";
}

const blank = (): TeamConfig => ({ members: Array.from({ length: 8 }, () => null) });
const pad8 = (t: TeamConfig): TeamConfig => ({ ...t, members: Array.from({ length: 8 }, (_, i) => t.members[i] ?? null) });

/** A side's party with exactly 3 teams of 8 places. */
export function fixSide(s: Partial<GpSideParty> | undefined, fallback?: TeamConfig): GpSideParty {
  const teams = Array.from({ length: GP_MATCHES }, (_, k) => pad8(s?.teams?.[k] ?? (k === 0 && fallback ? fallback : blank())));
  const out: GpSideParty = { teams, ...(s?.leader ? { leader: s.leader } : {}), ...(s?.plan ? { plan: s.plan } : {}), ...(s?.planFound ? { planFound: s.planFound } : {}), ...(s?.hidden?.some(Boolean) ? { hidden: Array.from({ length: GP_MATCHES }, (_, k) => !!s.hidden![k]) } : {}) };
  // an older single team's leader becomes the side's
  if (!out.leader) { const l = teams.map((t) => t.leader).find(Boolean); if (l) out.leader = l; }
  return syncLeader(out);
}

/** The leader's unit on the teams, by its place, else the first unit with its id (it moved). */
function findLeader(s: GpSideParty, l: GpLeaderConfig): { team: number; place: number } | undefined {
  const at = l.at;
  if (at && s.teams[at.team]?.members[at.place]?.unitId === l.member.unitId) return at;
  for (let k = 0; k < s.teams.length; k++) {
    const p = s.teams[k]!.members.findIndex((m) => m?.unitId === l.member.unitId);
    if (p >= 0) return { team: k, place: p };
  }
  return undefined;
}

/**
 * The side's leader matched to its unit on the teams (its build is that unit's, unless it's free), and a copy on
 * each team (the simulator reads the team's `leader`).
 */
export function syncLeader(s: GpSideParty): GpSideParty {
  let l = s.leader;
  if (l && !l.free) {
    const at = findLeader(s, l);
    if (at) {
      const m = s.teams[at.team]!.members[at.place]!;
      l = { ...l, at, member: { ...m } };
    } else {
      const { at: _gone, ...rest } = l;
      void _gone;
      l = rest;
    }
  }
  return { ...s, ...(l ? { leader: l } : {}), teams: s.teams.map((t) => ({ ...t, leader: l })) };
}

/** Team k replaced (an edit in the One match view; a leader picked there becomes the side's). */
export function withTeam(s: GpSideParty, k: number, team: TeamConfig): GpSideParty {
  const teams = s.teams.map((t, i) => (i === k ? pad8(team) : t));
  let leader = s.leader;
  const tl = team.leader;
  if (JSON.stringify(tl) !== JSON.stringify(s.teams[k]?.leader)) {
    leader = tl;
    // a leader picked from this team: where it is (a pick from another team says where: `at`)
    if (tl && !tl.free && !tl.at) {
      const p = team.members.findIndex((m) => m?.unitId === tl.member.unitId);
      if (p >= 0) leader = { ...tl, at: { team: k, place: p } };
    }
  } else if (leader && !leader.free && leader.at?.team === k) {
    // the leader's unit edited (its build) or moved on its team
    const p = team.members[leader.at.place]?.unitId === leader.member.unitId ? leader.at.place : team.members.findIndex((m) => m?.unitId === leader!.member.unitId);
    if (p >= 0) leader = { ...leader, at: { team: k, place: p } };
  }
  return syncLeader({ ...s, teams, ...(leader ? { leader } : { leader: undefined }) });
}

/** Two teams swapped (the leader goes with its team; hidden flags too). */
export function swapTeams(s: GpSideParty, i: number, j: number): GpSideParty {
  const teams = [...s.teams];
  [teams[i], teams[j]] = [teams[j]!, teams[i]!];
  const hidden = s.hidden ? [...s.hidden] : undefined;
  if (hidden) [hidden[i], hidden[j]] = [hidden[j]!, hidden[i]!];
  const plan = s.plan ? Array.from({ length: GP_MATCHES }, (_, k) => s.plan![k] ?? null) : undefined;
  if (plan) [plan[i], plan[j]] = [plan[j]!, plan[i]!];
  const found = s.planFound ? Array.from({ length: GP_MATCHES }, (_, k) => s.planFound![k] ?? null) : undefined;
  if (found) [found[i], found[j]] = [found[j]!, found[i]!];
  const at = s.leader?.at;
  const leader = s.leader && at ? { ...s.leader, at: { ...at, team: at.team === i ? j : at.team === j ? i : at.team } } : s.leader;
  return syncLeader({ ...s, teams, ...(hidden ? { hidden } : {}), ...(plan ? { plan } : {}), ...(found ? { planFound: found } : {}), ...(leader ? { leader } : {}) });
}

/** The leader set to a unit on the teams (`at`), or a unit of its own (`free`). */
export function pickLeader(s: GpSideParty, pick: { at: { team: number; place: number } } | { free: MemberConfig }): GpSideParty {
  const keep = { abilityLevel: s.leader?.abilityLevel, burstLevel: s.leader?.burstLevel, boost: s.leader?.boost };
  if ("free" in pick) return syncLeader({ ...s, leader: { ...keep, member: { ...pick.free }, free: true } });
  const m = s.teams[pick.at.team]?.members[pick.at.place];
  if (!m) return s;
  return syncLeader({ ...s, leader: { ...keep, member: { ...m }, at: pick.at } });
}

/**
 * Units that may not be on two of a side's teams (user 2026-12-01). The same unit can't be used twice, but lower
 * evolutions and other arts of a character can be on different teams. Some multi-character units can't either: one
 * box unit that the game shows as several versions (Luffy & Bonney, Luffy & Zoro & Sanji). [Which ids those are:
 * open; listed here as they're found.]
 */
export const SAME_COPY_GROUPS: number[][] = [];
const sameCopy = (a: number, b: number) => SAME_COPY_GROUPS.some((g) => g.includes(a) && g.includes(b));

/** Why two units can't be on two different teams of one side, or undefined. */
export function crossTeamClash(db: Db, a: MemberConfig, b: MemberConfig): string | undefined {
  if (a.illegal || b.illegal || a.filler || b.filler) return undefined;
  if (a.unitId === b.unitId || sameCopy(a.unitId, b.unitId)) {
    const r = db.byId.get(b.unitId);
    return `${r ? shortName(r.name) : `#${b.unitId}`} is already on another team`;
  }
  return undefined;
}

/** The units of a side's other teams (not team k). */
export function otherTeamUnits(s: GpSideParty, k: number): { team: number; place: number; m: MemberConfig }[] {
  const out: { team: number; place: number; m: MemberConfig }[] = [];
  s.teams.forEach((t, i) => { if (i !== k) t.members.forEach((m, p) => { if (m && !m.boss) out.push({ team: i, place: p, m }); }); });
  return out;
}

/** A side's problems as a whole (each team's own rules are checked by the team editor). */
export function sideProblems(db: Db, s: GpSideParty, side: Side): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.teams.length; i++) {
    for (let j = i + 1; j < s.teams.length; j++) {
      for (const a of s.teams[i]!.members) for (const b of s.teams[j]!.members) {
        if (!a || !b) continue;
        const why = crossTeamClash(db, a, b);
        if (why) out.push(`Teams ${i + 1} and ${j + 1}: ${why}.`);
      }
    }
  }
  if (s.leader && !s.leader.free && !s.leader.at) out.push(`${side === "atk" ? "Your" : "Their"} GP leader isn't on ${side === "atk" ? "your" : "their"} teams any more: pick it again, or tick "Leader isn't on the teams".`);
  if (!s.leader) out.push(`${side === "atk" ? "Your" : "Their"} side has no GP leader.`);
  // within a team a clash is the team editor's; also catch the family rule here for teams built elsewhere (imports)
  s.teams.forEach((t, k) => {
    const ms = t.members.filter((m): m is MemberConfig => !!m);
    ms.forEach((m, i) => ms.slice(i + 1).forEach((o) => { const why = clashReason(db, m, o); if (why) out.push(`Team ${k + 1}: ${why}.`); }));
  });
  return [...new Set(out)];
}

/** A team with units: something to simulate (an empty or hidden-and-unguessed team can't play). */
export const teamPlayable = (t: TeamConfig | undefined) => !!t && t.members.slice(0, 5).some((m) => !!m);
/** Team k of a side can be played: it has units, and a hidden one has a guess (more than its leader). */
export const sidePlayable = (s: GpSideParty, k: number) => teamPlayable(s.teams[k]) && !(s.hidden?.[k] && s.teams[k]!.members.filter(Boolean).length <= 1);
/** Every match of the setup can be played. */
export const setupPlayable = (g: GpSetup) => Array.from({ length: GP_MATCHES }, (_, k) => sidePlayable(g.atk, k) && sidePlayable(g.def, k)).every(Boolean);

// ---- saved / shared GP parties ("RSG1." codes; user 2026-12-01: like the team codes, three of them) ----------------
export interface GpPartyShare {
  title: string;
  authors: string[];
  party: GpSideParty;
}
export interface SavedGpParty extends GpPartyShare { id: string; savedAt: number }

const PREFIX = "RSG1.";
const b64 = (s: string) => { const bytes = new TextEncoder().encode(s); let bin = ""; bytes.forEach((b) => (bin += String.fromCharCode(b))); return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64 = (s: string) => { const x = s.replace(/-/g, "+").replace(/_/g, "/"); const bin = atob(x + "=".repeat((4 - (x.length % 4)) % 4)); return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))); };

const trimMembers = (t: TeamConfig) => { const m = Array.from({ length: 8 }, (_, i) => t.members[i] ?? null); while (m.length && !m[m.length - 1]) m.pop(); return m; };

/** Party → code: the three teams' places (as in team codes), the account cotton candy, the leader (with its place) and
 *  which teams are hidden. */
export function encodeParty(share: GpPartyShare): string {
  const p = share.party;
  const l = p.leader ? { ...p.leader, ...(p.leader.free ? {} : { member: { unitId: p.leader.member.unitId } }) } : undefined;
  const payload = {
    v: 1, t: cleanTitle(share.title), a: share.authors.map(cleanAuthor).filter(Boolean),
    m: p.teams.map(trimMembers), c: p.teams[0]?.maxCc, ...(l ? { l } : {}), ...(p.hidden?.some(Boolean) ? { h: p.hidden.map((x) => (x ? 1 : 0)) } : {}),
  };
  return PREFIX + b64(JSON.stringify(payload));
}

/** Code → party, checked against the unit database. Throws a readable error for bad codes. */
export function decodeParty(code: string, db: Db): GpPartyShare {
  const c = code.trim();
  if (!c.startsWith(PREFIX)) throw new Error("That isn't a Grand Party code (it should start with RSG1.).");
  let x: { t?: unknown; a?: unknown; m?: unknown; c?: unknown; l?: unknown; h?: unknown };
  try { x = JSON.parse(unb64(c.slice(PREFIX.length))); } catch { throw new Error("The code is damaged or incomplete."); }
  if (!Array.isArray(x.m) || x.m.length !== GP_MATCHES || x.m.some((t) => !Array.isArray(t) || t.length > 8)) throw new Error("The code has no valid Grand Party teams.");
  const unknown: number[] = [];
  const cc = x.c as TeamConfig["maxCc"] | undefined;
  const maxCc = cc && [cc.hp, cc.atk, cc.rcv].every((n) => typeof n === "number") ? cc : undefined;
  const teams = (x.m as unknown[][]).map((ms): TeamConfig => ({
    members: ms.map((v): MemberConfig | null => {
      if (!v || typeof v !== "object" || typeof (v as MemberConfig).unitId !== "number") return null;
      const m = v as MemberConfig;
      if (!db.byId.has(m.unitId)) unknown.push(m.unitId);
      return m;
    }),
    ...(maxCc ? { maxCc } : {}),
  }));
  if (unknown.length) throw new Error(`The code has units this version doesn't know: ${[...new Set(unknown)].join(", ")}.`);
  const l = x.l as GpLeaderConfig | undefined;
  const leader = l && typeof l === "object" && l.member && typeof l.member.unitId === "number" && db.byId.has(l.member.unitId) ? l : undefined;
  const hidden = Array.isArray(x.h) ? (x.h as unknown[]).map(Boolean) : undefined;
  const authors = Array.isArray(x.a) ? x.a.filter((s): s is string => typeof s === "string").map(cleanAuthor).filter(Boolean).slice(0, AUTHORS_MAX) : [];
  return { title: typeof x.t === "string" ? cleanTitle(x.t) : "", authors, party: fixSide({ teams, ...(leader ? { leader } : {}), ...(hidden ? { hidden } : {}) }) };
}

/** A short name for a team: its first field unit ("Luffy team"), or "empty". */
export function teamLabel(db: Db, t: TeamConfig | undefined, hidden?: boolean): string {
  if (hidden && !teamPlayable(t)) return "hidden";
  const m = t?.members.find((x) => !!x);
  const r = m ? db.byId.get(m.unitId) : undefined;
  return r ? `${shortName(r.name)} team` : "empty";
}
