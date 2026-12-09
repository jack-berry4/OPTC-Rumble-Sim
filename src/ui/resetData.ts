/**
 * "Reset website data" (user 2026-12-06, the footer's "Your data"): everything the site keeps in this browser goes:
 * localStorage (saved teams, boxes, generated teams, rule sets, settings) and the team generator's saved searches
 * (IndexedDB, src/ui/genStore.ts), and any cache or service worker: the site opens as on a first visit. The page
 * reloads and the reset happens before the app starts, so nothing still running (a generator saving its search, a
 * setting's effect) can write it back.
 */

const FLAG = "rumble-sim-reset";
/** IndexedDB databases the site makes. */
const DATABASES = ["rumble-sim-generator"];
/** A reset asked for longer ago than this is dropped (the reload was cancelled, e.g. at "Leave site?"). */
const FRESH_MS = 15_000;

/** Asks, then reloads into a reset. */
export function askResetData() {
  if (!confirm("Reset website data?\n\nThis deletes everything this site keeps in this browser: saved teams, boxes, generated teams, rule sets and settings. It can't be undone.")) return;
  try { sessionStorage.setItem(FLAG, String(Date.now())); } catch { /* storage blocked: nothing to reset either */ }
  window.location.reload();
}

const dropDatabase = (name: string) => new Promise<void>((done) => {
  try {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = req.onerror = req.onblocked = () => done();
  } catch { done(); }
  setTimeout(done, 3000); // never hold the page up
});

/** Before the app starts (src/main.tsx): a reset asked for just now. */
export async function applyPendingReset(): Promise<void> {
  let asked = 0;
  try { asked = Number(sessionStorage.getItem(FLAG) ?? 0); sessionStorage.removeItem(FLAG); } catch { return; }
  if (!asked || Date.now() - asked > FRESH_MS) return;
  try { localStorage.clear(); } catch { /* storage blocked */ }
  try { sessionStorage.clear(); } catch { /* storage blocked */ }
  const all: Promise<unknown>[] = [];
  if (typeof indexedDB !== "undefined") {
    // every database of the site (where the browser can list them), and the known ones
    const listed = await Promise.race([indexedDB.databases?.().catch(() => []) ?? Promise.resolve([]), new Promise<IDBDatabaseInfo[]>((r) => setTimeout(() => r([]), 1000))]);
    for (const name of new Set([...DATABASES, ...listed.map((d) => d.name).filter((n): n is string => !!n)])) all.push(dropDatabase(name));
  }
  // nothing else is kept today; a cache or service worker added later goes too
  if (typeof caches !== "undefined") all.push(caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))).catch(() => undefined));
  if (navigator.serviceWorker) all.push(navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister()))).catch(() => undefined));
  await Promise.all(all);
}
