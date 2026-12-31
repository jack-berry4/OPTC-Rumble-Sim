import type { UnitRecord } from "../data/schema";
import { chargeTimeFor, fmtSeconds } from "../engine/stats";
import type { MemberConfig } from "../engine/types";

/** "CT 27s": a unit's special charge time with its build. When its Rumble key shortens it, the time without is on hover. */
export function ChargeTime(props: { unit: UnitRecord; member: MemberConfig }) {
  const t = chargeTimeFor(props.unit, props.member);
  if (!t) return <>CT ?s</>;
  return <span title={t.seconds !== t.noKey ? `${fmtSeconds(t.noKey)}s without the Rumble key` : undefined}>CT {fmtSeconds(t.seconds)}s</span>;
}
