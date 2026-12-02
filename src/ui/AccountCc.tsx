import { accountMaxCc, CC_MONUMENT, ccMonumentLevel, snapAccountCc, type Cc } from "../engine/stats";
import { Stepper, stepInList } from "./controls";
import "./controls/controls.css";

const STATS = ["hp", "atk", "rcv"] as const;
const TOP = CC_MONUMENT[CC_MONUMENT.length - 1]!;

/**
 * An account's cotton candy maximum, per stat: - / + step along the amounts the game allows (one per monument level,
 * 0-35), or type an amount (it rounds up to the next allowed one when you leave the box); Max jumps to the top.
 */
export function AccountCc(props: { value?: Cc; onChange: (cc: Cc) => void }) {
  const cc = accountMaxCc(props.value);
  return (
    <div className="cc-row account-cc">
      {STATS.map((k) => (
        <div key={k} className="acc-cc-stat" title={`${k.toUpperCase()} cotton candy max: ${CC_MONUMENT[0]}-${TOP}, one step per monument level (other amounts round up)`}>
          <span className="acc-cc-name">{k.toUpperCase()}</span>
          <Stepper
            label={`${k.toUpperCase()} cotton candy max`}
            value={cc[k]}
            min={CC_MONUMENT[0]}
            max={TOP}
            stepBy={(v, dir) => stepInList(CC_MONUMENT, v, dir)}
            settle={snapAccountCc}
            presets={[{ label: "Max", value: TOP }]}
            suffix={`Lv ${ccMonumentLevel(cc[k])}`}
            onChange={(v) => v !== undefined && props.onChange({ ...cc, [k]: v })}
          />
        </div>
      ))}
    </div>
  );
}
