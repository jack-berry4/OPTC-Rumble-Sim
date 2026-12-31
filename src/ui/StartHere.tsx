/**
 * For first-time visitors (user 2026-12-30): a short "what do you want to do?" at the top, and a guide of 3-4 steps
 * that points at the real controls. The guide only starts when asked for. Easy to put away (user 2026-12-30: "easily
 * hidden away if they don't need it"): the card alone, or all help with the "?" marks. "Help" in the header brings it back.
 */
import { useEffect, useState } from "react";
import "./beginner.css";

export type Goal = "find" | "win";
interface Step { at: string; title: string; text: React.ReactNode }

const STEPS: Record<Goal, Step[]> = {
  find: [
    { at: ".team-def", title: "1. The team you want to beat", text: <>This is an example. Tap a portrait to change that unit, use <b>Load</b> for a ready-made team, or <b>📷 Import from screenshots</b> below the teams.</> },
    { at: ".gen-units-fold", title: "2. Which units", text: <>You don't need to enter your box. Set the batches you didn't pull to <b>Out</b>, then add or leave out any single unit yourself.</> },
    { at: ".gen-built-fold", title: "3. How they're built", text: <>Pick the build closest to most of your units. Single units can have their own. With a box loaded, the builds can come from it.</> },
    { at: ".gen-actions", title: "4. Search", text: <>Press the blue button. It plays thousands of battles and shows the best teams so far; you can pause any time.</> },
    { at: ".gen-actions", title: "5. When teams show up", text: <>Tap a unit on a team if you don't have it, and it searches again without it. <b>Use</b> puts a team in “Your team” above.</> },
  ],
  win: [
    { at: ".team-def", title: "1. The team you're up against", text: <>This is an example. Tap a portrait to change that unit, or use <b>Load</b> for a ready-made team.</> },
    { at: ".team-atk", title: "2. Your team", text: <>Five units on the field, up to three on the bench. The order matters. <b>Customize</b> sets each unit's level and upgrades.</> },
    { at: ".run-bar", title: "3. Run it", text: <><b>Run win rate</b> plays many battles and shows how often you win. <b>Run battle</b> plays one you can watch.</> },
  ],
};

export function StartHere(props: { onGuide: (g: Goal) => void; onTiers: () => void; onWiki: () => void; onClose: () => void; onHideAll: () => void }) {
  return (
    <section className="card start-here" aria-label="Start here">
      <div className="start-head">
        <h2>What do you want to do?</h2>
        <button className="start-hide" title="Hide this (Help at the top brings it back)" onClick={props.onClose}>Hide ✕</button>
      </div>
      <div className="start-goals">
        <button className="start-goal main" onClick={() => props.onGuide("find")}><b>Find a team that beats an opponent</b><span>No box needed: say what you don't have, and it searches for you.</span></button>
        <button className="start-goal" onClick={() => props.onGuide("win")}><b>See how often a team wins</b><span>Put in both teams and simulate the battles.</span></button>
        <button className="start-goal" onClick={props.onTiers}><b>See which units are good</b><span>The Tier List: the best units, and what they work with.</span></button>
      </div>
      <p className="muted small">Example teams are already loaded, so you can also just press a blue button and look around. How Rumble works is in the <button className="link" onClick={props.onWiki}>Rumble Mechanic Wiki</button>.</p>
      <p className="muted small start-all">Know your way around? <button className="link" onClick={props.onHideAll}>Hide all help</button>, also the <span className="term-q-like">?</span> marks. <b>Help</b> at the top brings it back.</p>
    </section>
  );
}

/** The guide: marks the control each step is about, with the text at the bottom of the screen. */
export function Guide(props: { goal: Goal; onClose: () => void }) {
  const [i, setI] = useState(0);
  const steps = STEPS[props.goal], s = steps[i]!;
  useEffect(() => {
    let el: Element | null = null, tries = 0, timer = 0;
    // the panel may still be loading
    const find = () => {
      el = document.querySelector(s.at);
      if (!el) { if (tries++ < 40) timer = window.setTimeout(find, 100); return; }
      el.classList.add("guide-at");
      const top = el.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: Math.max(0, top - 70), behavior: "auto" });
    };
    find();
    return () => { clearTimeout(timer); el?.classList.remove("guide-at"); };
  }, [s.at, i]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") props.onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [props]);
  return (
    <div className="guide" role="dialog" aria-label={`Guide, step ${i + 1} of ${steps.length}`}>
      <div aria-live="polite"><b>{s.title}</b><p>{s.text}</p></div>
      <div className="guide-foot">
        <button className="link small" onClick={props.onClose}>Skip the guide</button>
        <span className="muted small">{i + 1} of {steps.length}</span>
        <button disabled={!i} onClick={() => setI(i - 1)}>Back</button>
        <button className="primary" onClick={() => (i + 1 < steps.length ? setI(i + 1) : props.onClose())}>{i + 1 < steps.length ? "Next" : "Done"}</button>
      </div>
    </div>
  );
}
