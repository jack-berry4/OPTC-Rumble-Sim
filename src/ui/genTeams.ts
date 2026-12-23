/**
 * Generated teams (user 2026-12-04): the top team of each team generator run, added when the run ends or is stopped
 * (unless turned off in Global Site Settings), listed in the saved teams' "Generated" tab, where each can be deleted.
 * Later searches start from them too (src/ui/Generator.tsx): the ones built from a box for box searches, the others for
 * searches with every unit. Kept in this browser (localStorage), like the saved teams.
 */
import { useSyncExternalStore } from "react";
import type { Measured, StopReason } from "../engine/generator";
import { UNSTABLE_DROP, type Stability } from "../engine/stability";
import { stableJson } from "../engine/stableJson";
import type { SavedTeam } from "../engine/teamCode";
import type { TeamConfig } from "../engine/types";

const KEY = "rumble-sim-generated-teams-v1";
const AUTO_KEY = "rumble-sim-generated-auto-v1";
/** A generated team's title as a starting team of a search. */
export const GENERATED_START = "generated before";
/** Teams kept (the oldest go first). */
export const GENERATED_MAX = 100;

/** What a generated team was found for. */
export interface GenInfo {
  /** Win rate (0-1) or Assault score, and the battles it was measured on. */
  fit: number;
  n: number;
  assault: boolean;
  /** The game mode ("rumble", "gp", "assault"...). */
  mode: string;
  /** Built from a box (else from every unit), and the box's name. */
  fromBox: boolean;
  boxName?: string;
  /** The opponent / boss team's title. */
  opponent?: string;
  /** The opponent / boss team itself, as it was tested against (user 2026-12-12). */
  vs?: TeamConfig;
  stability?: Stability;
  ended?: StopReason;
}
export interface GeneratedTeam extends SavedTeam { gen: GenInfo }

/** A result as a team to use or save: its fillers become the units they were simulated with, no GP launch time. */
export const plainTeam = ({ gpLaunch: _g, ...t }: TeamConfig): TeamConfig => (void _g, { ...t, members: t.members.map((m) => { if (!m?.filler) return m; const { filler: _f, ...rest } = m; void _f; return rest; }) });

const read = (): GeneratedTeam[] => { try { const r = localStorage.getItem(KEY); const l = r ? JSON.parse(r) : []; return Array.isArray(l) ? l : []; } catch { return []; } };
let list: GeneratedTeam[] | undefined;
let auto: boolean | undefined;
const subs = new Set<() => void>();
const notify = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export const generatedTeams = (): GeneratedTeam[] => (list ??= read());
const write = (l: GeneratedTeam[]) => {
  list = l;
  try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* storage unavailable */ }
  notify();
};

/** Whether the top team of each run is added (Global Site Settings; default on). */
export const autoAddGenerated = (): boolean => (auto ??= (() => { try { return localStorage.getItem(AUTO_KEY) !== "0"; } catch { return true; } })());
export function setAutoAddGenerated(on: boolean) {
  auto = on;
  try { localStorage.setItem(AUTO_KEY, on ? "1" : "0"); } catch { /* storage unavailable */ }
  notify();
}

export const useGeneratedTeams = () => useSyncExternalStore(subscribe, generatedTeams, generatedTeams);
export const useAutoAddGenerated = () => useSyncExternalStore(subscribe, autoAddGenerated, autoAddGenerated);

/** Adds a run's top team (the same team found again for the same mode and kind replaces its older entry). */
export function addGenerated(best: Measured, info: Omit<GenInfo, "fit" | "n" | "stability">, now = Date.now()): GeneratedTeam {
  const team = plainTeam(best.team);
  const same = stableJson(team.members);
  const title = `Generated vs ${info.opponent ?? "opponent"}`;
  const entry: GeneratedTeam = {
    id: `g${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, savedAt: now, title, authors: [], team,
    gen: { ...info, fit: best.fit, n: best.n, ...(best.stability ? { stability: best.stability } : {}) },
  };
  const rest = generatedTeams().filter((e) => !(e.gen.mode === info.mode && e.gen.fromBox === info.fromBox && stableJson(e.team.members) === same));
  write([entry, ...rest].slice(0, GENERATED_MAX));
  return entry;
}

export const removeGenerated = (id: string) => write(generatedTeams().filter((e) => e.id !== id));

/** Generated teams to start a search from: the same kind (box or not), this mode's first. */
export function generatedStarts(fromBox: boolean, mode: string, max = 10): GeneratedTeam[] {
  const l = generatedTeams().filter((e) => e.gen.fromBox === fromBox);
  return [...l.filter((e) => e.gen.mode === mode), ...l.filter((e) => e.gen.mode !== mode)].slice(0, max);
}

/** The result as a short line: "62.3% win rate · 400 battles". */
export function genFitText(g: GenInfo): string {
  return g.assault ? `score ${Math.round(g.fit).toLocaleString()} · ${g.n.toLocaleString()} battles` : `${(g.fit * 100).toFixed(1)}% win rate · ${g.n.toLocaleString()} battles`;
}

/**
 * How far a stability check's worst result falls below the result as built: "small" (under half the unstable drop),
 * "mid", or "big" (unstable, see UNSTABLE_DROP). Most teams fall a little, so only the size is shown, by color
 * (user 2026-12-05: not a warning every time).
 */
export function stabilityLevel(s: Stability, assault: boolean): "small" | "mid" | "big" {
  const allowed = assault ? UNSTABLE_DROP * Math.abs(s.base) : UNSTABLE_DROP;
  const r = allowed > 0 ? (s.base - s.worst) / allowed : 0;
  return r > 1 ? "big" : r > 0.5 ? "mid" : "small";
}

/**
 * A stability check's range as a short line ("58–64%", "9.8M–12.1M"), its size (stabilityLevel) and hover text.
 * `theirsOnly`: only the opponent's builds were changed (the Battle tab's win rate).
 */
export function stabilityText(s: Stability, assault: boolean, theirsOnly = false): { short: string; level: "small" | "mid" | "big"; title: string } {
  const f = (v: number) => (assault ? Math.round(v).toLocaleString() : `${(v * 100).toFixed(0)}%`);
  const c = (v: number) => (!assault ? f(v) : Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `${Math.round(v / 1e3)}k` : f(v));
  const level = stabilityLevel(s, assault);
  const fall = { small: "Steady: it hardly changes.", mid: "It falls a bit with some builds.", big: `It falls a lot with some builds: the team may rely on its exact builds. ${theirsOnly ? "Check the opponent's builds." : "Check them on both sides."}` }[level];
  return {
    short: `${c(s.worst)}–${c(s.best)}`,
    level,
    title: `${assault ? "Score" : "Win rate"} with slightly changed builds: ${f(s.worst)}–${f(s.best)} (${f(s.base)} as built).\n${fall}\nChanged: ${theirsOnly ? "the opponent's " : ""}potentials, Limit Break, special level and cotton candy${theirsOnly ? "" : " on both sides"} (${s.fits.length} sets of ${s.n} battles).`,
  };
}
