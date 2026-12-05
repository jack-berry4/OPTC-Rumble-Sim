/**
 * While a Grand Party season is on (user 2026-12-01): a note at the top of the site to change your GP leader after your
 * matches, from the season's second day. Closing it hides it until the next season.
 */
import { useState } from "react";
import { seasonAt, type GpSeasonsFile } from "../engine/gp";

const KEY = "rumble-sim-gp-banner-closed";
const DAY = 24 * 3600;

export function GpSeasonBanner(props: { file?: GpSeasonsFile }) {
  const [closed, setClosed] = useState<string | null>(() => { try { return localStorage.getItem(KEY); } catch { return null; } });
  if (!props.file) return null;
  const s = seasonAt(props.file);
  const now = Date.now() / 1000;
  // not on the season's first day: there are no matches to change it after yet (user 2026-12-04)
  if (!s || now < s.start + DAY || now > s.end) return null;
  const id = String(s.id);
  if (closed === id) return null;
  const ends = new Date(s.end * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return (
    <div className="gp-season-banner" role="note">
      <span>
        <b>Grand Party Ongoing!</b> Reminder to change your Grand Party leader after your matches!
        <span className="gp-season-ends"> (ends {ends})</span>
      </span>
      <button className="gp-season-x" aria-label="Close until the next Grand Party" title="Close until the next Grand Party"
        onClick={() => { setClosed(id); try { localStorage.setItem(KEY, id); } catch { /* storage unavailable */ } }}>×</button>
    </div>
  );
}
