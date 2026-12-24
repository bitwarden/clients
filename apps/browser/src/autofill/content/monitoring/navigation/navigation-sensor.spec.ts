import { AutofillMessageCommand } from "../../../enums/autofill-message.enums";
import { MonitoringCommand } from "../enums";

import {
  LOAD_CAPTURE_EXPIRY_MS,
  LOCATION_POLL_INTERVAL_MS,
  NavigationSensor,
} from "./navigation-sensor";

/** The messages sent to the background, in order. */
function sentMessages(): unknown[] {
  return jest.mocked(chrome.runtime.sendMessage).mock.calls.map((call: unknown[]) => call[0]);
}

/** Every page transition report is this message, and nothing more. */
const pageTransition = { command: AutofillMessageCommand.pageTransitionDetected };

function reports(count: number): unknown[] {
  return Array.from({ length: count }, () => pageTransition);
}

/** Changes the location without changing the document. */
function navigate(fragment: string) {
  globalThis.history.replaceState(null, "", `#${fragment}`);
}

function poll() {
  jest.advanceTimersByTime(LOCATION_POLL_INTERVAL_MS);
}

/** Delivers a message to the sensor's listener, registered when the sensor was registered. */
function receive(message: unknown) {
  const listener = jest.mocked(chrome.runtime.onMessage.addListener).mock.calls[0][0];
  listener(message, {}, jest.fn());
}

/** The background's load verification. */
function verify() {
  receive({ command: MonitoringCommand.LoadVerified });
}

describe("NavigationSensor", () => {
  let sensor: NavigationSensor;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    navigate("start");
    sensor = new NavigationSensor();
  });

  afterEach(() => {
    sensor[Symbol.dispose]();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  describe("construction", () => {
    it("is inert", () => {
      navigate("next");
      jest.advanceTimersByTime(LOAD_CAPTURE_EXPIRY_MS + LOCATION_POLL_INTERVAL_MS);

      expect(sensor.navigationLive).toBe(false);
      expect(jest.getTimerCount()).toBe(0);
      expect(sentMessages()).toEqual([]);
      expect(chrome.runtime.onMessage.addListener).not.toHaveBeenCalled();
    });
  });

  describe("load transition", () => {
    it("is reported, carrying nothing but the command, once verified and started", () => {
      sensor.navigationRegistered();
      verify();

      sensor.startNavigation();

      expect(sentMessages()).toEqual(reports(1));
    });

    it("is not reported when it is never verified, as when the scripts arrive again", () => {
      sensor.navigationRegistered();

      sensor.startNavigation();
      jest.advanceTimersByTime(LOAD_CAPTURE_EXPIRY_MS);

      expect(sentMessages()).toEqual([]);
    });

    it("is reported when verified while the sensor is live", () => {
      sensor.navigationRegistered();
      sensor.startNavigation();
      expect(sentMessages()).toEqual([]);

      verify();

      expect(sentMessages()).toEqual(reports(1));
    });

    it("is held when verified while the sensor is inert, and reported when it starts", () => {
      sensor.navigationRegistered();
      verify();
      expect(sentMessages()).toEqual([]);

      sensor.startNavigation();

      expect(sentMessages()).toEqual(reports(1));
    });

    it("is not reported when the sensor was never registered", () => {
      sensor.startNavigation();

      expect(sentMessages()).toEqual([]);
    });

    it.each([
      ["another command", { command: "monitorAutofillSensors", sensors: [] }],
      ["no command", {}],
      ["undefined", undefined],
      ["null", null],
      ["the bare command string", MonitoringCommand.LoadVerified],
    ])("is not verified by %s", (_, message) => {
      sensor.navigationRegistered();
      sensor.startNavigation();

      receive(message);

      expect(sentMessages()).toEqual([]);
    });

    // The hold is an implementation detail: it bridges the gap between the scripts' arrival and the
    // background's first enabled set and verification, and is not part of the model.
    it.each([
      [LOAD_CAPTURE_EXPIRY_MS - 1, 1],
      [LOAD_CAPTURE_EXPIRY_MS, 0],
    ])("after %ims unverified and unstarted, reports %i load transitions", (elapsed, count) => {
      sensor.navigationRegistered();
      jest.advanceTimersByTime(elapsed);

      verify();
      sensor.startNavigation();

      expect(sentMessages()).toEqual(reports(count));
    });

    it("expires when verified but not started within the hold", () => {
      sensor.navigationRegistered();
      verify();
      jest.advanceTimersByTime(LOAD_CAPTURE_EXPIRY_MS);

      sensor.startNavigation();

      expect(sentMessages()).toEqual([]);
    });

    it("stops listening for a verification once the capture ends", () => {
      sensor.navigationRegistered();
      const listener = jest.mocked(chrome.runtime.onMessage.addListener).mock.calls[0][0];
      verify();

      sensor.startNavigation();

      expect(chrome.runtime.onMessage.removeListener).toHaveBeenCalledWith(listener);
    });

    it("is not reported again when the sensor restarts", () => {
      sensor.navigationRegistered();
      verify();
      sensor.startNavigation();
      sensor.stopNavigation();

      sensor.startNavigation();

      expect(sentMessages()).toEqual(reports(1));
    });

    it("is not reported again when verified again", () => {
      sensor.navigationRegistered();
      verify();
      sensor.startNavigation();

      verify();

      expect(sentMessages()).toEqual(reports(1));
    });

    it("is discarded when the sensor stops before it is verified", () => {
      sensor.navigationRegistered();
      sensor.startNavigation();
      sensor.stopNavigation();

      verify();
      sensor.startNavigation();

      expect(sentMessages()).toEqual([]);
    });

    it("loses its verification when the sensor stops", () => {
      jest.spyOn(document, "readyState", "get").mockReturnValue("loading");
      sensor.navigationRegistered();
      verify();
      sensor.startNavigation();
      sensor.stopNavigation();
      jest.restoreAllMocks();

      sensor.startNavigation();

      expect(sentMessages()).toEqual([]);
    });

    it("is neither captured again nor held longer by a repeated registration", () => {
      sensor.navigationRegistered();
      jest.advanceTimersByTime(LOAD_CAPTURE_EXPIRY_MS - 1);
      sensor.navigationRegistered();
      jest.advanceTimersByTime(1);

      verify();
      sensor.startNavigation();

      expect(sentMessages()).toEqual([]);
    });

    it("leaves no timer or listener behind after disposal", () => {
      sensor.navigationRegistered();
      const listener = jest.mocked(chrome.runtime.onMessage.addListener).mock.calls[0][0];

      sensor[Symbol.dispose]();

      expect(jest.getTimerCount()).toBe(0);
      expect(chrome.runtime.onMessage.removeListener).toHaveBeenCalledWith(listener);
    });

    describe("while the document is loading", () => {
      beforeEach(() => {
        jest.spyOn(document, "readyState", "get").mockReturnValue("loading");
      });

      function contentLoaded() {
        document.dispatchEvent(new Event("DOMContentLoaded"));
      }

      it("is reported once the document's content has loaded", () => {
        sensor.navigationRegistered();
        verify();
        sensor.startNavigation();
        expect(sentMessages()).toEqual([]);

        contentLoaded();

        expect(sentMessages()).toEqual(reports(1));
      });

      it("is held past the expiry once verified and started", () => {
        sensor.navigationRegistered();
        verify();
        sensor.startNavigation();
        jest.advanceTimersByTime(LOAD_CAPTURE_EXPIRY_MS);

        contentLoaded();

        expect(sentMessages()).toEqual(reports(1));
      });

      it("is discarded when the sensor stops before the content loads", () => {
        sensor.navigationRegistered();
        verify();
        sensor.startNavigation();
        sensor.stopNavigation();

        contentLoaded();
        sensor.startNavigation();
        contentLoaded();

        expect(sentMessages()).toEqual([]);
      });

      it("is not reported when the sensor is disposed before the content loads", () => {
        sensor.navigationRegistered();
        verify();
        sensor.startNavigation();
        sensor[Symbol.dispose]();

        contentLoaded();

        expect(sentMessages()).toEqual([]);
      });

      it("is reported once when the content-loaded event repeats", () => {
        sensor.navigationRegistered();
        verify();
        sensor.startNavigation();

        contentLoaded();
        contentLoaded();

        expect(sentMessages()).toEqual(reports(1));
      });
    });
  });

  describe("same-document navigation", () => {
    it("is reported when the location changes while live", () => {
      sensor.startNavigation();

      navigate("next");
      poll();

      expect(sentMessages()).toEqual(reports(1));
    });

    it("is reported after the load transition in the same live period", () => {
      sensor.navigationRegistered();
      verify();
      sensor.startNavigation();

      navigate("next");
      poll();

      expect(sentMessages()).toEqual(reports(2));
    });

    it("is reported once per difference from the reference location", () => {
      sensor.startNavigation();

      navigate("next");
      poll();
      poll();
      poll();
      navigate("last");
      poll();

      expect(sentMessages()).toEqual(reports(2));
    });

    it("is not found when the change cancels out before the sensor looks", () => {
      sensor.startNavigation();

      navigate("next");
      navigate("start");
      poll();

      expect(sentMessages()).toEqual([]);
    });

    it("is measured from the location when the sensor starts, not when it registers", () => {
      sensor.navigationRegistered();
      verify();
      navigate("next");

      sensor.startNavigation();
      poll();

      expect(sentMessages()).toEqual(reports(1));
    });

    it("is not reported when the location changes while inert", () => {
      sensor.startNavigation();
      sensor.stopNavigation();

      navigate("next");
      poll();

      expect(sentMessages()).toEqual([]);
    });

    it("is not found after a restart when the location changed while inert", () => {
      sensor.startNavigation();
      sensor.stopNavigation();
      navigate("next");

      sensor.startNavigation();
      poll();

      expect(sentMessages()).toEqual([]);
    });
  });

  describe("lifecycle", () => {
    it("polls once, and reports once per navigation, when started twice", () => {
      sensor.startNavigation();
      sensor.startNavigation();

      navigate("next");
      poll();

      expect(jest.getTimerCount()).toBe(1);
      expect(sentMessages()).toEqual(reports(1));
    });

    it("leaves nothing running when stopped twice", () => {
      sensor.startNavigation();
      sensor.stopNavigation();
      sensor.stopNavigation();

      navigate("next");
      poll();

      expect(sensor.navigationLive).toBe(false);
      expect(jest.getTimerCount()).toBe(0);
      expect(sentMessages()).toEqual([]);
    });
  });
});
