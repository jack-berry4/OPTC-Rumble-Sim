import { useEffect, useState } from "react";
import { dataPaths } from "./split";
import { dataVersion } from "./unitDb";

/**
 * The OPTC-DB website's own Rumble text (scripts/import-rumble-text.ts), loaded per unit when it's shown (2026-12-22:
 * was one 6.9 MB chunk, loaded whole for the first card). Arrays are per level (index = level - 1); `l*` = the LLB versions.
 */
export interface UnitText {
  a?: string[][]; la?: string[][];
  s?: string[][]; ls?: string[][];
  r?: string[]; lr?: string[];
  ss?: { condition: string; lines: string[] }; lss?: { condition: string; lines: string[] };
  p?: string[]; t?: string;
}

const cache = new Map<number, UnitText | null>();
const loading = new Map<number, Promise<void>>();
/** One unit's text (scripts/db/split.ts writes data/<version>/text/<id>.json); none (null) when the site has none. */
const load = (id: number) => {
  let p = loading.get(id);
  if (!p) {
    p = dataVersion()
      .then((v) => fetch(dataPaths(v).text(id)))
      .then((r) => (r.ok ? (r.json() as Promise<UnitText>) : null))
      .catch(() => null) // a unit the site has no text for (the dev server answers with its page, not JSON)
      .then((t) => { cache.set(id, t && typeof t === "object" ? t : null); });
    loading.set(id, p);
  }
  return p;
};

/** The site's text for a unit, once loaded (undefined while loading or for units the site doesn't have). */
export function useSiteText(unitId: number, enabled = true): UnitText | undefined {
  const [, rerender] = useState(0);
  useEffect(() => {
    if (!enabled || cache.has(unitId)) return;
    let live = true;
    void load(unitId).then(() => { if (live) rerender((n) => n + 1); });
    return () => { live = false; };
  }, [enabled, unitId]);
  return cache.get(unitId) ?? undefined;
}
