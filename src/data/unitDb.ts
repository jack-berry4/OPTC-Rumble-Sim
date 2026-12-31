// Browser loader for the unit database. The app no longer bundles the whole 10 MB data/units.json: it fetches a small
// search index up front (scripts/db/split.ts writes public/data/<version>/units-index.json) and pulls each unit's heavy detail
// (kit, stats, Limit Break, game data) on demand. Node scripts and tests build the full DB with loadNodeDb instead.
import type { UnitRecord } from "./schema";
import { dataPaths, type LightUnit, type UnitDetail, type UnitIndexFile } from "./split";
import { fetchJson } from "./fetchData";
import { isSupportOnly } from "./supportOnly";

export type { UnitDb };

interface UnitDb {
  /** Every unit a Rumble team can have, as a light record (search / lists; supporters are only in `byId`:
   *  supportOnly.ts). Heavy fields are filled in once `ensure` has loaded the detail. */
  all: UnitRecord[];
  byId: Map<number, UnitRecord>;
  customCount: number;
  /** Every potential ability name, precomputed at build time (the preset editor's list). */
  potentialNames: string[];
  /** Ids whose detail chunk has been merged in. */
  loaded: Set<number>;
  hasDetail(id: number): boolean;
  /** Fetch + merge the detail for these ids (idempotent, de-duped); resolves once all are present. `onProgress`: how
   *  many of them are in so far (already loaded ones count at once). */
  ensure(ids: Iterable<number>, onProgress?: (done: number, total: number) => void): Promise<void>;
}

/** A light index entry becomes a UnitRecord stub; the heavy fields are absent until the detail chunk is merged in. */
function stub(l: LightUnit): UnitRecord {
  return l as unknown as UnitRecord;
}


/** Unit files loaded at the same time. */
const LOAD_AT_ONCE = 48;
/** A pack (many units in one file: scripts/db/split.ts) is fetched instead of single files when at least PACK_MIN of
 *  the units asked for are in it and they are at least PACK_SHARE of the pack's units not loaded yet (2026-12-21: the
 *  team generator's ~150-550 units came as one file each; a pack is one request and about 5 times fewer bytes). */
const PACK_MIN = 24;
const PACK_SHARE = 0.25;

let dbPromise: Promise<UnitDb> | undefined;

export function loadUnitDb(): Promise<UnitDb> {
  return (dbPromise ??= build());
}

/** Which data/<version>/ folder to read: baked into a build; the dev server asks, so a re-split needs no restart. */
export async function dataVersion(): Promise<string> {
  if (!import.meta.env.DEV) return __DATA_VERSION__;
  const res = await fetch("data/version.json", { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load data/version.json: ${res.status} (run npm run data:split)`);
  return ((await res.json()) as { v: string }).v;
}

async function build(): Promise<UnitDb> {
  const paths = dataPaths(await dataVersion());
  const index = await fetchJson<UnitIndexFile>(paths.index);
  const every = index.units.map(stub);
  const all = every.filter((u) => !isSupportOnly(u));
  const byId = new Map<number, UnitRecord>(every.map((u) => [u.id, u]));
  const loaded = new Set<number>();
  const inflight = new Map<number, Promise<void>>();
  const packs = Object.entries(index.packs ?? {});

  /** Fetches a pack; each of its units not loaded yet waits for it (and falls back to its own file if the pack fails). */
  function viaPack(name: string, ids: number[]) {
    const p = fetchJson<Record<string, UnitDetail>>(paths.pack(name)).then(
      (all) => {
        for (const [k, detail] of Object.entries(all)) {
          const rec = byId.get(Number(k));
          if (rec && !loaded.has(rec.id)) { Object.assign(rec, detail); loaded.add(rec.id); }
        }
      },
      () => undefined,
    );
    for (const id of ids) {
      if (loaded.has(id) || inflight.has(id) || !byId.has(id)) continue;
      inflight.set(id, p.then(() => { inflight.delete(id); return loaded.has(id) ? undefined : one(id); }));
    }
  }

  async function one(id: number): Promise<void> {
    if (loaded.has(id)) return;
    let p = inflight.get(id);
    if (!p) {
      const rec = byId.get(id);
      if (!rec) return; // unknown id: nothing to load
      p = fetchJson<UnitDetail>(paths.detail(id))
        .then((detail) => {
          Object.assign(rec, detail);
          loaded.add(id);
        })
        .finally(() => inflight.delete(id));
      inflight.set(id, p);
    }
    return p;
  }

  const db: UnitDb = {
    all,
    byId,
    customCount: index.customCount,
    potentialNames: index.potentialNames,
    loaded,
    hasDetail: (id) => loaded.has(id),
    ensure: async (ids, onProgress) => {
      const list = [...new Set(ids)];
      // many units at once: the packs that hold enough of them
      const want = new Set(list.filter((id) => !loaded.has(id) && !inflight.has(id) && byId.has(id)));
      if (want.size >= PACK_MIN) {
        for (const [name, pack] of packs) {
          const open = pack.filter((id) => !loaded.has(id) && !inflight.has(id));
          const hits = open.filter((id) => want.has(id)).length;
          if (hits >= PACK_MIN && hits >= open.length * PACK_SHARE) viaPack(name, open);
        }
      }
      let done = 0;
      const tick = () => onProgress?.(++done, list.length);
      // at most LOAD_AT_ONCE files at a time: asked for all 1,800 at once, the browser refuses some (2026-12-18)
      // (a failed unit still counts as done: the others go on loading, then the first failure is reported)
      let next = 0, failed: { e: unknown } | undefined;
      const lane = async () => {
        while (next < list.length) {
          const id = list[next++]!;
          try { await one(id); } catch (e) { failed ??= { e }; }
          tick();
        }
      };
      await Promise.all(Array.from({ length: Math.min(LOAD_AT_ONCE, list.length) }, lane));
      if (failed) throw failed.e;
    },
  };
  return db;
}
