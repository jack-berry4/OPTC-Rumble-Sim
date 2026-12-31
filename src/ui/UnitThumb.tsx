import { useState } from "react";
import { portraitOf } from "../engine/boss";
import { PREVIEW_PORTRAITS } from "../data/previewUnits";

const IMAGE_HOST = "https://2shankz.github.io/optc-db.github.io/api/images/thumbnail/";

/**
 * OPTC-DB square thumbnail URLs, mirroring utils.getThumbnailUrl on the OPTC-DB site.
 * VS / dual forms (ids like 4529.1) use "4529-1.png". Global art first, Japanese as fallback.
 */
export function thumbUrls(unitId: number): string[] {
  const id = portraitOf(unitId); // an Assault Rumble boss shows its base unit
  const base = Math.floor(id);
  const form = Number.isInteger(id) ? undefined : String(id).split(".")[1];
  const folder = `${Math.trunc(base / 1000)}/${Math.trunc((base % 1000) / 100)}00`;
  const file = form ? `${base}-${form}` : String(base).padStart(4, "0");
  const urls = ["glo", "jap"].map((r) => `${IMAGE_HOST}${r}/${folder}/${file}.png`);
  // an announced unit OPTC-DB has no art for yet: a portrait cut from the announcement's art (public/preview/)
  return PREVIEW_PORTRAITS.has(id) ? [...urls, `preview/${id}.png`] : urls;
}

/**
 * Which of a unit's URLs failed already in this visit: a Japan-only unit's global art is a 404, so once one portrait
 * found that out, the unit's other portraits (the page shows the same unit in many places) go straight to the next.
 */
const FAILED = new Map<number, number>();
const firstTry = (id: number) => FAILED.get(id) ?? 0;
const failed = (id: number, i: number) => { if (i + 1 > firstTry(id)) FAILED.set(id, i + 1); };

/** Square unit portrait with automatic fallback (global → Japanese → color placeholder). */
export function UnitThumb(props: { id: number; size: number; colorClass?: string; title?: string; badge?: string | null }) {
  // an Assault Rumble boss shows its own type badge (the game's, public/game-ui/type/) over its base unit's
  if (props.badge) {
    const t = props.badge.replace(/[[\]]/g, "");
    return (
      <span className="thumb-wrap" style={{ width: props.size, height: props.size }} title={props.title}>
        <UnitThumb {...props} badge={undefined} />
        <img className="type-badge" src={`game-ui/type/${t}.png`} alt={t} />
      </span>
    );
  }
  return <PlainThumb key={props.id} {...props} />; // a new unit in the same spot starts its own fallback
}

function PlainThumb(props: { id: number; size: number; colorClass?: string; title?: string }) {
  const urls = thumbUrls(props.id);
  const [i, setI] = useState(() => firstTry(props.id));
  const style = { width: props.size, height: props.size };
  if (i >= urls.length) return <span className={`thumb thumb-missing ${props.colorClass ?? ""}`} style={style} title={props.title}>{props.size >= 30 && `#${props.id}`}</span>; // the newest units: no art yet
  return (
    <img
      className="thumb"
      src={urls[i]}
      width={props.size}
      height={props.size}
      style={style}
      alt=""
      title={props.title}
      loading="lazy"
      decoding="async"
      onError={() => { failed(props.id, i); setI(i + 1); }}
    />
  );
}

/** SVG version for the battle field. */
export function SvgThumb(props: { id: number; size: number; x: number; y: number }) {
  return <SvgThumbOf key={props.id} {...props} />;
}
function SvgThumbOf(props: { id: number; size: number; x: number; y: number }) {
  const urls = thumbUrls(props.id);
  const [i, setI] = useState(() => firstTry(props.id));
  if (i >= urls.length) return <text x={props.x + props.size / 2} y={props.y + props.size / 2} textAnchor="middle" dominantBaseline="central" fontSize={props.size / 4.5} fill="#fff">#{props.id}</text>;
  return (
    <image
      href={urls[i]}
      x={props.x}
      y={props.y}
      width={props.size}
      height={props.size}
      onError={() => { failed(props.id, i); setI(i + 1); }}
      preserveAspectRatio="xMidYMid slice"
    />
  );
}
