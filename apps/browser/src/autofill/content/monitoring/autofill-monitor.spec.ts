import { AutofillMonitor } from "./autofill-monitor";
import { MonitoringCommand, Sensor } from "./enums";
import { AutofillSensor } from "./types";

/** Records each call it receives, in order, into a shared log. */
class FakeFillTargeting implements AutofillSensor<typeof Sensor.FillTargeting> {
  fillTargetingLive = false;
  constructor(
    readonly name: string,
    protected readonly log: string[],
  ) {}
  fillTargetingRegistered() {
    this.log.push(`${this.name}:registered`);
  }
  startFillTargeting() {
    this.fillTargetingLive = true;
    this.log.push(`${this.name}:start`);
  }
  stopFillTargeting() {
    this.fillTargetingLive = false;
    this.log.push(`${this.name}:stop`);
  }
}

/** A fill-targeting implementation with disposal of its own. */
class DisposableFillTargeting extends FakeFillTargeting implements Disposable {
  [Symbol.dispose]() {
    this.log.push(`${this.name}:dispose`);
  }
}

/** Implements two sensors in one class, and has disposal of its own. */
class FakeNavigationAndActivity
  implements AutofillSensor<typeof Sensor.Navigation | typeof Sensor.Activity>, Disposable
{
  navigationLive = false;
  activityLive = false;
  constructor(private readonly log: string[]) {}
  navigationRegistered() {
    this.log.push("navigation:registered");
  }
  startNavigation() {
    this.navigationLive = true;
    this.log.push("navigation:start");
  }
  stopNavigation() {
    this.navigationLive = false;
    this.log.push("navigation:stop");
  }
  activityRegistered() {
    this.log.push("activity:registered");
  }
  startActivity() {
    this.activityLive = true;
    this.log.push("activity:start");
  }
  stopActivity() {
    this.activityLive = false;
    this.log.push("activity:stop");
  }
  [Symbol.dispose]() {
    this.log.push("both:dispose");
  }
}

describe("AutofillMonitor", () => {
  let log: string[];
  let monitor: AutofillMonitor;
  let loggedError: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    loggedError = jest.spyOn(console, "error").mockImplementation(() => {});
    log = [];
    monitor = new AutofillMonitor();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("register", () => {
    it("tells the implementation it is registered and leaves it inert", () => {
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("fill", log));

      expect(log).toEqual(["fill:registered"]);
    });

    it("starts the implementation after telling it so when its sensor is enabled", () => {
      monitor.monitor(Sensor.FillTargeting);

      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("fill", log));

      expect(log).toEqual(["fill:registered", "fill:start"]);
    });

    it("tells a repeated registration again, but records it once", () => {
      const fill = new FakeFillTargeting("fill", log);
      monitor.register(Sensor.FillTargeting, fill);
      monitor.register(Sensor.FillTargeting, fill);
      expect(log).toEqual(["fill:registered", "fill:registered"]);
      log.length = 0;

      monitor.monitor(Sensor.FillTargeting);

      expect(log).toEqual(["fill:start"]);
    });

    it("does not start a live implementation again when it registers again", () => {
      monitor.monitor(Sensor.FillTargeting);
      const fill = new FakeFillTargeting("fill", log);
      monitor.register(Sensor.FillTargeting, fill);

      monitor.register(Sensor.FillTargeting, fill);

      expect(log).toEqual(["fill:registered", "fill:start", "fill:registered"]);
    });

    it("ignores registrations after disposal", () => {
      monitor[Symbol.dispose]();

      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("fill", log));

      expect(log).toEqual([]);
    });
  });

  describe("monitor", () => {
    it.each([
      { live: false, enabled: [Sensor.FillTargeting], expected: ["fill:start"] },
      { live: true, enabled: [Sensor.FillTargeting], expected: [] },
      { live: true, enabled: [], expected: ["fill:stop"] },
      { live: false, enabled: [], expected: [] },
    ])(
      "acts on a registered sensor that is live: $live, enabled: $enabled",
      ({ live, enabled, expected }) => {
        const fill = new FakeFillTargeting("fill", log);
        monitor.register(Sensor.FillTargeting, fill);
        fill.fillTargetingLive = live;
        log.length = 0;

        monitor.monitor(...enabled);

        expect(log).toEqual(expected);
      },
    );

    it("reads whether a sensor is live from the implementation", () => {
      const fill = new FakeFillTargeting("fill", log);
      monitor.register(Sensor.FillTargeting, fill);
      monitor.monitor(Sensor.FillTargeting);
      fill.fillTargetingLive = false;
      log.length = 0;

      monitor.monitor(Sensor.FillTargeting);

      expect(log).toEqual(["fill:start"]);
    });

    it("starts sensors in registration order, whatever the enabled set's order", () => {
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("fill", log));
      monitor.register(Sensor.Navigation, new FakeNavigationAndActivity(log));
      log.length = 0;

      monitor.monitor(Sensor.Navigation, Sensor.FillTargeting);

      expect(log).toEqual(["fill:start", "navigation:start"]);
    });

    it("starts implementations of one sensor in registration order", () => {
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("first", log));
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("second", log));
      log.length = 0;

      monitor.monitor(Sensor.FillTargeting);

      expect(log).toEqual(["first:start", "second:start"]);
    });

    it("stops sensors absent from the enabled set in reverse registration order", () => {
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("first", log));
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("second", log));
      monitor.monitor(Sensor.FillTargeting);
      log.length = 0;

      monitor.monitor();

      expect(log).toEqual(["second:stop", "first:stop"]);
    });

    it("stops leaving sensors before starting entering sensors", () => {
      monitor.register(Sensor.Activity, new FakeNavigationAndActivity(log));
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("fill", log));
      monitor.monitor(Sensor.Activity);
      log.length = 0;

      monitor.monitor(Sensor.FillTargeting);

      expect(log).toEqual(["activity:stop", "fill:start"]);
    });

    it("controls each sensor of a multi-sensor implementation separately", () => {
      const both = new FakeNavigationAndActivity(log);
      monitor.register(Sensor.Navigation, both);
      monitor.register(Sensor.Activity, both);
      log.length = 0;

      monitor.monitor(Sensor.Navigation);

      expect(log).toEqual(["navigation:start"]);
    });

    it("ignores enabled sensors without a registration", () => {
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("fill", log));
      log.length = 0;

      monitor.monitor(Sensor.Navigation, Sensor.FillTargeting);

      expect(log).toEqual(["fill:start"]);
    });

    it("starts sensors again after an empty enabled set", () => {
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("fill", log));
      monitor.monitor(Sensor.FillTargeting);
      monitor.monitor();
      log.length = 0;

      monitor.monitor(Sensor.FillTargeting);

      expect(log).toEqual(["fill:start"]);
    });

    it("starts an implementation registered by another's start once", () => {
      const late = new FakeFillTargeting("late", log);
      const early = new FakeFillTargeting("early", log);
      early.startFillTargeting = () => {
        FakeFillTargeting.prototype.startFillTargeting.call(early);
        monitor.register(Sensor.FillTargeting, late);
      };
      monitor.register(Sensor.FillTargeting, early);
      log.length = 0;

      monitor.monitor(Sensor.FillTargeting);

      expect(log).toEqual(["early:start", "late:registered", "late:start"]);
    });
  });

  describe("Symbol.dispose", () => {
    it("stops live sensors in reverse order, then disposes Disposable implementations once", () => {
      const both = new FakeNavigationAndActivity(log);
      monitor.register(Sensor.Navigation, both);
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("fill", log));
      monitor.register(Sensor.Activity, both);
      monitor.monitor(Sensor.Navigation, Sensor.FillTargeting, Sensor.Activity);
      log.length = 0;

      monitor[Symbol.dispose]();

      expect(log).toEqual(["activity:stop", "fill:stop", "navigation:stop", "both:dispose"]);
    });

    it("disposes implementations in reverse registration order", () => {
      monitor.register(Sensor.FillTargeting, new DisposableFillTargeting("first", log));
      monitor.register(Sensor.FillTargeting, new DisposableFillTargeting("second", log));
      log.length = 0;

      monitor[Symbol.dispose]();

      expect(log).toEqual(["second:dispose", "first:dispose"]);
    });

    it("does not stop inert sensors", () => {
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("fill", log));
      log.length = 0;

      monitor[Symbol.dispose]();

      expect(log).toEqual([]);
    });

    it("does nothing when disposed again", () => {
      monitor.register(Sensor.FillTargeting, new DisposableFillTargeting("fill", log));
      monitor[Symbol.dispose]();
      log.length = 0;

      monitor[Symbol.dispose]();

      expect(log).toEqual([]);
    });

    it("finishes every step when one throws, and logs the failure", () => {
      const failure = new Error("stop failed");
      const failing = new DisposableFillTargeting("failing", log);
      failing.stopFillTargeting = () => {
        throw failure;
      };
      monitor.register(Sensor.FillTargeting, new DisposableFillTargeting("first", log));
      monitor.register(Sensor.FillTargeting, failing);
      monitor.monitor(Sensor.FillTargeting);
      log.length = 0;

      monitor[Symbol.dispose]();

      expect(log).toEqual(["first:stop", "failing:dispose", "first:dispose"]);
      expect(loggedError).toHaveBeenCalledWith(expect.any(String), failure);
    });

    it("disposes the remaining implementations when one's disposal throws", () => {
      const disposalFailure = new Error("dispose failed");
      const failing = new DisposableFillTargeting("failing", log);
      failing[Symbol.dispose] = () => {
        throw disposalFailure;
      };
      monitor.register(Sensor.FillTargeting, new DisposableFillTargeting("first", log));
      monitor.register(Sensor.FillTargeting, failing);
      log.length = 0;

      monitor[Symbol.dispose]();

      expect(log).toEqual(["first:dispose"]);
      expect(loggedError).toHaveBeenCalledWith(expect.any(String), disposalFailure);
    });

    it("works with `using`", () => {
      {
        using scoped = new AutofillMonitor();
        scoped.register(Sensor.FillTargeting, new DisposableFillTargeting("fill", log));
        log.length = 0;
      }

      expect(log).toEqual(["fill:dispose"]);
    });

    it("ignores enabled sets after disposal", () => {
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("fill", log));
      monitor[Symbol.dispose]();
      log.length = 0;

      monitor.monitor(Sensor.FillTargeting);

      expect(log).toEqual([]);
    });

    it("removes its message listener", () => {
      monitor.init();
      const listener = jest.mocked(chrome.runtime.onMessage.addListener).mock.calls[0][0];

      monitor[Symbol.dispose]();

      expect(chrome.runtime.onMessage.removeListener).toHaveBeenCalledWith(listener);
    });
  });

  describe("a sensor that throws", () => {
    const failure = new Error("sensor failed");

    function failingOn(step: "registered" | "start" | "stop") {
      const failing = new DisposableFillTargeting("failing", log);
      const fail = () => {
        log.push(`failing:${step}`);
        throw failure;
      };
      if (step === "registered") {
        failing.fillTargetingRegistered = fail;
      } else if (step === "start") {
        failing.startFillTargeting = fail;
      } else {
        failing.stopFillTargeting = fail;
      }
      return failing;
    }

    it("on registration is logged and disposed, and the others carry on", () => {
      monitor.register(Sensor.FillTargeting, failingOn("registered"));
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("other", log));

      monitor.monitor(Sensor.FillTargeting);

      expect(loggedError).toHaveBeenCalledWith(expect.stringContaining("registered"), failure);
      expect(log).toEqual([
        "failing:registered",
        "failing:dispose",
        "other:registered",
        "other:start",
      ]);
    });

    it("on registration is not started, even when its sensor is enabled", () => {
      monitor.monitor(Sensor.FillTargeting);

      monitor.register(Sensor.FillTargeting, failingOn("registered"));

      expect(log).toEqual(["failing:registered", "failing:dispose"]);
    });

    it("on start is logged and disposed, and the others carry on", () => {
      monitor.register(Sensor.FillTargeting, failingOn("start"));
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("other", log));
      log.length = 0;

      monitor.monitor(Sensor.FillTargeting);

      expect(loggedError).toHaveBeenCalledWith(expect.stringContaining("start"), failure);
      expect(log).toEqual(["failing:start", "failing:dispose", "other:start"]);
    });

    it("on stop is logged and disposed, and the others carry on", () => {
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("other", log));
      monitor.register(Sensor.FillTargeting, failingOn("stop"));
      monitor.monitor(Sensor.FillTargeting);
      log.length = 0;

      monitor.monitor();

      expect(loggedError).toHaveBeenCalledWith(expect.any(String), failure);
      expect(log).toEqual(["failing:stop", "failing:dispose", "other:stop"]);
    });

    it("on start while registering is disposed", () => {
      monitor.monitor(Sensor.FillTargeting);

      monitor.register(Sensor.FillTargeting, failingOn("start"));

      expect(log).toEqual(["failing:registered", "failing:start", "failing:dispose"]);
    });

    it("does not start the implementation's later sensors after it is disposed", () => {
      const both = new FakeNavigationAndActivity(log);
      both.startNavigation = () => {
        throw failure;
      };
      monitor.register(Sensor.Navigation, both);
      monitor.register(Sensor.Activity, both);
      log.length = 0;

      monitor.monitor(Sensor.Navigation, Sensor.Activity);

      expect(log).toEqual(["both:dispose"]);
    });

    it("whose disposal also throws is logged, and the others carry on", () => {
      const failing = failingOn("start");
      const disposalFailure = new Error("dispose failed");
      failing[Symbol.dispose] = () => {
        throw disposalFailure;
      };
      monitor.register(Sensor.FillTargeting, failing);
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("other", log));
      log.length = 0;

      monitor.monitor(Sensor.FillTargeting);

      expect(loggedError).toHaveBeenCalledWith(expect.stringContaining("dispose"), disposalFailure);
      expect(log).toEqual(["failing:start", "other:start"]);
    });

    it("on start is stopped when it went live before throwing, then disposed", () => {
      const failing = new DisposableFillTargeting("failing", log);
      failing.startFillTargeting = () => {
        FakeFillTargeting.prototype.startFillTargeting.call(failing);
        throw failure;
      };
      monitor.register(Sensor.FillTargeting, failing);
      log.length = 0;

      monitor.monitor(Sensor.FillTargeting);

      expect(log).toEqual(["failing:start", "failing:stop", "failing:dispose"]);
    });

    it("when reading whether it is live is logged and disposed, and the others carry on", () => {
      const failing = new DisposableFillTargeting("failing", log);
      Object.defineProperty(failing, "fillTargetingLive", {
        get: () => {
          throw failure;
        },
      });
      monitor.register(Sensor.FillTargeting, failing);
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("other", log));
      log.length = 0;

      monitor.monitor(Sensor.FillTargeting);

      expect(loggedError).toHaveBeenCalledWith(expect.stringContaining("start"), failure);
      expect(log).toEqual(["failing:dispose", "other:start"]);
    });

    it("stops the implementation's other live sensors before it is disposed", () => {
      const both = new FakeNavigationAndActivity(log);
      both.startActivity = () => {
        throw failure;
      };
      monitor.register(Sensor.Navigation, both);
      monitor.register(Sensor.Activity, both);
      log.length = 0;

      monitor.monitor(Sensor.Navigation, Sensor.Activity);

      expect(log).toEqual(["navigation:start", "navigation:stop", "both:dispose"]);
    });

    it("is no longer controlled, even when it registers again", () => {
      const failing = failingOn("start");
      monitor.register(Sensor.FillTargeting, failing);
      monitor.monitor(Sensor.FillTargeting);
      log.length = 0;

      monitor.register(Sensor.FillTargeting, failing);
      monitor.monitor();
      monitor.monitor(Sensor.FillTargeting);
      monitor[Symbol.dispose]();

      expect(log).toEqual([]);
    });
  });

  describe("background messages", () => {
    function receive(message: unknown) {
      const listener = jest.mocked(chrome.runtime.onMessage.addListener).mock.calls[0][0];
      listener(message, {}, jest.fn());
    }

    beforeEach(() => {
      monitor.init();
      monitor.register(Sensor.FillTargeting, new FakeFillTargeting("fill", log));
      log.length = 0;
    });

    it("monitors the enabled set a monitor message carries", () => {
      receive({ command: MonitoringCommand.Monitor, sensors: [Sensor.FillTargeting] });

      expect(log).toEqual(["fill:start"]);
    });

    it("drops entries that name no sensor", () => {
      receive({ command: MonitoringCommand.Monitor, sensors: ["unknown", Sensor.FillTargeting] });

      expect(log).toEqual(["fill:start"]);
    });

    it.each([
      ["another command", { command: "fillForm", sensors: [Sensor.FillTargeting] }],
      ["no sensors", { command: MonitoringCommand.Monitor }],
      ["sensors that are not a list", { command: MonitoringCommand.Monitor, sensors: "all" }],
      ["a value that is not an object", MonitoringCommand.Monitor],
      ["null", null],
    ])("ignores a message with %s", (_, message) => {
      receive(message);

      expect(log).toEqual([]);
    });
  });
});
