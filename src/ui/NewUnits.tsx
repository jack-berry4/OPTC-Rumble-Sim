/**
 * "New Unit Breakdown" (user 2026-12-23: its own button next to "Tier List"): announced units that aren't out yet, each with its artwork, Rumble
 * kit, and what the site's simulated battles suggest (src/engine/newUnits.ts). Not part of the tiers.
 */
import { useEffect, useState } from "react";
import type { UnitDb } from "../data/unitDb";
import type { UnitRecord } from "../data/schema";
import { patternToString, resilienceToString } from "../data/rumbleText";
import { NEW_UNITS, NEW_UNITS_SOURCE, NEW_UNITS_TITLE, type NewUnitWriteup } from "../engine/newUnits";
import { shortName } from "../engine/team";
import { colorClass } from "./TeamEditor";
import { Typed } from "./Typed";
import { UnitThumb } from "./UnitThumb";
import "./tierList.css";
import "./newUnits.css";
import { FROM_OLDER_RULES } from "../engine/metaTiers";

/** Whether there's anything to show (the button only appears then). */
export const hasNewUnits = (db: UnitDb) => NEW_UNITS.some((w) => db.byId.has(w.id));

export function NewUnits(props: { db: UnitDb; onClose: () => void }) {
  const shown = NEW_UNITS.filter((w) => props.db.byId.has(w.id));
  // the cards read each unit's detail (stats, kit), which loads on demand
  const [ready, setReady] = useState(() => shown.every((w) => props.db.hasDetail(w.id)));
  useEffect(() => {
    let live = true;
    void props.db.ensure(shown.map((w) => w.id)).then(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, [props.db]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="modal-backdrop tl-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
    <div className="modal tl" role="dialog" aria-modal="true" aria-label="New Unit Breakdown">
    <div className="modal-head">
      <h3>New Unit Breakdown</h3>
      <button className="icon" title="Close" onClick={props.onClose}>✕</button>
    </div>
    <div className="nu">
      <p className="muted small nu-intro">
        <b>{NEW_UNITS_TITLE}.</b> {NEW_UNITS_SOURCE} They're on the site as previews (marked PREVIEW in the unit search)
        until OPTC-DB adds their Rumble data, with each kit read from OPTC-DB's text. Not part of the Tier List: these notes come from
        simulated battles of each unit at full build on many sample accounts and against today's strongest teams.{FROM_OLDER_RULES && " They were made before the latest battle rule update, so some may change."}
      </p>
      {shown.length === 0 && <p className="muted">No announced units right now.</p>}
      {shown.map((w) => <Card key={w.id} db={props.db} w={w} ready={ready} />)}
    </div>
    </div>
    </div>
  );
}

function Mini(props: { db: UnitDb; id: number; size?: number }) {
  const r = props.db.byId.get(props.id);
  if (!r) return null;
  return (
    <span className="nu-mini" title={shortName(r.name)}>
      <UnitThumb id={props.id} size={props.size ?? 34} colorClass={colorClass(r)} />
    </span>
  );
}

const num = (n: number) => n.toLocaleString("en-US");
function targetText(t: UnitRecord["kit"]["target"]): string {
  if (t.criteria === "near") return "Nearest enemies";
  return `${t.comparator === "lowest" ? "Lowest" : "Highest"} ${t.criteria} enemies`;
}

/** The unit's own data, as the site uses it: stats, resistances, pattern, targets, potentials, crews. */
function Info(props: { r: UnitRecord }) {
  const { r } = props;
  const st = r.stats;
  const tags = r.tags.filter((t) => !t.includes("/") || t.endsWith("Devil Fruit User"));
  return (
    <dl className="nu-info small">
      <dt>Stats <span className="muted">(Lv {r.maxLevel})</span></dt>
      <dd className="nu-stats">
        <span>HP <b>{num(st.hp)}</b></span><span>ATK <b>{num(st.atk)}</b></span><span>RCV <b>{num(st.rcv)}</b></span>
        <span>DEF <b>{num(st.def)}</b></span><span>SPD <b>{num(st.spd)}</b></span>
      </dd>
      <dt>Classes</dt><dd>{r.classes.join(" / ")}</dd>
      {r.kit.resilience.length > 0 && (<>
        <dt>Resistances</dt>
        <dd><ul>{r.kit.resilience.map((x, i) => <li key={i}><Typed text={resilienceToString(x)} /></li>)}</ul></dd>
      </>)}
      <dt>Pattern</dt><dd>{r.kit.pattern.map((p) => patternToString(p)).join(" → ")}</dd>
      <dt>Targets</dt><dd>{targetText(r.kit.target)}</dd>
      {r.lb && r.lb.potentials.length > 0 && (<><dt>Potentials</dt><dd>{r.lb.potentials.map((p) => p.name).join(", ")}</dd></>)}
      {tags.length > 0 && (<><dt>Crews &amp; tags</dt><dd>{tags.join(", ")}</dd></>)}
    </dl>
  );
}

function Card(props: { db: UnitDb; w: NewUnitWriteup; ready: boolean }) {
  const { db, w, ready } = props;
  const r = db.byId.get(w.id)!;
  return (
    <article className="nu-card">
      <img className="nu-art" src={w.art} alt={r.name} loading="lazy" />
      <div className="nu-text">
        <div className="nu-head">
          <UnitThumb id={w.id} size={46} colorClass={colorClass(r)} />
          <div>
            <b>{r.name}</b>
            <div className="muted small">{r.style} · {r.color?.replace(/[[\]]/g, "") || "dual"} · {r.cost} cost</div>
          </div>
        </div>
        {w.headline
          ? <p className="nu-headline">{w.headline}</p>
          : <p className="muted small">Write-up coming soon: the test battles are still running.</p>}
        {(w.atk || w.def) && (
          <ul className="nu-sides small">
            {w.atk && <li><b>Attack:</b> {w.atk}</li>}
            {w.def && <li><b>Defense:</b> {w.def}</li>}
          </ul>
        )}
        {w.notes.length > 0 && <ul className="nu-notes small">{w.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
        {w.partners.length > 0 && (
          <div className="nu-sub">
            <div className="muted small">Goes well with</div>
            <div className="tl-minis">{w.partners.map((id) => <Mini key={id} db={db} id={id} />)}</div>
          </div>
        )}
        {w.teams.length > 0 && (
          <div className="nu-sub">
            <div className="muted small">Example teams <span title="Each side's best team with this unit when every unit on both sides is fully built (death-special units also tried at level 1). The first five start, the rest wait on the bench.">(all units maxed; first five start, the rest on the bench)</span></div>
            {w.teams.map((t, i) => (
              <div key={i} className="nu-team">
                <div className="small"><b>{t.title}</b>{t.note && <span className="muted"> · {t.note}</span>}</div>
                <div className="tl-minis">{t.units.map((id, k) => (id == null ? <span key={k} className="nu-empty" title="Empty place (cost limit)" /> : <Mini key={k} db={db} id={id} size={30} />))}</div>
              </div>
            ))}
          </div>
        )}
        <details className="nu-kit small">
          <summary>Rumble kit (read from OPTC-DB's text)</summary>
          {ready && r.stats && <Info r={r} />}
          {w.kit.map((p) => (
            <div key={p.title} className="nu-kit-part">
              <b>{p.title}</b>
              <ul>{p.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
            </div>
          ))}
        </details>
      </div>
    </article>
  );
}
