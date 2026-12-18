import { Activity, MonitoringCommand, Sensor } from "./enums";

/**
 * The contract an implementation keeps for each sensor `S` it implements. A class that implements
 * several sensors implements `AutofillSensor` of their union, and receives one set of members per
 * sensor.
 *
 * For `Sensor.Navigation`, the members are:
 * - `navigationRegistered()` — the monitor has registered the implementation. Idempotent. The
 *   implementation may capture observations from here on, and reports them only while live.
 * - `startNavigation()` — begin observing; the sensor becomes live. Idempotent.
 * - `stopNavigation()` — stop observing and discard sensor-scoped state; the sensor becomes inert.
 *   Idempotent.
 * - `navigationLive` — whether the sensor is live in the implementation.
 *
 * An implementation with disposal of its own also implements `Disposable`. The monitor disposes it
 * once, after stopping its live sensors: when the monitor is disposed, or when the monitor
 * disqualifies it because one of its steps threw.
 *
 * Construction is inert: an implementation observes nothing and changes nothing in the frame until
 * it is registered, so it can be constructed at any time.
 */
export type AutofillSensor<S extends Sensor> = {
  [K in S as `${K}Registered`]: () => void;
} & {
  [K in S as `start${Capitalize<K>}`]: () => void;
} & {
  [K in S as `stop${Capitalize<K>}`]: () => void;
} & {
  readonly [K in S as `${K}Live`]: boolean;
};

/** The background's message carrying a frame's complete enabled set. */
export type MonitorMessage = {
  command: typeof MonitoringCommand.Monitor;
  sensors: Sensor[];
};

/** The background's load verification for the navigation sensor. It carries nothing else. */
export type LoadVerifiedMessage = {
  command: typeof MonitoringCommand.LoadVerified;
};

/** The activity sensor's report. It carries nothing about the input. */
export type ActivityChangedMessage = {
  command: typeof MonitoringCommand.ActivityChanged;
  activity: Activity;
};
