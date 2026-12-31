/**
 * Saved generator settings (one browser's localStorage). Raising SETTINGS_VERSION resets everyone's settings once, the
 * first time their browser opens the new version (user 2026-12-30: "reset everyone's generator settings when it goes
 * live, just the settings and check boxes; teams and box units stay"). Teams, boxes and found teams are saved elsewhere.
 */
export const SETTINGS_VERSION = 3;

/** What survives a reset: the units people picked by hand. */
const KEEP = ["exclude", "include", "add", "bulkOut", "must", "unitBuild", "lowExclude", "lowInclude", "gpKeep", "gpLocked"];

export function readSettings<T extends object>(raw: string | null, defaults: T): T & { settingsV: number } {
  const fresh = { ...defaults, settingsV: SETTINGS_VERSION };
  try {
    const saved = JSON.parse(raw ?? "null") as Record<string, unknown> | null;
    if (!saved || typeof saved !== "object") return fresh;
    if (saved.settingsV === SETTINGS_VERSION) return { ...fresh, ...saved };
    return { ...fresh, ...Object.fromEntries(KEEP.filter((k) => saved[k] != null).map((k) => [k, saved[k]])) };
  } catch { return fresh; }
}
