/**
 * Units that do better with less invested in some of their teams (lab run H4; scripts/meta/exportLowBuilds.ts): per
 * side, the share of the unit's measured teams where Lv 99 with nothing else ("bare"), Lv 1 ("lv1", H7), no key ("nokey") or either
 * ("any") wins clearly more than its MAX build; only from 15% up. Lower stats, speed most of all, change when it acts
 * and who it meets.
 */
import file from "./low-builds.json";

export type LowKind = "bare" | "lv1" | "nokey" | "any";
type LowFile = Record<"atk" | "def", Record<string, Partial<Record<LowKind, number>>>>;
const FILE = file as unknown as LowFile;

/** Its entry, looked up under any of its ids (the same unit under another artwork counts). */
export function lowBuild(side: "atk" | "def", ids: number[]): Partial<Record<LowKind, number>> | undefined {
  const out: Partial<Record<LowKind, number>> = {};
  for (const id of ids) {
    const v = FILE[side]?.[String(id)];
    if (!v) continue;
    for (const k of ["bare", "lv1", "nokey", "any"] as const) if (v[k] != null) out[k] = Math.max(out[k] ?? 0, v[k]!);
  }
  return out.any != null ? out : undefined;
}
