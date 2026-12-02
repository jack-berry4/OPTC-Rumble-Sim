/**
 * Resuming a team-generator search (user, 2026-11-30): what an earlier search measured stays valid as long as the
 * battles are the same (opponent, rules, game-mode settings, seed, leader, cotton candy) and the units' builds are.
 *
 * - `evalKey`: a hash of everything that changes the battles. Same key: every measured team whose units all still
 *   have the same build is reused as it is (the search replays to where it stopped without new battles, then goes on;
 *   new units, builds and settings only add what is new). Another key (the opponent or the rules changed): nothing
 *   measured is valid, but the best teams found are carried over as starting teams and measured again.
 * - `builds`: per member key (src/engine/generator.ts `memberKey`), a hash of the whole build, so a box unit whose
 *   build changed invalidates exactly the teams it was in.
 * Saved state is capped in size (`packEntries`); dropped teams are simply measured again if the search comes back to
 * them. Storage itself is in src/ui/genStore.ts.
 */
import { keyOf, memberKey, type BenchEntry, type Measured, type StopReason } from "./generator";
import type { MemberConfig, TeamConfig } from "./types";

/** FNV-1a, 32 bit, base 36: a short, stable hash of a string. */
export function hashStr(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

/** JSON with object keys sorted and undefined left out (so the same build always gives the same text). */
export function stableJson(x: unknown): string {
  if (x === null || typeof x !== "object") return JSON.stringify(x) ?? "null";
  if (Array.isArray(x)) return `[${x.map(stableJson).join(",")}]`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`).join(",")}}`;
}

export const evalKeyOf = (parts: unknown) => hashStr(stableJson(parts));

/** Per member key, a hash of its build ("!" when two different builds share a key: their teams are never reused). */
export function buildHashes(members: MemberConfig[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of members) {
    const k = memberKey(m), h = hashStr(stableJson(m));
    out[k] = out[k] != null && out[k] !== h ? "!" : h;
  }
  return out;
}

/** A search as saved in the browser. */
export interface SavedSearch {
  v: 1;
  savedAt: number;
  evalKey: string;
  builds: Record<string, string>;
  /** Measured teams (team key -> sums), the best-measured first; capped. */
  entries: [string, BenchEntry][];
  /** The best teams found (shown again after a reload, and the starting teams if the opponent changes). */
  results: Measured[];
  /** Battles simulated over every session of this search. */
  battles: number;
  stopReason?: StopReason;
  /** Member keys of the low-level death-special copies and of the bench fillers (their badges). */
  variantKeys: string[];
  fillerKeys: string[];
  /** The bench fillers themselves (the "?" tiles list them) and the bench rate they're for. */
  fillerPool?: MemberConfig[];
  fillerMaxRate?: number;
  /** The UI's own extras (the progress chart's points, the last status). */
  ui?: unknown;
}

export interface ResumePlan {
  /** The measurements still valid (the search adds to this map). */
  cache: Map<string, BenchEntry>;
  /** Earlier best teams still possible with today's units: extra starting teams. */
  earlier: TeamConfig[];
  /** Teams reused / dropped. */
  kept: number;
  dropped: number;
  /** The battles changed (opponent, rules, mode settings...): nothing measured is reused. */
  opponentChanged: boolean;
  /** Units whose build changed or that can't be used any more. */
  changedUnits: number;
}

/** Is every unit of a team key still there with the same build? */
const validKey = (key: string, now: Record<string, string>, then: Record<string, string>) =>
  key.replace(/\|L[^,]*$/, "").split(",").every((t) => t === "-" || (now[t] != null && now[t] !== "!" && now[t] === then[t]));

/** What of a saved search can be reused for a search with these battles and units (see the module docs). */
export function planResume(saved: SavedSearch, evalKey: string, builds: Record<string, string>, maxEarlier = 5): ResumePlan {
  const changedUnits = Object.keys(saved.builds).filter((k) => builds[k] !== saved.builds[k]).length;
  const earlier = saved.results.filter((m) => validKey(m.key, builds, saved.builds)).slice(0, maxEarlier).map((m) => m.team);
  if (saved.evalKey !== evalKey) return { cache: new Map(), earlier, kept: 0, dropped: saved.entries.length, opponentChanged: true, changedUnits };
  const cache = new Map<string, BenchEntry>();
  for (const [k, e] of saved.entries) if (validKey(k, builds, saved.builds)) cache.set(k, e);
  return { cache, earlier, kept: cache.size, dropped: saved.entries.length - cache.size, opponentChanged: false, changedUnits };
}

/** Rough size in bytes of an entry once stored. */
const entryBytes = (k: string, e: BenchEntry) => k.length * 2 + 64 + ((e.samples?.length ?? 0) + (e.masks?.length ?? 0)) * 9;

/**
 * The entries to save, within `budget` bytes: the teams measured on the most battles first (the final checks and the
 * leaders of each round: the costly ones), the teams in `keep` always.
 */
export function packEntries(cache: Map<string, BenchEntry>, budget: number, keep: Set<string> = new Set()): [string, BenchEntry][] {
  const all = [...cache.entries()].sort((a, b) => (keep.has(b[0]) ? 1 : 0) - (keep.has(a[0]) ? 1 : 0) || b[1].n - a[1].n);
  const out: [string, BenchEntry][] = [];
  let size = 0;
  for (const [k, e] of all) {
    const b = entryBytes(k, e);
    if (size + b > budget && !keep.has(k)) continue;
    size += b;
    out.push([k, e]);
  }
  return out;
}

/** The team key of a team (re-exported for the UI). */
export { keyOf };
