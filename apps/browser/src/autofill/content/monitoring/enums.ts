/**
 * The kinds of observation a content script makes of its frame. Each is started and stopped apart
 * from every other kind.
 *
 * See `./model.md` for the semantics of sensors.
 */
export const Sensor = Object.freeze({
  FillTargeting: "fillTargeting",
  Navigation: "navigation",
  Activity: "activity",
} as const);

export type Sensor = (typeof Sensor)[keyof typeof Sensor];

const sensors: ReadonlySet<unknown> = new Set(Object.values(Sensor));

/** Identifies whether `value` names a sensor. */
export function isSensor(value: unknown): value is Sensor {
  return sensors.has(value);
}

/**
 * The monitor's enabled-set command, the navigation sensor's load verification, and the activity
 * sensor's report. The navigation sensor reports with
 * `AutofillMessageCommand.pageTransitionDetected`.
 */
export const MonitoringCommand = Object.freeze({
  /** Background to frame: carries the frame's enabled set. */
  Monitor: "monitorAutofillSensors",
  /**
   * Background to frame: the frame's scripts arrived with the document's load, so the navigation
   * sensor's captured load transition is real.
   */
  LoadVerified: "autofillLoadVerified",
  /** Frame to background: the activity sensor's report. */
  ActivityChanged: "userActivityChanged",
} as const);

export type MonitoringCommand = (typeof MonitoringCommand)[keyof typeof MonitoringCommand];

/** What an activity report says: that the user became active, or became idle. */
export const Activity = Object.freeze({
  Active: "active",
  Idle: "idle",
} as const);

export type Activity = (typeof Activity)[keyof typeof Activity];

const activities: ReadonlySet<unknown> = new Set(Object.values(Activity));

/** Identifies whether `value` names what an activity report says. */
export function isActivity(value: unknown): value is Activity {
  return activities.has(value);
}
