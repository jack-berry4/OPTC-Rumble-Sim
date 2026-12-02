import { useRef, type CSSProperties, type KeyboardEvent } from "react";
import { moveInOptions } from "./logic";
import "./controls.css";

export type SegOption<T extends string | number> = { value: T; label?: string; title?: string; disabled?: boolean; /** a small dot on the button (something special about this choice) */ mark?: boolean };

/**
 * A few tap buttons in a row, one on (a radio group): arrow keys / Home / End move between them, disabled ones are
 * skipped. Use it when there are 2-6 choices; bigger ranges use <Stepper>.
 */
export function Segmented<T extends string | number>(props: {
  value: T | undefined;
  options: readonly SegOption<T>[];
  onChange: (v: T) => void;
  label: string;
  disabled?: boolean;
  /** Smaller buttons for tables and lists. */
  compact?: boolean;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const { options } = props;
  const off = options.map((o) => !!(props.disabled || o.disabled));
  const sel = options.findIndex((o) => o.value === props.value);
  // Tab lands on the chosen button (or the first usable one when nothing is chosen)
  const tabStop = sel >= 0 && !off[sel] ? sel : off.findIndex((d) => !d);
  const onKey = (e: KeyboardEvent, i: number) => {
    const j = moveInOptions(off, i, e.key);
    if (j === undefined) return;
    e.preventDefault();
    props.onChange(options[j]!.value);
    refs.current[j]?.focus();
  };
  return (
    <div role="radiogroup" style={{ "--n": options.length } as CSSProperties} aria-label={props.label} className={`seg ${props.compact ? "compact" : ""} ${props.disabled ? "disabled" : ""} ${props.className ?? ""}`}>
      {options.map((o, i) => (
        <button
          key={String(o.value)}
          ref={(el) => { refs.current[i] = el; }}
          type="button"
          role="radio"
          aria-checked={i === sel}
          aria-label={o.title ? `${o.label ?? o.value}: ${o.title}` : undefined}
          title={o.title}
          disabled={off[i]}
          tabIndex={i === tabStop ? 0 : -1}
          className={`seg-btn ${i === sel ? "on" : ""}`}
          onClick={() => props.onChange(o.value)}
          onKeyDown={(e) => onKey(e, i)}
        >
          {o.label ?? o.value}
          {o.mark && <i className="seg-dot" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}
