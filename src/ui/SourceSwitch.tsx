/**
 * The same first row in every mode's settings (user 2026-12-04): what comes from the game's data vs what you make
 * yourself. Pirate Rumble's rules, Grand Party's rules and Assault Rumble's boss team and score multipliers all use it,
 * and each game list starts with today's.
 */
import { Segmented } from "./controls";

export type Source = "game" | "mine";

export function SourceSwitch(props: {
  /** What it's for: "Rules", "Boss team", "Multipliers". */
  what: string;
  value: Source;
  onChange: (v: Source) => void;
  /** Tooltips for the two choices. */
  gameTitle?: string;
  mineTitle?: string;
}) {
  return (
    <div className="settings-row source-switch">
      <span className="settings-label">{props.what} from</span>
      <Segmented<Source>
        label={`${props.what} from`}
        value={props.value}
        onChange={props.onChange}
        options={[
          { value: "game", label: "The game", ...(props.gameTitle ? { title: props.gameTitle } : {}) },
          { value: "mine", label: "My own", ...(props.mineTitle ? { title: props.mineTitle } : {}) },
        ]}
      />
    </div>
  );
}
