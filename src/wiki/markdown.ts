/**
 * A small Markdown reader for the wiki pages (src/wiki/pages/*.md). It knows only what the pages use, so the pages stay
 * plain text that is easy to edit:
 *
 * - `## Heading`, `### Heading` (the page's own `# Title` is taken off by content.ts)
 * - paragraphs (lines joined until a blank line)
 * - lists: `- item` or `1. item`, a line indented under an item continues it, `  - sub item` nests one level
 * - tables: `| a | b |` rows with a `|---|---|` line under the header
 * - `> text`: a note box
 * - fenced code (```): shown as is (formulas)
 * - `::diagram name`: one of the drawings in src/ui/WikiDiagrams.tsx
 *
 * Inline: `**bold**`, `*italic*`, `` `code` ``, `[text](#page-id)` or `[text](https://...)`, and the game-number
 * markers `{{m:950 px/s}}` (measured from game footage) and `{{g:600}}` (from the game's own data or help screen).
 *
 * Battle time is counted in the game's ticks (40 a second). `{{t:61}}` writes "61 ticks" and shows it in seconds on
 * hover; a marker whose value is "N ticks" (`{{g:61 ticks}}`) does the same. Durations the game itself states in
 * seconds (a 15 s bind, the last 30 s, a special's charge time) stay in seconds.
 */

/** Ticks per second of battle time: the game's own battle step. */
export const TICKS_PER_SECOND = 40;
/** "1.525 s" for 61 ticks. */
export const tickSeconds = (n: number) => `${+(n / TICKS_PER_SECOND).toFixed(3)} s`;
/** The seconds of a marker value that counts ticks ("61 ticks", "every 40 ticks"), else undefined. */
export const factSeconds = (v: string) => {
  const m = /(\d+) ticks?\b/.exec(v);
  return m ? tickSeconds(Number(m[1])) : undefined;
};

export type FactKind = "m" | "g";
export type Inline =
  | { t: "text"; v: string }
  | { t: "code"; v: string }
  | { t: "b"; c: Inline[] }
  | { t: "i"; c: Inline[] }
  | { t: "link"; href: string; c: Inline[] }
  | { t: "fact"; kind: FactKind; v: string }
  | { t: "ticks"; n: number };

export interface ListItem { c: Inline[]; sub?: { ordered: boolean; items: ListItem[] } }
export type Block =
  | { t: "h"; level: 2 | 3; id: string; c: Inline[] }
  | { t: "p"; c: Inline[] }
  | { t: "list"; ordered: boolean; items: ListItem[] }
  | { t: "table"; head: Inline[][]; rows: Inline[][][] }
  | { t: "note"; c: Inline[] }
  | { t: "code"; v: string }
  | { t: "diagram"; name: string };

/** "Turn order: SPD & the gauge" -> "turn-order-spd-the-gauge". */
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

const INLINE = /`([^`]+)`|\{\{([mg]):([^}]+)\}\}|\*\*(.+?)\*\*|\*([^*\s][^*]*?)\*|\[([^\]]+)\]\(([^)\s]+)\)|\{\{t:(\d+)\}\}/g;

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of s.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ t: "text", v: s.slice(last, at) });
    if (m[1] !== undefined) out.push({ t: "code", v: m[1] });
    else if (m[2] !== undefined) out.push({ t: "fact", kind: m[2] as FactKind, v: m[3]!.trim() });
    else if (m[4] !== undefined) out.push({ t: "b", c: parseInline(m[4]) });
    else if (m[5] !== undefined) out.push({ t: "i", c: parseInline(m[5]) });
    else if (m[8] !== undefined) out.push({ t: "ticks", n: Number(m[8]) });
    else out.push({ t: "link", href: m[7]!, c: parseInline(m[6]!) });
    last = at + m[0].length;
  }
  if (last < s.length) out.push({ t: "text", v: s.slice(last) });
  return out;
}

const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => parseInline(c.trim()));
const LIST = /^(\s*)(-|\d+\.)\s+(.*)$/;

/** `prefix`: put before heading ids so they are unique across pages (the page id). */
export function parseMarkdown(src: string, prefix = ""): Block[] {
  // editor notes (<!-- ... -->, on one line or several) are not shown
  const lines = src.replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  const blank = (l: string | undefined) => l === undefined || !l.trim();
  while (i < lines.length) {
    const line = lines[i]!;
    if (blank(line)) { i++; continue; }
    const h = /^(#{2,3})\s+(.*)$/.exec(line);
    if (h) {
      const text = h[2]!.trim();
      blocks.push({ t: "h", level: h[1]!.length as 2 | 3, id: (prefix ? `${prefix}--` : "") + slug(text), c: parseInline(text) });
      i++;
      continue;
    }
    const d = /^::diagram\s+(\S+)\s*$/.exec(line);
    if (d) { blocks.push({ t: "diagram", name: d[1]! }); i++; continue; }
    if (line.startsWith("```")) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.startsWith("```")) body.push(lines[i++]!);
      i++;
      blocks.push({ t: "code", v: body.join("\n") });
      continue;
    }
    if (line.startsWith(">")) {
      const body: string[] = [];
      while (i < lines.length && lines[i]!.startsWith(">")) body.push(lines[i++]!.replace(/^>\s?/, ""));
      blocks.push({ t: "note", c: parseInline(body.join(" ")) });
      continue;
    }
    if (line.trim().startsWith("|") && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? "")) {
      const head = cells(line);
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("|")) rows.push(cells(lines[i++]!));
      blocks.push({ t: "table", head, rows });
      continue;
    }
    const li = LIST.exec(line);
    if (li) {
      const ordered = /\d/.test(li[2]!);
      const items: ListItem[] = [];
      // [indent of the item, its text so far, its sub-items]
      let cur: { text: string; sub?: { ordered: boolean; items: { text: string }[] } } | undefined;
      const all: typeof cur[] = [];
      while (i < lines.length && !blank(lines[i])) {
        const l = lines[i]!;
        const m = LIST.exec(l);
        if (m && m[1]!.length === 0) { cur = { text: m[3]! }; all.push(cur); }
        else if (m && cur) {
          cur.sub ??= { ordered: /\d/.test(m[2]!), items: [] };
          cur.sub.items.push({ text: m[3]! });
        } else if (cur) {
          // a continuation line: of the last sub item if there is one, else of the item
          const tail = cur.sub?.items.at(-1);
          if (tail) tail.text += " " + l.trim(); else cur.text += " " + l.trim();
        }
        i++;
      }
      for (const it of all) items.push({ c: parseInline(it!.text), ...(it!.sub ? { sub: { ordered: it!.sub.ordered, items: it!.sub.items.map((s) => ({ c: parseInline(s.text) })) } } : {}) });
      blocks.push({ t: "list", ordered, items });
      continue;
    }
    const body: string[] = [];
    while (i < lines.length && !blank(lines[i]) && !/^(#{2,3}\s|::diagram|```|>|\s*\|)/.test(lines[i]!) && !LIST.exec(lines[i]!)) body.push(lines[i++]!.trim());
    if (!body.length) { body.push(line.trim()); i++; }
    blocks.push({ t: "p", c: parseInline(body.join(" ")) });
  }
  return blocks;
}

/** Every inline node of a block list, depth first (tests: facts, links). */
export function* inlines(blocks: Block[]): Generator<Inline> {
  function* walk(xs: Inline[]): Generator<Inline> {
    for (const x of xs) { yield x; if (x.t === "b" || x.t === "i" || x.t === "link") yield* walk(x.c); }
  }
  function* items(it: ListItem[]): Generator<Inline> { for (const x of it) { yield* walk(x.c); if (x.sub) yield* items(x.sub.items); } }
  for (const b of blocks) {
    if (b.t === "h" || b.t === "p" || b.t === "note") yield* walk(b.c);
    else if (b.t === "list") yield* items(b.items);
    else if (b.t === "table") { for (const c of b.head) yield* walk(c); for (const r of b.rows) for (const c of r) yield* walk(c); }
  }
}

/** The plain text of inline nodes (search, tests). */
export const plain = (xs: Inline[]): string =>
  xs.map((x) => (x.t === "text" || x.t === "code" || x.t === "fact" ? x.v : x.t === "ticks" ? `${x.n.toLocaleString("en-US")} ticks` : plain(x.c))).join("");
