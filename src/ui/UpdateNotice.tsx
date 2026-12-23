/**
 * A note at the top of the site when a newer deploy is out than the one this tab runs (user 2026-12-13): each build
 * writes build.json with its id (vite.config.ts); the page asks for it when the tab comes back into view and every
 * half hour while it's open. Teams and settings are in local storage, so a reload keeps them. (A part of the site
 * that fails to load in an old tab reloads the page by itself: src/main.tsx.) Production builds only.
 */
import { useEffect, useState } from "react";

interface BuildInfo { id: string; version: string }

const EVERY = 30 * 60_000;
/** Not more often than this when the tab keeps coming back into view. */
const AT_MOST = 5 * 60_000;

export async function fetchBuild(): Promise<BuildInfo | undefined> {
  try {
    const r = await fetch(`build.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) return undefined;
    const b = (await r.json()) as Partial<BuildInfo>;
    return typeof b.id === "string" ? { id: b.id, version: String(b.version ?? "") } : undefined;
  } catch { return undefined; }
}

export function UpdateNotice() {
  const [newer, setNewer] = useState<BuildInfo>();
  const [closed, setClosed] = useState<string>();

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    let last = 0;
    const check = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < AT_MOST) return;
      last = Date.now();
      const b = await fetchBuild();
      if (b && b.id !== __BUILD_ID__) setNewer(b);
    };
    const timer = setInterval(check, EVERY);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  if (!newer || closed === newer.id) return null;
  const what = newer.version && newer.version !== __APP_VERSION__ ? <><b>Version {newer.version} is out.</b></>
    : <><b>The site has been updated</b> (new data).</>;
  return (
    <div className="update-notice" role="status">
      <span>{what} Reload to get it: your teams and settings are kept.</span>
      <button className="update-reload" onClick={() => location.reload()}>Reload</button>
      <button className="gp-season-x" aria-label="Close" title="Close" onClick={() => setClosed(newer.id)}>×</button>
    </div>
  );
}
