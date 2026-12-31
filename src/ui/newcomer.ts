/**
 * Whether this browser first opened the site after the beginner rework (user 2026-12-30). It only picks which folds
 * start closed: each fold then remembers its own state, so nothing moves around as someone gets used to the site.
 * Regulars (teams already saved here) keep everything open as they had it.
 */
const KEY = "rumble-sim-visitor";

export function readVisitor(s: Pick<Storage, "getItem" | "setItem"> | undefined): "new" | "old" {
  try {
    if (!s) return "new";
    const known = s.getItem(KEY);
    if (known === "new" || known === "old") return known;
    const v = s.getItem("rumble-sim-teams-v3") ? "old" : "new";
    s.setItem(KEY, v);
    return v;
  } catch { return "new"; }
}
let visitor: "new" | "old" | undefined;
/**
 * First asked while the app draws for the first time: after a pending "Reset website data" (src/main.tsx), before the
 * app saves its teams. The answer then stays the same for the visit.
 */
export function isNewcomer(): boolean {
  visitor ??= readVisitor(typeof localStorage === "undefined" ? undefined : localStorage);
  return visitor === "new";
}
