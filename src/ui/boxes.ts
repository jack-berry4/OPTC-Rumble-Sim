/** Your boxes of owned units (My Boxes, src/ui/BoxesPage.tsx): what the rest of the page needs without loading the tab. */
import type { MemberConfig } from "../engine/types";

export interface NamedBox { id: string; name: string; units: MemberConfig[] }
export interface Boxes { active: string; list: NamedBox[] }

export const newBoxId = () => `box-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** The boxes as saved, or the old single box (rumble-sim-box-v1) as the first one. */
export function migrateBoxes(saved: Boxes | undefined, oldBox: MemberConfig[] | undefined): Boxes {
  if (saved?.list?.length) return saved.list.some((b) => b.id === saved.active) ? saved : { ...saved, active: saved.list[0]!.id };
  const first: NamedBox = { id: newBoxId(), name: "My box", units: oldBox ?? [] };
  return { active: first.id, list: [first] };
}
/**
 * Imported units go into the box, each as its own entry (a box can hold several copies of one unit, e.g. a level 17
 * Kizaru next to the maxed one). An imported unit replaces a copy already in the box (the one at the same level, else
 * the first not yet replaced: it carries what was read), and is added when the box has no copy left.
 */
export function mergeIntoBox(box: MemberConfig[], ms: MemberConfig[]): MemberConfig[] {
  const out = [...box];
  const taken = new Set<number>();
  const added: MemberConfig[] = [];
  for (const m of ms) {
    if (m.boss) continue;
    const free = (i: number) => out[i]!.unitId === m.unitId && !out[i]!.boss && !taken.has(i);
    let at = out.findIndex((x, i) => free(i) && x.level != null && x.level === m.level);
    if (at < 0) at = out.findIndex((_, i) => free(i));
    if (at >= 0) { out[at] = m; taken.add(at); } else added.push(m);
  }
  return [...out, ...added];
}

/** A build changed on a team goes to one copy in the box: the one with the highest level (the unit's main copy). */
export function updateCopy(box: MemberConfig[], m: MemberConfig): MemberConfig[] {
  let at = -1;
  box.forEach((x, i) => { if (x.unitId === m.unitId && !x.boss && (at < 0 || (x.level ?? 999) > (box[at]!.level ?? 999))) at = i; });
  return at < 0 ? box : box.map((x, i) => (i === at ? m : x));
}
