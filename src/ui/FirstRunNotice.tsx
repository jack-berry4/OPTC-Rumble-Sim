/**
 * A one-time note before the first battle, win rate or team generator run in this browser (user 2026-12-01): the
 * results are simulated, Pirate Rumble has a lot of luck in it, and builds may differ from the real teams. Once read,
 * it isn't shown again.
 */
import { useSyncExternalStore } from "react";

const KEY = "rumble-sim-accuracy-note-v1";
let waiting: (() => void) | undefined;
const subs = new Set<() => void>();
const notify = () => subs.forEach((f) => f());

const seen = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };

/** Runs `go` now, or after the note is read the first time. */
export function afterAccuracyNote(go: () => void) {
  if (seen()) { go(); return; }
  waiting = go;
  notify();
}

/** The note, shown while a run waits for it (rendered once by the app). */
export function AccuracyNote() {
  const open = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => !!waiting);
  if (!open) return null;
  const close = (run: boolean) => {
    const go = waiting;
    waiting = undefined;
    if (run) { try { localStorage.setItem(KEY, "1"); } catch { /* storage unavailable */ } }
    notify();
    if (run) go?.();
  };
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
      <div className="modal accuracy-note" role="dialog" aria-modal="true" aria-labelledby="accuracy-note-title">
        <div className="modal-head">
          <h3 id="accuracy-note-title">Before you run it</h3>
        </div>
        <p>Win rates and scores here are a <b>simulation</b>, and they might not match what happens in the game:</p>
        <ul>
          <li><b>Pirate Rumble has a lot of luck in it.</b> A team that wins 70% of the time still loses 3 battles in 10.</li>
          <li>Results depend on the <b>levels and investments</b> of your units and the enemy's (level, limit break, cotton candy, skills). The real teams may be built differently from the ones here.</li>
          <li><b>Win rates can be unstable.</b> A team may only win because of its exact builds (e.g. which units have the lowest ATK). Overestimating the opponent's stats or underestimating your own (or the reverse) can give false win rates. The team generator checks its top teams with slightly changed builds and shows how far they fall.</li>
          <li>The simulator is <b>still a work in progress</b>. It is as close to the game as it can be made so far, but some mechanics may still be off.</li>
        </ul>
        <p className="muted small">Use the numbers as a guide, not a promise. The “Rumble Mechanic Wiki” explains what is measured and what is a best guess.</p>
        <div className="modal-foot">
          <button onClick={() => close(false)}>Cancel</button>
          <button className="primary" autoFocus onClick={() => close(true)}>Got it, run</button>
        </div>
      </div>
    </div>
  );
}
