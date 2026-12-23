/**
 * The in-app wiki: how Pirate Rumble works and how the simulator models it. A panel that slides in from the right
 * (full width on narrow screens), self-contained: the app only mounts it with `open` / `onClose` and, to open it at a
 * page, `page` (a page id, e.g. "changelog"). Loaded lazily, in its own chunk.
 *
 * The text lives in src/wiki/pages/*.md and src/wiki/changelog.md (src/wiki/content.ts); this file only shows it.
 */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PAGES } from "../wiki/content";
import { factSeconds, tickSeconds, type Block, type FactKind, type Inline, type ListItem } from "../wiki/markdown";
import { DIAGRAMS } from "./WikiDiagrams";
import "./wiki.css";

export interface WikiProps {
  open: boolean;
  onClose: () => void;
  /** A page id to show first (scrolled to on open and whenever it changes). */
  page?: string;
}

const FACT: Record<FactKind, { long: string }> = {
  m: { long: "Measured from game footage or screenshots" },
  g: { long: "Read from the game's own data files or in-game help" },
};

function FactIcon({ kind }: { kind: FactKind }) {
  return kind === "m" ? (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="wk-icon">
      <rect x="1" y="4" width="10" height="8" rx="1.5" />
      <path d="M11 7l4-2.5v7L11 9z" />
    </svg>
  ) : (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="wk-icon">
      <ellipse cx="8" cy="3.5" rx="6" ry="2.2" />
      <path d="M2 3.5v9c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2v-9c0 1.2-2.7 2.2-6 2.2S2 4.7 2 3.5z" />
    </svg>
  );
}

export default function Wiki({ open, onClose, page }: WikiProps) {
  const body = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [current, setCurrent] = useState(page ?? PAGES[0]?.id ?? "");
  const [tip, setTip] = useState<{ v: string; kind?: FactKind; secs?: string } | undefined>();

  const go = (id: string) => {
    const el = body.current?.querySelector<HTMLElement>(`#wiki-${CSS.escape(id)}`);
    if (!el || !body.current) return;
    body.current.scrollTo({ top: el.offsetTop - 8 });
    setCurrent(id.split("--")[0]!);
  };

  useEffect(() => {
    if (!open) return;
    panel.current?.focus({ preventScroll: true });
    if (page) requestAnimationFrame(() => go(page));
    else body.current?.scrollTo({ top: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, page]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  /** The page whose top is above the panel's top: shown in the "Go to" list. */
  const onScroll = () => {
    const b = body.current;
    if (!b) return;
    let id = PAGES[0]?.id ?? "";
    for (const s of b.querySelectorAll<HTMLElement>("section[data-page]")) if (s.offsetTop - 24 <= b.scrollTop) id = s.dataset.page!;
    if (id !== current) setCurrent(id);
  };

  const pages = useMemo(() => PAGES, []);
  if (!open) return null;

  const inline = (xs: Inline[]): ReactNode => xs.map((x, n) => {
    switch (x.t) {
      case "text": return <Fragment key={n}>{x.v}</Fragment>;
      case "code": return <code key={n}>{x.v}</code>;
      case "b": return <strong key={n}>{inline(x.c)}</strong>;
      case "i": return <em key={n}>{inline(x.c)}</em>;
      case "link": return x.href.startsWith("#")
        ? <a key={n} href={x.href} onClick={(e) => { e.preventDefault(); go(x.href.slice(1)); }}>{inline(x.c)}</a>
        : <a key={n} href={x.href} target="_blank" rel="noreferrer">{inline(x.c)}</a>;
      case "fact": {
        const secs = factSeconds(x.v);
        return (
          <span
            key={n} className={`wk-fact wk-${x.kind}${secs ? " wk-steps" : ""}`} tabIndex={0}
            title={secs ? `${secs} of battle time. ${FACT[x.kind].long}` : FACT[x.kind].long}
            aria-label={`${x.v}${secs ? `, ${secs}` : ""} (${FACT[x.kind].long.toLowerCase()})`}
            onFocus={() => setTip({ ...x, secs })} onClick={() => setTip({ ...x, secs })}
          >
            {x.v}<FactIcon kind={x.kind} />
          </span>
        );
      }
      case "ticks": {
        const v = `${x.n.toLocaleString("en-US")} tick${x.n === 1 ? "" : "s"}`, secs = tickSeconds(x.n);
        return (
          <span
            key={n} className="wk-steps" tabIndex={0} title={`${secs} of battle time`} aria-label={`${v}, ${secs}`}
            onFocus={() => setTip({ v, secs })} onClick={() => setTip({ v, secs })}
          >
            {v}
          </span>
        );
      }
    }
  });
  const list = (ordered: boolean, items: ListItem[]): ReactNode => {
    const L = ordered ? "ol" : "ul";
    return <L>{items.map((it, n) => <li key={n}>{inline(it.c)}{it.sub && list(it.sub.ordered, it.sub.items)}</li>)}</L>;
  };
  const block = (b: Block, n: number): ReactNode => {
    switch (b.t) {
      case "h": return b.level === 2 ? <h3 key={n} id={`wiki-${b.id}`}>{inline(b.c)}</h3> : <h4 key={n} id={`wiki-${b.id}`}>{inline(b.c)}</h4>;
      case "p": return <p key={n}>{inline(b.c)}</p>;
      case "list": return <Fragment key={n}>{list(b.ordered, b.items)}</Fragment>;
      case "note": return <p key={n} className="wk-note">{inline(b.c)}</p>;
      case "code": return <pre key={n} className="wk-pre">{b.v}</pre>;
      case "table": return (
        <div key={n} className="wk-table">
          <table>
            <thead><tr>{b.head.map((c, k) => <th key={k}>{inline(c)}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
      case "diagram": {
        const D = DIAGRAMS[b.name];
        return D ? <figure key={n} className="wk-diagram"><D /></figure> : null;
      }
    }
  };

  return (
    <aside className="wiki" role="dialog" aria-modal="false" aria-label="Rumble Mechanic Wiki" ref={panel} tabIndex={-1}>
      <header className="wiki-head">
        <h2>Rumble Mechanic Wiki</h2>
        <select aria-label="Go to a page" value={current} onChange={(e) => go(e.target.value)}>
          {pages.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
        <button className="wiki-close" onClick={onClose} aria-label="Close the wiki" title="Close (Esc)">✕</button>
      </header>
      <div className="wiki-body" ref={body} onScroll={onScroll}>
        <div className="wk-legend">
          <span className="wk-fact wk-m">950 px/s<FactIcon kind="m" /></span> measured from game footage
          <span className="wk-sep" />
          <span className="wk-fact wk-g">600<FactIcon kind="g" /></span> from the game's own data
          <span className="wk-sep" />
          <span className="wk-steps" title="1.525 s of battle time">61 ticks</span> battle time, 40 ticks a second (hover for seconds)
          <p>Everything else describes how the simulator handles it.</p>
        </div>
        <nav className="wk-toc" aria-label="Pages">
          <ol>{pages.map((p) => <li key={p.id}><a href={`#${p.id}`} onClick={(e) => { e.preventDefault(); go(p.id); }}>{p.title}</a></li>)}</ol>
        </nav>
        {pages.map((p) => (
          <section key={p.id} id={`wiki-${p.id}`} data-page={p.id} className="wk-page">
            <h2>{p.title}</h2>
            {p.blocks.map(block)}
            <button className="link wk-top" onClick={() => body.current?.scrollTo({ top: 0 })}>Back to the contents</button>
          </section>
        ))}
      </div>
      {tip && (
        <div className="wk-tipbar" role="status">
          {tip.kind && <FactIcon kind={tip.kind} />} <strong>{tip.v}</strong>
          {tip.secs && <> = {tip.secs} of battle time (40 ticks a second)</>}
          {tip.kind && <>{tip.secs ? "; " : ": "}{FACT[tip.kind].long.toLowerCase()}</>}.
          <button className="wiki-close" onClick={() => setTip(undefined)} aria-label="Hide">✕</button>
        </div>
      )}
    </aside>
  );
}
