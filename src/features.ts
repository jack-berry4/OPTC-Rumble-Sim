/**
 * Parts of the app held back from the public site until they're finished. Grand Party itself is on (user, 2026-11-30:
 * each team picks a GP leader, GP specials launched with pins); reading GP screenshots waits for a later update. A
 * held-back part is off unless the build has its line in `.env.local` (git-ignored, next to package.json), so the
 * published site never shows it; restart `npm run dev` after changing it.
 *
 *     VITE_GP_IMPORT=1
 *
 * The code stays in place: turning a feature on is the whole release step.
 */
export const FEATURES = {
  /** The Grand Party mode, its settings and leaders (released 2026-11-30). */
  grandParty: true,
  /** Reading Grand Party screenshots (GP Team, GP Opponent Info) in the screenshot import: on since 2026-12-01 (checked on
   *  the user's 10 GP screenshots); `VITE_GP_IMPORT=0` turns it off. */
  gpImport: import.meta.env.VITE_GP_IMPORT !== "0",
  /**
   * The animated-units mode (work in progress; user 2026-12-22: left out of Version 1.1.0). On while developing; off in
   * a production build unless it has `VITE_ANIM_UNITS=1`. Its code and files aren't in the public repo at all
   * (src/ui/spriteField.ts, scripts/publish-public.sh).
   */
  animatedUnits: import.meta.env.DEV || import.meta.env.VITE_ANIM_UNITS === "1",
};
