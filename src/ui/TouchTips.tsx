import { useEffect, useRef, useState } from "react";

/**
 * Help text on touch screens (2026-12-23). The site explains its buttons and labels in tooltips (`title`), which a
 * phone can't show: there's no hover. Here, on a touch screen only:
 * - press and hold anything with help text: the text shows in a bubble (the tap that ends the hold does nothing);
 * - tap plain text with help text (not a button, link or field): the bubble shows at once.
 * The next tap anywhere, a scroll or a resize closes it. Mouse users keep the browser's own tooltips.
 */
const HOLD_MS = 450;
const MOVE_PX = 10;
const INTERACTIVE = "button, a, input, select, textarea, summary, label, [role=button], [role=tab], [role=radio], [role=option], [draggable=true], [contenteditable=true]";

/** The help text for a touched element: its own or its nearest ancestor's `title` (an SVG's `<title>` child too). */
function tipOf(el: Element | null): { text: string; el: Element } | undefined {
  for (let e = el; e && e !== document.body; e = e.parentElement) {
    const t = e.getAttribute("title");
    if (t && t.trim()) return { text: t.trim(), el: e };
    if (e instanceof SVGElement) {
      const st = [...e.children].find((c) => c.tagName.toLowerCase() === "title");
      if (st?.textContent?.trim()) return { text: st.textContent.trim(), el: e };
    }
  }
  return undefined;
}

/** True when a tap on `target` (inside the titled `owner`) would do something: then only a hold shows the help. */
function acts(target: Element, owner: Element): boolean {
  if (target.closest(INTERACTIVE) || owner.closest(INTERACTIVE)) return true;
  for (let e: Element | null = target; e; e = e.parentElement) {
    if (getComputedStyle(e).cursor === "pointer") return true;
    if (e === owner) break;
  }
  return false;
}

interface Tip { text: string; x: number; top: number; bottom: number }

export function TouchTips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const [touch, setTouch] = useState(() => typeof matchMedia === "function" && matchMedia("(hover: none) and (pointer: coarse)").matches);
  const bubble = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia("(hover: none) and (pointer: coarse)");
    const ch = () => setTouch(mq.matches);
    mq.addEventListener("change", ch);
    return () => mq.removeEventListener("change", ch);
  }, []);

  useEffect(() => {
    if (!touch) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let start: { x: number; y: number } | undefined;
    let held = false;
    let shownAt = 0;
    const show = (t: { text: string; el: Element }) => {
      const r = t.el.getBoundingClientRect();
      shownAt = Date.now();
      window.getSelection()?.removeAllRanges();
      setTip({ text: t.text, x: r.left + r.width / 2, top: r.top, bottom: r.bottom });
    };
    const cancel = () => { clearTimeout(timer); timer = undefined; };
    const down = (e: PointerEvent) => {
      held = false;
      // any new press closes a bubble that's showing
      setTip((cur) => (cur && Date.now() - shownAt > 50 ? null : cur));
      if (e.pointerType !== "touch") return;
      start = { x: e.clientX, y: e.clientY };
      const t = e.target instanceof Element ? tipOf(e.target) : undefined;
      cancel();
      if (!t) return;
      timer = setTimeout(() => { held = true; show(t); }, HOLD_MS);
    };
    const move = (e: PointerEvent) => {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_PX) cancel();
    };
    // the click that ends a hold comes right after the finger lifts; later clicks are normal
    const up = () => { cancel(); if (held) setTimeout(() => { held = false; }, 800); };
    // the tap that ends a hold doesn't press the button; a tap on plain help text shows the help
    const click = (e: MouseEvent) => {
      if (held) { e.preventDefault(); e.stopPropagation(); held = false; return; }
      const target = e.target instanceof Element ? e.target : null;
      const t = target ? tipOf(target) : undefined;
      if (target && t && !acts(target, t.el)) show(t);
    };
    const menu = (e: Event) => { if (held || timer) e.preventDefault(); };
    const close = () => { cancel(); setTip(null); };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    document.addEventListener("click", click, true);
    document.addEventListener("contextmenu", menu, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      cancel();
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("contextmenu", menu, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [touch]);

  // place the bubble above the element (below it when there's no room), inside the window
  useEffect(() => {
    if (!tip) { setPos(null); return; }
    const b = bubble.current;
    if (!b) return;
    const w = b.offsetWidth, h = b.offsetHeight, vw = document.documentElement.clientWidth;
    const left = Math.max(8, Math.min(vw - w - 8, tip.x - w / 2));
    const top = tip.top - h - 8 >= 8 ? tip.top - h - 8 : tip.bottom + 8;
    setPos({ left, top });
  }, [tip]);

  if (!touch || !tip) return null;
  return (
    <div ref={bubble} className="touch-tip" role="tooltip" style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: "hidden" }}>
      {tip.text}
    </div>
  );
}
