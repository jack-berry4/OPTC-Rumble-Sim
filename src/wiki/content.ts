/**
 * The wiki's pages: every `pages/NN-name.md` in file-name order, then `changelog.md`. A page's id is its file name
 * without the number ("04-turn-order.md" -> "turn-order"); its title is its first line (`# Title`). A page can be held
 * back with a feature flag (src/features.ts) by a first-lines comment: `<!-- feature: grandParty -->`.
 *
 * To change what the wiki says, edit the .md files; this module and src/ui/Wiki.tsx only show them. Any change to
 * the simulator (src/sim/, src/engine/ stats / rules / modes) must update the matching page too (docs/SIMULATOR.md).
 */
import { FEATURES } from "../features";
import { parseMarkdown, type Block } from "./markdown";
import changelogSrc from "./changelog.md?raw";

const files = import.meta.glob<string>("./pages/*.md", { query: "?raw", import: "default", eager: true });

export interface WikiPage { id: string; title: string; blocks: Block[]; feature?: keyof typeof FEATURES; src: string }

export function readPage(file: string, src: string): WikiPage {
  const id = file.replace(/^.*\//, "").replace(/\.md$/, "").replace(/^\d+-/, "");
  const text = src.replace(/\r\n?/g, "\n");
  const title = /^#\s+(.+)$/m.exec(text)?.[1]?.trim() ?? id;
  const feature = /<!--\s*feature:\s*(\w+)\s*-->/.exec(text)?.[1] as WikiPage["feature"];
  const body = text.replace(/^#\s+.+$/m, "");
  return { id, title, blocks: parseMarkdown(body, id), src: text, ...(feature ? { feature } : {}) };
}

/** Every page, the feature-held ones included (tests). */
export const ALL_PAGES: WikiPage[] = [
  ...Object.keys(files).sort().map((f) => readPage(f, files[f]!)),
  readPage("changelog.md", changelogSrc),
];

/** The pages this build shows. */
export const PAGES: WikiPage[] = ALL_PAGES.filter((p) => !p.feature || FEATURES[p.feature]);
