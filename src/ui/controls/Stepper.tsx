import { useEffect, useState, type ReactNode } from "react";
import { parseDraft, stepValue } from "./logic";
import "./controls.css";

export type StepperPreset = { label: string; value: number | undefined; title?: string };

/**
 * A number box with - and + buttons and optional shortcut buttons (e.g. "Max"). Typing is free: the value follows as
 * soon as the text is a number (kept inside min..max), and the box is tidied when you leave it. With `blankOk` an
 * empty box means "no value" (shown as the placeholder, e.g. "max"), and - / + step from `blankFrom`.
 */
export function Stepper(props: {
  value: number | undefined;
  min: number;
  max: number;
  onChange: (v: number | undefined) => void;
  label: string;
  step?: number;
  presets?: readonly StepperPreset[];
  disabled?: boolean;
  blankOk?: boolean;
  placeholder?: string;
  blankFrom?: number;
  /** Move to the next / previous value some other way than by one step (for example along a list). */
  stepBy?: (value: number, dir: 1 | -1) => number;
  /** Tidy a typed value when the box is left (for example round up to a value the game allows). */
  settle?: (v: number) => number;
  /** Narrow box for tables. */
  compact?: boolean;
  suffix?: string;
  title?: string;
}) {
  const { value, min, max } = props;
  const [draft, setDraft] = useState(value === undefined ? "" : String(value));
  // follow the value when it changes from outside (a preset button, the LLB moving the level)
  useEffect(() => {
    const typed = draft.trim() === "" ? undefined : Number(draft);
    if (typed !== value) setDraft(value === undefined ? "" : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const off = !!props.disabled || max < min;
  const send = (v: number | undefined) => { if (v !== value) props.onChange(v); };
  const stepTo = (dir: 1 | -1) => {
    const from = props.blankFrom ?? max;
    const v = props.stepBy ? Math.max(min, Math.min(max, props.stepBy(value ?? from, dir))) : stepValue(value, dir, props.step ?? 1, min, max, from);
    setDraft(String(v));
    send(v);
  };
  const settleDraft = () => {
    const typed = parseDraft(draft, min, max);
    if (typed === undefined) {
      const blank = props.blankOk && draft.trim() === "";
      if (blank) send(undefined);
      setDraft(blank || value === undefined ? "" : String(value));
      return;
    }
    const v = props.settle ? props.settle(typed) : typed;
    setDraft(String(v));
    send(v);
  };
  const atMin = value !== undefined && value <= min;
  const atMax = value !== undefined && value >= max;
  return (
    <span className={`stepper ${props.compact ? "compact" : ""} ${off ? "disabled" : ""}`} title={props.title} role="group" aria-label={props.label}>
      <button type="button" className="step-btn" aria-label={`${props.label}: one less`} disabled={off || atMin} onClick={() => stepTo(-1)}>−</button>
      <input
        type="number"
        className="step-input"
        aria-label={props.label}
        min={min}
        max={max}
        step={props.step ?? 1}
        inputMode={min < 0 ? undefined : "numeric"}
        placeholder={props.placeholder}
        disabled={off}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          const typed = parseDraft(e.target.value, min, max);
          // a value that gets rounded on leaving the box (settle) only goes out then
          if (typed !== undefined && !props.settle) send(typed);
          else if (typed === undefined && props.blankOk && e.target.value === "") send(undefined);
        }}
        onBlur={settleDraft}
        onKeyDown={(e) => { if (e.key === "Enter") settleDraft(); }}
      />
      <button type="button" className="step-btn" aria-label={`${props.label}: one more`} disabled={off || atMax} onClick={() => stepTo(1)}>+</button>
      {props.suffix && <span className="step-suffix">{props.suffix}</span>}
      {props.presets?.map((p) => {
        const on = p.value === value;
        return (
          <button
            key={p.label}
            type="button"
            className={`step-preset ${on ? "on" : ""}`}
            title={p.title}
            aria-pressed={on}
            disabled={off}
            onClick={() => { setDraft(p.value === undefined ? "" : String(p.value)); send(p.value); }}
          >
            {p.label}
          </button>
        );
      })}
    </span>
  );
}

/** A label on the left and a control on the right: one row of the unit settings. */
export function ControlRow(props: { label: string; title?: string; disabled?: boolean; children: ReactNode; className?: string }) {
  return (
    <div className={`ctl-row ${props.disabled ? "disabled" : ""} ${props.className ?? ""}`} title={props.title}>
      <span className="ctl-label">{props.label}</span>
      <div className="ctl-body">{props.children}</div>
    </div>
  );
}
