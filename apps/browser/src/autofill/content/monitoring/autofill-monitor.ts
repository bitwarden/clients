// Content scripts do not load the extension's polyfills, and `Symbol.dispose` is not yet in every
// supported browser.
import "core-js/actual/symbol/dispose";

import { MonitoringCommand, Sensor, isSensor } from "./enums";
import { AutofillSensor } from "./types";

/** The monitor's handle on one implementation of one sensor. */
type Controls = {
  registered: () => void;
  start: () => void;
  stop: () => void;
  live: () => boolean;
};

type Registration = Controls & {
  sensor: Sensor;
  /** Identifies the implementation, so it is recorded once per sensor and disposed once. */
  implementation: object;
};

/** A step of the monitor's control over an implementation, named for logging. */
type Step = "registered" | "start" | "stop" | "dispose";

/**
 * Binds each sensor's members to the monitor's uniform controls. Indexing this table with a sensor
 * `S` yields a binder for `AutofillSensor<S>`, so registration needs no type assertions.
 */
const bindings: { [S in Sensor]: (implementation: AutofillSensor<S>) => Controls } = {
  fillTargeting: (implementation) => ({
    registered: () => implementation.fillTargetingRegistered(),
    start: () => implementation.startFillTargeting(),
    stop: () => implementation.stopFillTargeting(),
    live: () => implementation.fillTargetingLive,
  }),
  navigation: (implementation) => ({
    registered: () => implementation.navigationRegistered(),
    start: () => implementation.startNavigation(),
    stop: () => implementation.stopNavigation(),
    live: () => implementation.navigationLive,
  }),
  activity: (implementation) => ({
    registered: () => implementation.activityRegistered(),
    start: () => implementation.startActivity(),
    stop: () => implementation.stopActivity(),
    live: () => implementation.activityLive,
  }),
};

function isDisposable(implementation: object): implementation is Disposable {
  return Symbol.dispose in implementation && typeof implementation[Symbol.dispose] === "function";
}

/**
 * Reads the enabled set from a message. Returns `undefined` when the message is not a
 * `MonitorMessage`. Entries that name no sensor are dropped.
 */
function readEnabledSet(message: unknown): Sensor[] | undefined {
  if (typeof message !== "object" || message === null) {
    return undefined;
  }
  if (!("command" in message) || message.command !== MonitoringCommand.Monitor) {
    return undefined;
  }
  if (!("sensors" in message) || !Array.isArray(message.sensors)) {
    return undefined;
  }

  return message.sensors.filter(isSensor);
}

/**
 * Starts the registration's sensor unless it is live. Reading whether it is live is part of the
 * step, so a failure there disqualifies the implementation like a failure to start.
 */
function startUnlessLive(registration: Controls): () => void {
  return () => {
    if (!registration.live()) {
      registration.start();
    }
  };
}

/** Stops the registration's sensor if it is live. Reading whether it is live is part of the step. */
function stopIfLive(registration: Controls): () => void {
  return () => {
    if (registration.live()) {
      registration.stop();
    }
  };
}

/** Logs a failure of the monitor's control over an implementation. */
function logFailure(sensor: Sensor, step: Step, error: unknown): void {
  // eslint-disable-next-line no-console -- this is running in a content-script; `LogService` is unavailable
  console.error(`[autofill monitor] The ${sensor} sensor failed to ${step}.`, error);
}

/**
 * Controls a content script's sensors. Implementations register with it, and it starts and stops
 * them so the live set is the registered sensors in the last enabled set. Until the first enabled
 * set arrives, the last enabled set is empty. Disposal ends the monitor and its implementations for
 * good.
 *
 * An implementation that throws while being told it is registered, started, or stopped is
 * disqualified: the failure is logged, the implementation's other live sensors stop, it is
 * disposed if it is `Disposable`, and the monitor no longer controls it. The other implementations
 * carry on.
 *
 * See `./model.md` for the semantics this class implements.
 */
export class AutofillMonitor implements Disposable {
  private readonly registrations: Registration[] = [];
  private readonly disqualified = new WeakSet<object>();
  private enabled: ReadonlySet<Sensor> = new Set();
  private disposed = false;

  /** Listens for enabled sets sent by the background. Call once, after construction. */
  init(): void {
    if (this.disposed) {
      return;
    }

    chrome.runtime.onMessage.addListener(this.handleExtensionMessage);
  }

  /**
   * Registers `implementation` under `sensor`, then tells it so. When `sensor` is in the last
   * enabled set, the implementation starts. Registering the same implementation under the same
   * sensor again records nothing new. A disposed monitor, and a disqualified implementation, are
   * ignored.
   *
   * A class implementing several sensors registers once per sensor.
   */
  register<S extends Sensor>(sensor: S, implementation: AutofillSensor<S>): void {
    if (this.disposed || this.disqualified.has(implementation)) {
      return;
    }

    let registration = this.registrations.find(
      (r) => r.sensor === sensor && r.implementation === implementation,
    );
    if (!registration) {
      registration = { sensor, implementation, ...bindings[sensor](implementation) };
      this.registrations.push(registration);
    }

    if (!this.attempt(registration, "registered", registration.registered)) {
      return;
    }
    if (this.enabled.has(sensor)) {
      this.attempt(registration, "start", startUnlessLive(registration));
    }
  }

  /**
   * Brings the registered sensors into line with `sensors`, the complete enabled set. Sensors
   * leaving the live set stop, in reverse order of registration, before sensors entering it start,
   * in order of registration. Sensors without a registration are ignored. A disposed monitor
   * ignores the enabled set.
   */
  monitor(...sensors: Sensor[]): void {
    if (this.disposed) {
      return;
    }

    this.enabled = new Set(sensors);
    for (const registration of [...this.registrations].reverse()) {
      if (this.controls(registration) && !this.enabled.has(registration.sensor)) {
        this.attempt(registration, "stop", stopIfLive(registration));
      }
    }
    for (const registration of [...this.registrations]) {
      if (this.controls(registration) && this.enabled.has(registration.sensor)) {
        this.attempt(registration, "start", startUnlessLive(registration));
      }
    }
  }

  /**
   * Disposes the monitor for good. It stops listening for enabled sets, stops every live sensor in
   * reverse order of registration, then disposes each `Disposable` implementation once, in reverse
   * order of registration. Afterwards, `init`, `register`, and `monitor` do nothing.
   *
   * Every step runs even when an earlier one throws. Failures are logged.
   */
  [Symbol.dispose](): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    chrome.runtime.onMessage.removeListener(this.handleExtensionMessage);

    const registrations = [...this.registrations].reverse();
    this.registrations.length = 0;
    this.enabled = new Set();

    for (const registration of registrations) {
      try {
        if (registration.live()) {
          registration.stop();
        }
      } catch (error) {
        logFailure(registration.sensor, "stop", error);
      }
    }

    const disposed = new Set<object>();
    for (const { sensor, implementation } of registrations) {
      if (!disposed.has(implementation)) {
        disposed.add(implementation);
        this.disposeImplementation(sensor, implementation);
      }
    }
  }

  /** Whether the monitor still controls the registration. */
  private controls(registration: Registration): boolean {
    return this.registrations.includes(registration);
  }

  /**
   * Runs one step of the monitor's control over an implementation. When the step throws, the
   * implementation is disqualified. Returns whether the step succeeded.
   */
  private attempt(registration: Registration, step: Step, action: () => void): boolean {
    try {
      action();
      return true;
    } catch (error) {
      logFailure(registration.sensor, step, error);
      this.disqualify(registration, step);
      return false;
    }
  }

  /**
   * Ends the monitor's control over the implementation of a registration whose step failed. Its
   * live sensors stop, in reverse order of registration, then it is disposed if it is `Disposable`.
   * A sensor whose stop is what failed is not stopped again. Stopping the others, including a
   * sensor that failed partway through starting, is a best effort: an implementation that is not
   * `Disposable` keeps whatever its failed step left behind.
   */
  private disqualify(failed: Registration, step: Step): void {
    const implementation = failed.implementation;
    this.disqualified.add(implementation);

    const own = this.registrations.filter((r) => r.implementation === implementation);
    for (const registration of own) {
      this.registrations.splice(this.registrations.indexOf(registration), 1);
    }

    for (const registration of own.reverse()) {
      if (registration === failed && step === "stop") {
        continue;
      }
      try {
        if (registration.live()) {
          registration.stop();
        }
      } catch (error) {
        logFailure(registration.sensor, "stop", error);
      }
    }

    this.disposeImplementation(failed.sensor, implementation);
  }

  private disposeImplementation(sensor: Sensor, implementation: object): void {
    if (!isDisposable(implementation)) {
      return;
    }

    try {
      implementation[Symbol.dispose]();
    } catch (error) {
      logFailure(sensor, "dispose", error);
    }
  }

  /** Monitors the enabled set carried by a background message, if it carries one. */
  private readonly handleExtensionMessage = (message: unknown): void => {
    const sensors = readEnabledSet(message);
    if (sensors) {
      this.monitor(...sensors);
    }
  };
}
