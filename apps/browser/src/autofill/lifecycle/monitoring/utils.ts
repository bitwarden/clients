// Imported from the module's enums, not its barrel: the barrel also exports the content-script
// sensors and their polyfill import, which must not be bundled into the background.
import { Sensor } from "../../content/monitoring/enums";
import { TabState } from "../enums";
import type { TabEdge } from "../types";

/** The empty enabled set: no sensor is live. */
export const NO_SENSORS: ReadonlySet<Sensor> = new Set();

/**
 * The sensors each state the machine enters enables, before the autofill-on-page-load setting is
 * applied. Navigation is eligible in every logged-in state. Private to the transitions below, so no
 * consumer holds a state to look up.
 */
const ENTERED: Readonly<Record<TabState, ReadonlySet<Sensor>>> = {
  [TabState.Frozen]: NO_SENSORS,
  [TabState.Cold]: new Set([Sensor.Navigation]),
  [TabState.WarmUp]: new Set([Sensor.Activity, Sensor.Navigation]),
  [TabState.Warm]: new Set([Sensor.FillTargeting, Sensor.Navigation]),
  [TabState.Hot]: new Set([Sensor.FillTargeting, Sensor.Navigation]),
  [TabState.CoolDown]: new Set([Sensor.FillTargeting, Sensor.Navigation]),
};

/**
 * The sensors a tab's frames are eligible for after the tab takes `edge`, as `lifecycle/design.md`
 * defines in "Triggers". Navigation is included wherever it is eligible; {@link sentSensors} applies
 * the setting.
 */
export function sensorsAfter(edge: TabEdge): ReadonlySet<Sensor> {
  return ENTERED[edge.to];
}

/**
 * The enabled set a frame is sent, from the sensors its tab is eligible for: navigation is removed
 * while the autofill-on-page-load setting is off.
 */
export function sentSensors(
  eligible: ReadonlySet<Sensor>,
  navigationEnabled: boolean,
): ReadonlySet<Sensor> {
  if (navigationEnabled) {
    return eligible;
  }
  return new Set([...eligible].filter((sensor) => sensor !== Sensor.Navigation));
}

/** Whether two enabled sets name the same sensors. */
export function sameSensors(a: ReadonlySet<Sensor>, b: ReadonlySet<Sensor>): boolean {
  return a.size === b.size && [...a].every((sensor) => b.has(sensor));
}
