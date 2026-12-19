import { EVENTS } from "@bitwarden/common/autofill/constants";

import { sendExtensionMessage } from "../../../utils";
import { EventSecurity } from "../../../utils/event-security";
import { Activity, MonitoringCommand, Sensor } from "../enums";
import { AutofillSensor } from "../types";

/**
 * How long after the last user input the user becomes idle, in milliseconds. It is a lower bound:
 * timer throttling may delay the idle report further.
 */
export const ACTIVITY_THRESHOLD_MS = 2000;

/**
 * The events that may be user input. Each is accepted only when trusted, and only as
 * {@link isUserInput} allows.
 */
const USER_INPUT_EVENTS = [EVENTS.POINTERDOWN, EVENTS.KEYDOWN] as const;

/**
 * The `key` values of a key press whose key is itself a modifier key. `AltGraph` is an Alt key, and
 * `OS` is how older browsers name the Meta key.
 */
const MODIFIER_KEYS: ReadonlySet<string> = new Set([
  "Control",
  "Alt",
  "AltGraph",
  "Meta",
  "OS",
  "Shift",
]);

/**
 * Whether a trusted event is user input. A pointer press always is. A key press is not when the key
 * pressed is a modifier key, or when it is Tab pressed with Ctrl, Alt, or Meta held. A key press
 * that names no key, as when the user picks a browser autofill suggestion, is user input.
 *
 * The event is read by its type and its properties, not by its class, so the answer does not
 * depend on how a browser wraps page events for a content script.
 */
function isUserInput(event: Event): boolean {
  if (event.type !== EVENTS.KEYDOWN) {
    return true;
  }
  const key = "key" in event ? event.key : undefined;
  if (typeof key === "string" && MODIFIER_KEYS.has(key)) {
    return false;
  }
  const held = (modifier: "ctrlKey" | "altKey" | "metaKey") =>
    modifier in event && Reflect.get(event, modifier) === true;
  const commandModifierHeld = held("ctrlKey") || held("altKey") || held("metaKey");
  return !(key === "Tab" && commandModifierHeld);
}

/**
 * Listening on the window during the capture phase sees input before listeners on the target or its
 * ancestors can stop it, and sees input inside open and closed shadow roots, because the browser
 * composes these events. The listener is passive because it never cancels input.
 */
const LISTENER_OPTIONS: AddEventListenerOptions = { capture: true, passive: true };

/**
 * The activity sensor. While live, it reports when the user becomes active and when the user
 * becomes idle in its frame.
 *
 * See `./model.md` for the semantics this class implements.
 */
export class ActivitySensor implements AutofillSensor<typeof Sensor.Activity> {
  private live = false;
  private idleTimeout: ReturnType<typeof setTimeout> | undefined;

  /** Whether the sensor is live. */
  get activityLive(): boolean {
    return this.live;
  }

  /** The sensor captures nothing before it starts. */
  activityRegistered(): void {}

  /** Starts the sensor idle. It reports nothing until user input arrives. Idempotent. */
  startActivity(): void {
    if (this.live) {
      return;
    }
    this.live = true;

    for (const event of USER_INPUT_EVENTS) {
      globalThis.addEventListener(event, this.handleUserInput, LISTENER_OPTIONS);
    }
  }

  /**
   * Stops the sensor. It reports nothing, even while the user is active, and discards whether the
   * user was active. Idempotent.
   */
  stopActivity(): void {
    if (!this.live) {
      return;
    }
    this.live = false;

    for (const event of USER_INPUT_EVENTS) {
      globalThis.removeEventListener(event, this.handleUserInput, LISTENER_OPTIONS);
    }
    this.clearIdleTimeout();
  }

  private get active(): boolean {
    return this.idleTimeout !== undefined;
  }

  /**
   * Reports active on the first user input while idle, and restarts the threshold on every user
   * input.
   */
  private readonly handleUserInput = (event: Event): void => {
    if (!this.live || !EventSecurity.isEventTrusted(event) || !isUserInput(event)) {
      return;
    }

    const becameActive = !this.active;
    this.clearIdleTimeout();
    this.idleTimeout = setTimeout(this.becomeIdle, ACTIVITY_THRESHOLD_MS);

    if (becameActive) {
      this.report(Activity.Active);
    }
  };

  private readonly becomeIdle = (): void => {
    this.idleTimeout = undefined;
    this.report(Activity.Idle);
  };

  private clearIdleTimeout(): void {
    if (this.idleTimeout !== undefined) {
      clearTimeout(this.idleTimeout);
      this.idleTimeout = undefined;
    }
  }

  private report(activity: Activity): void {
    void sendExtensionMessage(MonitoringCommand.ActivityChanged, { activity });
  }
}
