/**
 * Loading the site's data files (unit data, game rules, seasons, art layouts, import references).
 *
 * A file that is missing for a moment (a deploy in progress) can come back as a web page instead of the file, and the
 * long cache times in public/_headers would then make the browser keep that page for the file (seen 2026-12-01 right
 * after a deploy: a unit's detail file read as "<!doctype ..."). So a response that is a web page, or not OK, is asked
 * for once more past the browser's cache before it counts as an error (public/404.html also makes missing files a
 * real 404 on Cloudflare Pages instead of the app's page).
 */

const isPage = (r: Response) => (r.headers.get("content-type") ?? "").includes("text/html");

/** The file's response: checked, and fetched once more past the browser cache if it was a web page or failed. */
export async function fetchData(url: string, init?: RequestInit): Promise<Response> {
  let res = await fetch(url, init);
  if (!res.ok || isPage(res)) res = await fetch(url, { ...init, cache: "reload" });
  if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
  if (isPage(res)) throw new Error(`Failed to load ${url}: the server sent a web page instead (try reloading the page)`);
  return res;
}

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  return (await (await fetchData(url, init)).json()) as T;
}
