/**
 * The unit tier list (src/engine/metaTiers.ts): the relevant units of a side in tiers, from the site's meta run.
 * Hover (or tap) a unit for the units it works best and is played with, and how easy it is to replace. Loaded lazily.
 *
 * Public text gives the findings only, never the run's specifics (user 2026-12-22: "shouldnt have any mention of the
 * specifics of the run ... okay to say there was a meta run and the date it went up to but dont say the numbers"): no
 * battle counts, shares or thresholds; only a rough "+X points of win rate" ("you can only talk about the general / vague
 * +X increase in winrate"), rounded. Support recruits count as one partner ("combine all supporter rare
 * recruits into just one").
 */
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { UnitDb } from "../data/buildDb";
import type { KeyGroup, RumbleType, UnitRecord } from "../data/schema";
import { META, newerThanMeta, type MetaSide } from "../engine/meta";
import { TIERS, tierList, type Tier, type TierUnit } from "../engine/metaTiers";
import { synergy } from "../engine/synergy";
import { boxValue } from "../engine/boxValue";
import { lowBuild } from "../engine/lowBuilds";
import { groupKey } from "../engine/keyTiers";
import { shortName } from "../engine/team";
import type { SavedTeam } from "../engine/teamCode";
import type { MemberConfig } from "../engine/types";
import { isSupportRecruit } from "../engine/genPool";
import { sameUnit } from "../engine/twins";
import { colorClass } from "./TeamEditor";
import { UnitThumb } from "./UnitThumb";
import "./tierList.css";

/** Phones and narrow windows: the card goes from beside the tiers to a sheet over the bottom (tierList.css). */
const NARROW_TL = "(max-width: 820px)";

const SIDES: [MetaSide, string, string][] = [
  ["atk", "Rumble attack", "teams that win against the defenses players set"],
  ["def", "Rumble defense", "teams that hold against the attacks players use"],
  ["assault", "Assault Rumble", "teams with the best scores against the boss teams"],
];
/** Hidden for now (user 2026-12-22: "hide the assault rumble tier list for now"): its data is the old engine's run, and it has no box value. */
const SHOWN = SIDES.filter(([s]) => s !== "assault");

/** What each tier means, in words (the rule's numbers stay private: src/engine/metaTiers.ts). */
/**
 * The newest day the list covers every unit released (user 2026-12-23: "update it to the most recent date that theres
 * no new units, aka dec 23 for now"): checked by hand; the run's own newest unit (META.dataUpTo) when that's later.
 */
const UNITS_AS_OF = "2026-12-23";
const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/**
 * A unit's origin group. A 5★ form of a 6★ unit (OPTC-DB evolutions) is its 6★ form's group (user 2026-12-23: the 5★
 * forms of Rumble Legends came out as Rumble RR; they're legends, and get no key or Limit Break until evolved).
 */
function originOf(db: UnitDb, r: UnitRecord): KeyGroup {
  const six = r.sixStarForm != null ? db.byId.get(r.sixStarForm) : undefined;
  return six?.keyGroup ?? r.keyGroup;
}

/** A 5★ form of a 6★ unit, or a 6★ form of a 6+ unit (the evolved form is in Rumble too). */
const preEvolution = (db: UnitDb, r: UnitRecord) =>
  (r.sixStarForm != null && db.byId.has(r.sixStarForm)) || (r.plusForm != null && db.byId.has(r.plusForm));

/** The picked origin's Rumble key: what it gives and what it costs (src/engine/keyTiers.ts). */
function KeyInfo({ g }: { g: KeyGroup }) {
  const o = ORIGINS.find((x) => x.g === g)!, k = groupKey(g), c = k.cost;
  return (
    <div className="tl-keyinfo">
      <h4>{o.short} Rumble key</h4>
      <p className="muted">{o.full}</p>
      <p><b>Boosts:</b> {k.boosts.join(", ")}.</p>
      {k.ability && <p><b>Key ability:</b> {k.ability}.</p>}
      <p><b>Cost:</b> {c.keys}× {c.key}, {c.jewels}× Guiding Stone Jewel (its color), {c.drinks}× Training Drink L. Needs Lv {c.minLevel}.</p>
      <p className="muted">The key most units of this group get; a few get a different one.</p>
    </div>
  );
}

const tierText = (side: MetaSide): Record<Tier, string> => side === "assault" ? {
  S: "Top pick: a core part of the best teams against the bosses",
  A: "Strong pick: common in the best teams against the bosses",
  B: "Good pick: in several strong teams",
  C: "Situational: in some strong teams",
  D: "Relevant, but rarely the best pick",
} : {
  S: "Top pick: a core part of the best teams, or a big boost for most accounts",
  A: "Strong pick: common in the best teams, or a clear boost for most accounts",
  B: "Good pick: in several strong teams, or a boost for many accounts",
  C: "Situational: in some strong teams, or a boost for some accounts",
  D: "Relevant, but rarely the best pick",
};

// a unit's Rumble style: only ever its short name (user 2026-12-22: no long names, and it's the style, not the type)
const STYLES: RumbleType[] = ["ATK", "DEF", "SPT", "DBF", "RCV", "BAL"];
/**
 * The filter: where a unit comes from, in the Rumble key's groups (user 2026-12-23: "make the sorting by the unit
 * origins ... use the same borders as rumble keys use"); every unit is in exactly one. Short names on the buttons, the
 * full ones on hover.
 */
const ORIGINS: { g: KeyGroup; short: string; full: string }[] = [
  { g: "super", short: "Super Sugo", full: "Super Sugo-Fest exclusives" },
  { g: "anni", short: "Anniversary", full: "Anniversary legends" },
  { g: "rumbleLegend", short: "Rumble Legend", full: "Rumble Legends: legends from the Rumble Sugo-Fests" },
  { g: "legend", short: "EOM Legend", full: "End-of-month (EOM) legends" },
  { g: "tmKizuna", short: "TM / Kizuna", full: "Treasure Map (TM) and Kizuna Clash units" },
  { g: "rumbleRR", short: "Rumble RR", full: "Rumble rare recruits (RR)" },
  { g: "rr", short: "RR / F2P", full: "Rare recruits (RR) and free-to-play (F2P) units" },
];
const RELY: Record<"key" | "some" | "easy", string> = { key: "Hard to replace", some: "Some subs", easy: "Easy to swap" };

/** The game's support-only characters (bench fillers): interchangeable, so they show as one. */
const isSupport = (u: unknown) => !!u && (!!(u as { supportOnly?: boolean }).supportOnly || isSupportRecruit(u as Parameters<typeof isSupportRecruit>[0]));

/**
 * The tiers are fixed: they come only from the site's meta run (shipped with the site, changed when we run it again),
 * never from the user's own teams (user 2026-12-12). The user's saved teams only add a line to the card: how many of
 * them use the unit.
 */
/** One portrait in the tiers. */
const Tile = memo(function Tile(props: {
  u: TierUnit; r: UnitRecord; on: boolean; mate: boolean; grey: boolean;
  onHover: (id: number | undefined) => void; onToggle: (id: number) => void;
}) {
  const { u, r } = props;
  return (
    <button className={`tl-unit ${props.on ? "on" : ""} ${props.mate ? "mate" : ""} ${props.grey ? "tl-not-owned" : ""}`}
      aria-label={shortName(r.name)} onMouseEnter={() => props.onHover(u.id)} onMouseLeave={() => props.onHover(undefined)} onFocus={() => props.onHover(u.id)}
      onClick={() => props.onToggle(u.id)}>
      <UnitThumb id={u.id} size={46} colorClass={colorClass(r)} />
      {u.reliance && u.reliance.loss >= 2.95 && u.mix > 0.001 && <span className="tl-key" title="Hard to replace in its teams" />}
    </button>
  );
});

export function TierList(props: { db: UnitDb; side?: MetaSide; saved?: SavedTeam[]; box?: MemberConfig[]; boxName?: string; onClose: () => void }) {
  const { db } = props;
  const [side, setSide] = useState<MetaSide>(props.side && SHOWN.some(([s]) => s === props.side) ? props.side : "atk");
  const [origin, setOrigin] = useState<KeyGroup | "">("");
  const [hidePre, setHidePre] = useState(false);
  // split each tier by cost (user 2026-12-12: "should be able to split by cost, the style isn't as relevant, still is
  // a lil tho") or by style
  const [split, setSplit] = useState<"" | "cost" | "style">("");
  const [q, setQ] = useState("");
  // units not in your box: shown, greyed out or hidden (user 2026-12-12)
  const [boxView, setBoxView] = useState<"" | "grey" | "hide">("");
  const [pinned, setPinned] = useState<number | undefined>();
  const [hover, setHover] = useState<number | undefined>();
  // a phone (no hover, the card under the filters): a tapped unit's card is a sheet over the bottom of the screen, so
  // the list stays where it was (user 2026-12-23)
  const [narrow, setNarrow] = useState(() => typeof matchMedia === "function" && matchMedia(NARROW_TL).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia(NARROW_TL);
    const ch = () => setNarrow(mq.matches);
    mq.addEventListener("change", ch);
    return () => mq.removeEventListener("change", ch);
  }, []);
  // (the listener reads the latest pinned unit and close handler through a ref: added once, not on every render)
  const keyState = useRef({ pinned, onClose: props.onClose });
  keyState.current = { pinned, onClose: props.onClose };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { if (keyState.current.pinned != null) setPinned(undefined); else keyState.current.onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // the same unit under two ids (motion artwork etc.) counts as one (src/engine/twins.ts)
  const same = useMemo(() => sameUnit(db), [db]);
  const list = useMemo(() => tierList(side, same).filter((u) => db.byId.has(u.id)), [side, db, same]);
  const inBox = useMemo(() => new Set((props.box ?? []).filter((m) => !m.boss).map((m) => same(m.unitId))), [props.box, same]);
  const hasBox = inBox.size > 0;
  const owned = (id: number) => !hasBox || inBox.has(same(id));
  const byId = useMemo(() => new Map(list.map((u) => [u.id, u])), [list]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return list.filter((u) => {
      const r = db.byId.get(u.id)!;
      if (origin && originOf(db, r) !== origin) return false;
      if (hidePre && preEvolution(db, r)) return false;
      if (boxView === "hide" && !owned(u.id)) return false;
      return !s || [u.id, ...u.same].some((id) => { const x = db.byId.get(id); return !!x && `${x.name} ${(x.aliases ?? []).join(" ")}`.toLowerCase().includes(s); });
    });
  }, [list, db, origin, hidePre, q, boxView, inBox]);
  // how many of the user's own saved teams use each unit (shown in the card only; never moves a tier)
  const savedTeams = useMemo(() => (props.saved ?? []).filter((t) => !t.team.members.some((m) => m?.boss)), [props.saved]);
  const savedUse = useMemo(() => {
    const m = new Map<number, number>();
    for (const t of savedTeams) for (const id of new Set(t.team.members.map((x) => (x ? same(x.unitId) : undefined)).filter((x): x is number => x != null))) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  }, [savedTeams, same]);
  // support recruits (the game's support-only characters): bench fillers, one place for all of them
  // (the unit index carries the game's flag; full records are checked directly), newest first
  const supports = useMemo(() => db.all.filter(isSupport).sort((a, b) => b.id - a.id), [db]);
  const newer = useMemo(() => db.all.filter((u) => newerThanMeta(u) && u.cost > 0), [db]);
  const pick = (id: number | undefined) => {
    setPinned(id);
    if (id == null) setHover(undefined);
    else if (narrow) setTimeout(() => document.querySelector(".tl-card.tl-sheet")?.scrollTo({ top: 0 }), 0);
  };
  // the phone's Back button closes the sheet (an entry of its own in the history while it's open)
  const sheetOpen = narrow && pinned != null;
  const sheetEntry = useRef(false);
  useEffect(() => {
    if (sheetOpen && !sheetEntry.current) { history.pushState({ ...(history.state ?? {}), tlSheet: true }, ""); sheetEntry.current = true; }
    if (!sheetOpen && sheetEntry.current) { sheetEntry.current = false; if (history.state?.tlSheet) history.back(); }
  }, [sheetOpen]);
  useEffect(() => {
    const back = () => { if (sheetEntry.current && !history.state?.tlSheet) { sheetEntry.current = false; setPinned(undefined); setHover(undefined); } };
    window.addEventListener("popstate", back);
    return () => { window.removeEventListener("popstate", back); if (sheetEntry.current) { sheetEntry.current = false; if (history.state?.tlSheet) history.back(); } };
  }, []);
  // a tap on a phone also "hovers" (and it stays): there only the tapped unit counts
  const focus = narrow ? pinned : pinned ?? hover;
  const fu = focus != null ? byId.get(focus) : undefined;

  const text = tierText(side);
  // a click on a tile pins it (or unpins it): one handler for every tile, so the tiles (memoized) only redraw when their
  // own look changes, not on every hover
  const toggleRef = useRef((_id: number) => {});
  toggleRef.current = (id: number) => pick(pinned === id ? undefined : id);
  const onToggle = useMemo(() => (id: number) => toggleRef.current(id), []);
  const mates = useMemo(() => new Set(fu?.partners.map((p) => p.id)), [fu]);
  const tile = (u: TierUnit) => (
    <Tile key={u.id} u={u} r={db.byId.get(u.id)!} on={focus === u.id} mate={mates.has(u.id)} grey={boxView === "grey" && !owned(u.id)} onHover={setHover} onToggle={onToggle} />
  );

  return (
    <div className="modal-backdrop tl-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal tl" role="dialog" aria-modal="true" aria-label="Tier List">
        <div className="modal-head">
          <h3>Tier List</h3>
          <div className="seg" role="tablist">
            {SHOWN.map(([s, label, help]) => (
              <button key={s} role="tab" aria-selected={side === s} className={side === s ? "on" : undefined} title={help} onClick={() => { setSide(s); setPinned(undefined); }}>{label}</button>
            ))}
          </div>
          <button className="icon" title="Close" onClick={props.onClose}>✕</button>
        </div>
        <p className="muted small tl-intro">
          Based on many simulated battles, played with the same battle engine the site uses.{" "}
          <b>It may not reflect the real game or your own experience.</b>{" "}
          {side === "assault"
            ? <>Units are ranked by how often they show up in the best teams the simulator found against the bosses. </>
            : <>Units are ranked by how often they show up in the strongest teams and how much they improve a typical account's best team, whichever is higher. </>}
          <span className="no-touch">Hover or click a unit for more.</span><span className="touch-only">Tap a unit for more.</span>
        </p>
        <p className="small tl-date">Units included: <b>up to {fmtDay(UNITS_AS_OF > META.dataUpTo ? UNITS_AS_OF : META.dataUpTo)}</b></p>
        <div className="tl-filters">
          <div className="seg small">
            <button className={!origin ? "on" : undefined} onClick={() => setOrigin("")}>All</button>
            {ORIGINS.map((o) => <button key={o.g} className={origin === o.g ? "on" : undefined} title={o.full} onClick={() => setOrigin(origin === o.g ? "" : o.g)}>{o.short}</button>)}
          </div>
          <div className="seg small" title="Split each tier into groups">
            <span className="muted small tl-split-label">Split:</span>
            <button className={!split ? "on" : undefined} onClick={() => setSplit("")}>None</button>
            <button className={split === "cost" ? "on" : undefined} onClick={() => setSplit("cost")}>By cost</button>
            <button className={split === "style" ? "on" : undefined} onClick={() => setSplit("style")}>By style</button>
          </div>
          {hasBox && (
            <div className="seg small" title={`Units not in your box (${props.boxName ?? "My box"})`}>
              <span className="muted small tl-split-label">Not in my box:</span>
              <button className={!boxView ? "on" : undefined} onClick={() => setBoxView("")}>Show</button>
              <button className={boxView === "grey" ? "on" : undefined} onClick={() => setBoxView("grey")}>Grey out</button>
              <button className={boxView === "hide" ? "on" : undefined} onClick={() => setBoxView("hide")}>Hide</button>
            </div>
          )}
          <input className="tl-search" placeholder="Find a unit…" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="small tl-check" title="Hide 5★ forms that have a 6★ form, and 6★ forms that have a 6+ form">
            <input type="checkbox" checked={hidePre} onChange={(e) => setHidePre(e.target.checked)} /> Hide pre-evolutions
          </label>
        </div>
        <div className="tl-body">
          <div className="tl-tiers">
            {TIERS.map((t) => {
              const us = shown.filter((u) => u.tier === t);
              if (!us.length) return null;
              const costs = [...new Set(us.map((u) => db.byId.get(u.id)!.cost))].sort((a, b) => b - a);
              const groups: (readonly [string, TierUnit[]])[] = split === "style"
                ? STYLES.map((ty) => [ty, us.filter((u) => db.byId.get(u.id)!.style === ty)] as const).filter(([, g]) => g.length)
                : split === "cost" ? costs.map((c) => [`${c} cost`, us.filter((u) => db.byId.get(u.id)!.cost === c)] as const) : [["", us] as const];
              return (
                <section key={t} className={`tl-row tl-${t}`}>
                  <div className="tl-label" title={text[t]}><b>{t}</b><span className="small">{us.length}</span></div>
                  <div className="tl-units">
                    {groups.map(([ty, g]) => (
                      <div key={ty} className="tl-group">
                        {ty && <span className="tl-group-name muted small">{ty}</span>}
                        {g.map(tile)}
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
            {!shown.length && <p className="muted small">No relevant unit matches.</p>}
          </div>
          {narrow && fu && <button className="tl-sheet-backdrop" aria-label="Close the unit's card" onClick={() => pick(undefined)} />}
          <aside className={`tl-card ${narrow && fu ? "tl-sheet" : ""}`} aria-live="polite">
            {narrow && fu && <button className="icon tl-sheet-close" title="Close" onClick={() => pick(undefined)}>✕</button>}
            {fu ? <UnitCardInfo db={db} u={fu} side={side} byId={byId} onPick={(id) => pick(id)} pinned={pinned === fu.id} saved={{ n: savedUse.get(fu.id) ?? 0, of: savedTeams.length }} owned={hasBox ? inBox.has(fu.id) : undefined} /> : (
              <div className="small tl-legend">
                {origin && <KeyInfo g={origin} />}
                <h4>What the tiers mean</h4>
                <ul className="tl-legend-tiers">
                  {TIERS.map((t) => {
                    const [name, rest] = text[t].split(": ");
                    return (
                      <li key={t}>
                        <span className={`tl-letter tl-${t}`}>{t}</span>
                        <span><b>{name}</b>{rest && <span className="muted"> · {rest}</span>}</span>
                      </li>
                    );
                  })}
                </ul>
                <h4>Good to know</h4>
                <ul className="tl-legend-notes muted">
                  <li><span className="tl-legend-dot" aria-hidden="true" /> A dot on a portrait: hard to replace in its teams.</li>
                  <li>Two artworks of one unit (like the two emperor Shanks) count as one.</li>
                  <li>Units the simulator can't fully model yet may sit too high or too low.</li>
                </ul>
                <p className="muted"><span className="no-touch">Hover or click a unit to see its details here.</span><span className="touch-only">Tap a unit to see its details.</span></p>
              </div>
            )}
          </aside>
        </div>
        {supports.length > 0 && (
          <section className="tl-game tl-supports">
            <h4>Support recruits <span className="muted small">— any of them can fill a bench place that rarely comes in (the generator's "Also try support recruits"); newest first, the letter is this list's tier</span></h4>
            <div className="tl-game-row">
              {supports.map((r) => {
                const u = byId.get(same(r.id));
                return (
                  <button key={r.id} className="tl-game-unit" title={`${shortName(r.name)}: support recruit${u ? `; tier ${u.tier} here` : ""}${savedUse.get(same(r.id)) ? `; in ${savedUse.get(same(r.id))} of your saved teams` : ""}`}
                    onClick={() => u && pick(u.id)} onMouseEnter={() => u && setHover(u.id)} onMouseLeave={() => setHover(undefined)}>
                    <UnitThumb id={r.id} size={34} colorClass={colorClass(r)} />
                    <span className={`tl-letter tl-${u?.tier ?? "none"}`}>{u?.tier ?? "–"}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
        {newer.length > 0 && (
          <p className="muted small">Not rated yet (released after the run): {newer.slice(0, 12).map((u) => shortName(u.name)).join(", ")}{newer.length > 12 ? ` and ${newer.length - 12} more` : ""}.</p>
        )}
      </div>
    </div>
  );
}

function UnitCardInfo(props: { db: UnitDb; u: TierUnit; side: MetaSide; byId: Map<number, TierUnit>; pinned: boolean; onPick: (id: number) => void; saved: { n: number; of: number }; owned?: boolean }) {
  const { db, u } = props;
  const r = db.byId.get(u.id)!;
  const mini = ({ id, note }: { id: number; note?: string }) => {
    const x = db.byId.get(id);
    if (!x) return null;
    if (isSupport(x)) return (
      <span key="support" className="tl-mini" title="Any support recruit: they're interchangeable here">
        <UnitThumb id={id} size={30} colorClass={colorClass(x)} />
        <span className="small">Support{note ? ` ${note}` : ""}</span>
      </span>
    );
    return (
      <button key={id} className="tl-mini" title={`${shortName(x.name)}${props.byId.has(id) ? ` (tier ${props.byId.get(id)!.tier})` : ""}`} onClick={() => props.onPick(id)}>
        <UnitThumb id={id} size={30} colorClass={colorClass(x)} />
        {note && <span className="small">{note}</span>}
      </button>
    );
  };
  /** Units in order, support recruits merged into one entry (where the first of them stood, with their best number). */
  const merged = (xs: { id: number; v?: number }[]) => {
    const sup = xs.filter((x) => isSupport(db.byId.get(x.id)));
    const top = sup.length ? Math.max(...sup.map((x) => x.v ?? -Infinity)) : undefined;
    let seen = false;
    return xs.flatMap((x) => {
      if (!isSupport(db.byId.get(x.id))) return [x];
      if (seen) return [];
      seen = true;
      return [{ id: x.id, v: top != null && Number.isFinite(top) ? top : undefined }];
    });
  };
  const plus = (v: number | undefined) => (v == null ? undefined : `+${Math.max(0, Math.round(v))}`);
  const syn = props.side === "assault" ? undefined : synergy(props.side, u.id);
  // its own death special (the game data, via the unit index)
  const death = !!(r as { deathSpecial?: boolean }).deathSpecial;
  // low level: only where its teams often play it there (metaTiers LOW); Lv 1 is the death-special line's when it has one
  const lowNote = [u.low?.often99 ? "Lv 99 (without LLB)" : "", !death && u.low?.often1 ? "Lv 1" : ""].filter(Boolean).join(", ");
  // often better with less invested (lab run H4): Lv 99 with nothing else, or no key
  const less = props.side === "assault" ? undefined : lowBuild(props.side, [u.id, ...u.same]);
  // user 2026-12-23: a share of its teams, only where it's at least 15% (lowBuilds)
  const p5 = (x: number) => `${Math.round(x * 100)}%`;
  // (Lv 1 from the H7 ladder; a death-special unit's Lv 1 has its own line above)
  const lessParts = [less?.bare != null ? `at Lv 99 with nothing invested (${p5(less.bare)})` : "", less?.lv1 != null && !death ? `at Lv 1 (${p5(less.lv1)})` : "", less?.nokey != null ? `without its key (${p5(less.nokey)})` : ""].filter(Boolean);
  const orList = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(", ")} or ${a.at(-1)}` : a[0] ?? "with less invested");
  const best = syn ? merged(syn.partners.map((p) => ({ id: p.id, v: p.lift }))).map((p) => ({ id: p.id, note: plus(p.v) })) : [];
  const played = merged(u.partners.map((p) => ({ id: p.id }))).map((p) => ({ id: p.id }));
  const subs = u.reliance ? merged(u.reliance.subs.map((x) => ({ id: x.id }))).map((p) => ({ id: p.id })) : [];
  // what it adds to a typical account's best team (rounded; lab run H3)
  const bv = props.side === "assault" ? undefined : boxValue(props.side, u.id);
  const adds = bv ? Math.round((bv.small + bv.big) / 2) : undefined;
  const relies = syn?.relies && !isSupport(db.byId.get(syn.relies.id)) ? syn.relies.id : undefined;
  return (
    <div className="tl-info">
      <div className="tl-info-head">
        <UnitThumb id={u.id} size={56} colorClass={colorClass(r)} />
        <div>
          <b>{shortName(r.name)}</b>
          <div className="muted small">{r.style} · {r.color?.replace(/[[\]]/g, "") ?? "dual"} · {r.cost} cost · {ORIGINS.find((o) => o.g === originOf(db, r))?.short}{r.sixStarForm != null ? " (5★ form)" : ""}</div>
          <div className="small"><span className={`tl-letter tl-${u.tier}`}>{u.tier}</span> {tierText(props.side)[u.tier]}</div>
        </div>
      </div>
      <ul className="tl-facts small">
        {adds != null && adds >= 1 && <li><b>Worth getting</b>: about +{adds} points of win rate to a typical account's best team without it</li>}
        {r.sixStarForm != null && <li><b>5★ form</b> of a 6★ unit: no Rumble key or Limit Break until it's evolved</li>}
        {death && <li><b>Has a death special</b>: worth fielding at Lv 1, where it falls early and its special fires</li>}
        {lowNote && <li><b>Good at a low level</b>: its teams often play it at {lowNote}</li>}
        {less?.any != null && (
          <li>
            <b>{less.any >= 0.5 ? "Often" : "Sometimes"} better with less invested</b>: in about {p5(less.any)} of its teams it wins more {orList(lessParts)}. Lower stats, speed most of all, change when it acts. {less.any >= 0.5 ? "Worth keeping a low copy, or holding off on investing in it." : "A low copy can be worth keeping for those teams."}
          </li>
        )}
        {props.owned != null && <li className={props.owned ? "" : "muted"}>{props.owned ? "In your box" : "Not in your box"}</li>}
        {u.same.length > 0 && <li className="muted">Same unit as {u.same.map((id) => `${id}`).join(", ")} (another artwork): counted together</li>}
        {props.saved.of > 0 && <li>In <b>{props.saved.n}</b> of your {props.saved.of} saved teams <span className="muted">(yours only; tiers don't change with it)</span></li>}
      </ul>
      {relies != null && <div className="tl-sub small"><b className="tl-rely-some">Best next to {shortName(db.byId.get(relies)?.name ?? "")}</b></div>}
      {best.length > 0 && (
        <div className="tl-sub">
          <div className="muted small">Works best with (extra points of win rate together)</div>
          <div className="tl-minis">{best.map(mini)}</div>
        </div>
      )}
      {played.length > 0 && (
        <div className="tl-sub">
          <div className="muted small">Played with most</div>
          <div className="tl-minis">{played.map(mini)}</div>
        </div>
      )}
      {u.reliance && (
        <div className="tl-sub">
          <div className="small"><b className={`tl-rely-${u.reliance.level}`}>{RELY[u.reliance.level]}</b></div>
          {subs.length > 0 && <div className="tl-minis"><span className="muted small">Subs:</span>{subs.map(mini)}</div>}
        </div>
      )}
      {!props.pinned && <p className="muted small no-touch">Click to keep this open.</p>}
    </div>
  );
}
