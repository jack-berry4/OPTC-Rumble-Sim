/**
 * The team generator's saved search, in the browser's IndexedDB (one per game mode), so a search survives reloads
 * until the user restarts it (user, 2026-11-30). Every call is wrapped: private windows, blocked storage or a full
 * disk just mean nothing is saved. The size is capped by the caller (src/engine/genState.ts `packEntries`).
 */
import type { SavedSearch } from "../engine/genState";

const DB_NAME = "rumble-sim-generator";
const STORE = "search";
/** Room for a saved search's measured teams (bytes, roughly). */
export const SAVE_BUDGET = 6_000_000;

function open(): Promise<IDBDatabase | undefined> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") { resolve(undefined); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { try { req.result.createObjectStore(STORE); } catch { /* exists */ } };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
      req.onblocked = () => resolve(undefined);
    } catch { resolve(undefined); }
  });
}

function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return open().then((db) => new Promise<T | undefined>((resolve) => {
    if (!db) { resolve(undefined); return; }
    try {
      const tx = db.transaction(STORE, mode);
      const req = f(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
      tx.oncomplete = () => db.close();
      tx.onabort = () => { db.close(); resolve(undefined); };
    } catch { db.close(); resolve(undefined); }
  }));
}

export async function loadSearch(mode: string): Promise<SavedSearch | undefined> {
  const s = await run<SavedSearch>("readonly", (st) => st.get(mode) as IDBRequest<SavedSearch>);
  return s && s.v === 1 && Array.isArray(s.entries) ? s : undefined;
}

export async function saveSearch(mode: string, s: SavedSearch): Promise<boolean> {
  return (await run("readwrite", (st) => st.put(s, mode))) !== undefined;
}

export async function clearSearch(mode: string): Promise<void> {
  await run("readwrite", (st) => st.delete(mode));
}

/** The measurements shared by battle setup (src/engine/genState.ts `Matchups`), saved apart from the searches. */
const MATCHUPS = "__matchups";
/** Room for them (bytes, roughly). */
export const MATCHUP_BUDGET = 4_000_000;
type SavedMatchups = { v: 1; entries: [string, import("../engine/generator").BenchEntry][] };

export async function loadMatchups(): Promise<SavedMatchups["entries"]> {
  const s = await run<SavedMatchups>("readonly", (st) => st.get(MATCHUPS) as IDBRequest<SavedMatchups>);
  return s && s.v === 1 && Array.isArray(s.entries) ? s.entries : [];
}

export async function saveMatchups(entries: SavedMatchups["entries"]): Promise<boolean> {
  return (await run("readwrite", (st) => st.put({ v: 1, entries } satisfies SavedMatchups, MATCHUPS))) !== undefined;
}
