/**
 * A "?" next to a word newcomers may not know: tap or click for one or two plain sentences (user 2026-12-30). Works on
 * touch, unlike hover text. The text sits at the bottom of the screen on phones, under the "?" elsewhere.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./beginner.css";

export const TERMS = {
  rumbleKey: ["Rumble key", "A one-time upgrade for a unit at level 120 (a few: 99). It raises its Rumble stats a lot and makes its special charge faster: usually the biggest single upgrade."],
  llb: ["LLB (Level Limit Break)", "Extra copies of a unit raise its max level from 99 to 105, 110, 120, 130 and 150."],
  limitBreak: ["Limit Break", "The unit's upgrade board in the game: more stats, potential abilities and sockets. The gold key opens its second part."],
  sockets: ["Sockets", "Slots on a unit, each up to level 5. In Rumble only their levels count: they raise HP, ATK and RCV."],
  potentials: ["Potentials", "Up to 3 potential abilities from the Limit Break, each level 1 to 5. In Rumble their levels raise HP, ATK and RCV."],
  cc: ["CC (cotton candy)", "Candy that adds HP, ATK and RCV to a unit. Your account's maximum is 100 to 200 per stat, set by your monuments."],
  mainSpecial: ["Main special level", "The level of the unit's special in the main game, not the Rumble one. It decides how much of the potentials' and sockets' boost counts."],
  deathSpecial: ["Death special", "Some units do their best move when they're knocked out. A weak, low-level copy goes down early on purpose to set it off."],
  seed: ["Seed", "The number of one particular battle. The same seed and teams always play out the same, so you can watch a battle again or share it."],
  vary: ["Vary enemy builds", "You rarely know exactly how built the enemy's units are. This plays some of the battles against slightly different builds, to see whether your win rate holds up."],
  bench: ["Bench", "Units 6 to 8 wait on the bench. One comes in each time a unit on the field is knocked out."],
} as const satisfies Record<string, readonly [string, string]>;
export type TermKey = keyof typeof TERMS;

export function Term({ k }: { k: TermKey }) {
  const [at, setAt] = useState<{ top: number; left: number }>();
  const ref = useRef<HTMLButtonElement>(null);
  const [name, text] = TERMS[k];
  useEffect(() => {
    if (!at) return;
    const close = (e: Event) => { if (!(e instanceof KeyboardEvent) || e.key === "Escape") if (!(e.target instanceof Node && ref.current?.contains(e.target))) setAt(undefined); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAt(undefined); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", close, true);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", close, true); };
  }, [at]);
  const toggle = (e: React.MouseEvent) => {
    // inside a label or a fold's title: only the help, not the checkbox or the fold
    e.preventDefault(); e.stopPropagation();
    if (at) { setAt(undefined); return; }
    const r = ref.current!.getBoundingClientRect(), w = Math.min(300, window.innerWidth - 16);
    setAt({ top: Math.min(r.bottom + 6, window.innerHeight - 130), left: Math.max(8, Math.min(r.left - 20, window.innerWidth - w - 8)) });
  };
  return (
    <>
      <button ref={ref} type="button" className="term-q" aria-expanded={!!at} aria-label={`What is ${name}?`} onClick={toggle}>?</button>
      {at && createPortal(<div className="term-pop" role="status" style={{ top: at.top, left: at.left }}><b>{name}</b> {text}</div>, document.body)}
    </>
  );
}
