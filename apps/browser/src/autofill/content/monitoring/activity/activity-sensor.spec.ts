import { EventSecurity } from "../../../utils/event-security";
import { Activity, MonitoringCommand } from "../enums";

import { ACTIVITY_THRESHOLD_MS, ActivitySensor } from "./activity-sensor";

/**
 * Builds an event of `type` as the browser would: a key press of the letter "a", a pointer press
 * (jsdom has no `PointerEvent`, so it is a `MouseEvent` of the same type), or a plain event.
 */
function browserEvent(type: string): Event {
  const init = { bubbles: true, composed: true };
  if (type === "keydown") {
    return new KeyboardEvent(type, { ...init, key: "a" });
  }
  if (type === "pointerdown") {
    return new MouseEvent(type, init);
  }
  return new Event(type, init);
}

/**
 * Dispatches a composed event from `target` as though the browser had, unless `trusted` is false.
 */
function dispatch(type: string, trusted = true, target: EventTarget = globalThis) {
  jest.spyOn(EventSecurity, "isEventTrusted").mockReturnValue(trusted);
  target.dispatchEvent(browserEvent(type));
}

/** Dispatches a composed key press at the window as though the browser had. */
function press(key: string, modifiers: KeyboardEventInit = {}) {
  jest.spyOn(EventSecurity, "isEventTrusted").mockReturnValue(true);
  globalThis.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, composed: true, ...modifiers }),
  );
}

/** Dispatches a composed pointer press at the window as though the browser had. */
function click(modifiers: MouseEventInit = {}) {
  jest.spyOn(EventSecurity, "isEventTrusted").mockReturnValue(true);
  globalThis.dispatchEvent(
    new MouseEvent("pointerdown", { bubbles: true, composed: true, ...modifiers }),
  );
}

/** The activity reports sent to the background, in order. */
function reports(): unknown[] {
  return jest.mocked(chrome.runtime.sendMessage).mock.calls.map((call: unknown[]) => call[0]);
}

const active = { command: MonitoringCommand.ActivityChanged, activity: Activity.Active };
const idle = { command: MonitoringCommand.ActivityChanged, activity: Activity.Idle };

describe("ActivitySensor", () => {
  let sensor: ActivitySensor;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    sensor = new ActivitySensor();
    sensor.activityRegistered();
  });

  afterEach(() => {
    sensor.stopActivity();
    document.body.replaceChildren();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  describe("before it starts", () => {
    it("reports nothing", () => {
      dispatch("pointerdown");

      expect(reports()).toEqual([]);
    });

    it("does not carry earlier input into its first live period", () => {
      dispatch("keydown");

      sensor.startActivity();
      dispatch("keydown");

      expect(reports()).toEqual([active]);
    });
  });

  describe("user input", () => {
    beforeEach(() => sensor.startActivity());

    it.each(["pointerdown", "keydown"])("is a trusted %s", (type) => {
      dispatch(type);

      expect(reports()).toEqual([active]);
    });

    it.each(["pointerdown", "keydown"])("is not an untrusted %s", (type) => {
      dispatch(type, false);

      expect(reports()).toEqual([]);
    });

    it.each(["scroll", "pointermove", "focusin"])("is not a %s", (type) => {
      dispatch(type);

      expect(reports()).toEqual([]);
    });

    it.each<ShadowRootMode>(["open", "closed"])(
      "is seen inside a %s shadow root that stops propagation",
      (mode) => {
        const host = document.createElement("div");
        document.body.append(host);
        const root = host.attachShadow({ mode });
        const field = document.createElement("input");
        root.append(field);
        field.addEventListener("keydown", (event) => event.stopPropagation());

        dispatch("keydown", true, field);

        expect(reports()).toEqual([active]);
      },
    );
  });

  describe("key presses", () => {
    beforeEach(() => sensor.startActivity());

    it.each(["Control", "Alt", "AltGraph", "Meta", "OS", "Shift"])(
      "are not user input when %s is pressed alone",
      (key) => {
        press(key);

        expect(reports()).toEqual([]);
      },
    );

    it.each<[string, KeyboardEventInit]>([
      ["Ctrl", { ctrlKey: true }],
      ["Ctrl and Shift", { ctrlKey: true, shiftKey: true }],
      ["Alt", { altKey: true }],
      ["Meta", { metaKey: true }],
    ])("are not user input when Tab is pressed with %s held", (_, modifiers) => {
      press("Tab", modifiers);

      expect(reports()).toEqual([]);
    });

    it.each<[string, string, KeyboardEventInit]>([
      ["Tab alone", "Tab", {}],
      ["Tab with Shift held", "Tab", { shiftKey: true }],
      ["a letter with Ctrl held", "a", { ctrlKey: true }],
      ["a letter with Alt held", "a", { altKey: true }],
      ["a letter with Meta held", "a", { metaKey: true }],
      [
        "a character typed with AltGr, which holds Ctrl and Alt",
        "@",
        { ctrlKey: true, altKey: true },
      ],
      ["a letter", "a", {}],
    ])("are user input for %s", (_, key, modifiers) => {
      press(key, modifiers);

      expect(reports()).toEqual([active]);
    });

    it("are user input when the press names no key, as a browser autofill pick does", () => {
      jest.spyOn(EventSecurity, "isEventTrusted").mockReturnValue(true);
      globalThis.dispatchEvent(new Event("keydown", { bubbles: true, composed: true }));

      expect(reports()).toEqual([active]);
    });

    it("do not keep the user active when a modifier key is pressed alone", () => {
      press("a");
      jest.advanceTimersByTime(ACTIVITY_THRESHOLD_MS - 1);
      press("Control");

      jest.advanceTimersByTime(1);

      expect(reports()).toEqual([active, idle]);
    });
  });

  describe("pointer presses", () => {
    beforeEach(() => sensor.startActivity());

    it.each<[string, MouseEventInit]>([
      ["Ctrl", { ctrlKey: true }],
      ["Meta", { metaKey: true }],
      ["Shift", { shiftKey: true }],
    ])("are user input with %s held", (_, modifiers) => {
      click(modifiers);

      expect(reports()).toEqual([active]);
    });
  });

  describe("while live", () => {
    beforeEach(() => sensor.startActivity());

    it("reports active once while the user stays active", () => {
      dispatch("keydown");
      jest.advanceTimersByTime(ACTIVITY_THRESHOLD_MS - 1);
      dispatch("keydown");
      jest.advanceTimersByTime(ACTIVITY_THRESHOLD_MS - 1);

      expect(reports()).toEqual([active]);
    });

    it("reports idle when the threshold passes after the last user input", () => {
      dispatch("keydown");
      jest.advanceTimersByTime(ACTIVITY_THRESHOLD_MS - 1);
      dispatch("keydown");

      jest.advanceTimersByTime(ACTIVITY_THRESHOLD_MS - 1);
      expect(reports()).toEqual([active]);

      jest.advanceTimersByTime(1);
      expect(reports()).toEqual([active, idle]);
    });

    it("does not let untrusted input keep the user active", () => {
      dispatch("keydown");
      jest.advanceTimersByTime(ACTIVITY_THRESHOLD_MS - 1);
      dispatch("keydown", false);

      jest.advanceTimersByTime(1);

      expect(reports()).toEqual([active, idle]);
    });

    it("alternates its reports", () => {
      dispatch("keydown");
      jest.advanceTimersByTime(ACTIVITY_THRESHOLD_MS);
      dispatch("keydown");
      jest.advanceTimersByTime(ACTIVITY_THRESHOLD_MS);

      expect(reports()).toEqual([active, idle, active, idle]);
    });
  });

  describe("stopping", () => {
    beforeEach(() => {
      sensor.startActivity();
      dispatch("keydown");
    });

    it("reports nothing while active", () => {
      sensor.stopActivity();

      jest.advanceTimersByTime(ACTIVITY_THRESHOLD_MS);

      expect(reports()).toEqual([active]);
    });

    it("ignores input while inert", () => {
      sensor.stopActivity();

      dispatch("keydown");

      expect(reports()).toEqual([active]);
    });

    it("discards whether the user was active, so a restart begins idle", () => {
      sensor.stopActivity();
      sensor.startActivity();

      dispatch("keydown");

      expect(reports()).toEqual([active, active]);
    });
  });

  describe("lifecycle", () => {
    it("keeps the user active when started again", () => {
      sensor.startActivity();
      dispatch("keydown");

      sensor.startActivity();
      dispatch("keydown");
      jest.advanceTimersByTime(ACTIVITY_THRESHOLD_MS - 1);

      expect(reports()).toEqual([active]);
    });

    it("stays inert when stopped again, and a later start begins idle", () => {
      sensor.startActivity();
      dispatch("keydown");

      sensor.stopActivity();
      sensor.stopActivity();
      sensor.startActivity();
      dispatch("keydown");

      expect(reports()).toEqual([active, active]);
    });
  });
});
