/// <reference types="vitest/config" />
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// The unit data's version folder (scripts/db/split.ts writes it before dev / build; "none" before the first split, e.g.
// in tests, which read data/units.json directly).
const versionFile = new URL("./public/data/version.json", import.meta.url);
const dataVersion = existsSync(versionFile) ? (JSON.parse(readFileSync(versionFile, "utf8")) as { v: string }).v : "none";

/** How fresh each data source is, for the footer (only the dates: data/sources.json also holds file stamps). */
const readJson = (f: string) => { try { return JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8")); } catch { return undefined; } };
const sources = readJson("./data/sources.json");
const dataDates = {
  units: sources?.optcdb?.date?.slice(0, 10),
  game: sources?.game?.dataTimestamp?.slice(0, 10),
  sheet: readJson("./src/engine/nydato-comps.json")?.updated?.["2A. META TEAMS COMPS"],
  meta: readJson("./src/engine/rumble-meta.json")?.generated,
};

/** The site's version (package.json) and build day, for the footer's version line (App.tsx). */
const appVersion: string = readJson("./package.json")?.version ?? "0.0.0";
const buildDate = new Date().toISOString().slice(0, 10);
/** Each build's own id, also written to build.json: an open tab compares the two to see a newer deploy (UpdateNotice). */
const buildId = `${appVersion}-${Date.now().toString(36)}`;
const buildJson = (): Plugin => ({
  name: "build-json",
  apply: "build",
  generateBundle() { this.emitFile({ type: "asset", fileName: "build.json", source: JSON.stringify({ id: buildId, version: appVersion }) }); },
});

/** The built page starts downloading the unit index at once, alongside the app code (src/data/unitDb.ts fetches it). */
const preloadUnitIndex = (): Plugin => ({
  name: "preload-unit-index",
  apply: "build",
  transformIndexHtml: () => [
    { tag: "link", attrs: { rel: "preload", href: `data/${dataVersion}/units-index.json`, as: "fetch", crossorigin: "" }, injectTo: "head" },
  ],
});

/**
 * Dev server only: POST /__save?path=<file under Samples/> writes the request body there (reading tools such as
 * scripts/single/read.ts keep their results across page reloads). Samples/ is git-ignored; nothing outside it.
 */
const devSave = (): Plugin => ({
  name: "dev-save",
  apply: "serve",
  configureServer(server) {
    const root = resolve("Samples");
    server.middlewares.use("/__save", (req, res) => {
      const url = new URL(req.url ?? "", "http://x");
      const file = resolve(root, url.searchParams.get("path") ?? "");
      if (req.method !== "POST" || !file.startsWith(root + sep)) { res.statusCode = 400; res.end("no"); return; }
      const parts: Buffer[] = [];
      req.on("data", (c: Buffer) => parts.push(c));
      req.on("end", () => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, Buffer.concat(parts)); res.end("ok"); });
    });
  },
});

// base "./" so the build works from any folder or subpath.
export default defineConfig({
  base: "./",
  plugins: [react(), preloadUnitIndex(), buildJson(), devSave()],
  define: {
    __DATA_VERSION__: JSON.stringify(dataVersion), __DATA_DATES__: JSON.stringify(dataDates),
    __APP_VERSION__: JSON.stringify(appVersion), __BUILD_DATE__: JSON.stringify(buildDate), __BUILD_ID__: JSON.stringify(buildId),
  },
  // hidden folders can hold other branches' checkouts (worktrees): their tests aren't this branch's
  test: { exclude: ["**/node_modules/**", ".*/**"] },
});
