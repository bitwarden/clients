import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, Subject, Subscription } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";

import { BrowserApi } from "../../platform/browser/browser-api";
import { Activity, MonitoringCommand, Sensor } from "../content/monitoring/enums";
import { AutofillPort } from "../enums/autofill-port.enum";
import { createChromeTabMock } from "../spec/autofill-mocks";
import { flushPromises } from "../spec/testing-utils";

import {
  AutomatedLoginStepReady,
  AutomationWorkflow,
  AutoSubmitFlowComplete,
  AutoSubmitInvalidated,
  PageTransitionResolved,
} from "./abstractions/autofill-lifecycle.service";
import { DefaultAutofillLifecycleService } from "./autofill-lifecycle.service";

const SETTLE_MS = 500;

describe("DefaultAutofillLifecycleService", () => {
  let service: DefaultAutofillLifecycleService;
  let authService: MockProxy<AuthService>;
  const logService = mock<LogService>();
  let authStatuses$: BehaviorSubject<Record<UserId, AuthenticationStatus>>;
  let autofillOnPageLoad$: BehaviorSubject<boolean>;
  let autofillSettingsService: MockProxy<AutofillSettingsServiceAbstraction>;
  let getWindowsSpy: jest.SpyInstance;
  let tabSendMessageSpy: jest.SpyInstance;

  const USER = "user-1" as UserId;

  const makePort = (
    frameId: number | undefined,
    name: string = AutofillPort.InjectedScript,
    tabId = 1,
  ) => {
    const port = mock<chrome.runtime.Port>({
      name,
      onDisconnect: { addListener: jest.fn(), removeListener: jest.fn() },
    });
    (port as any).sender = { tab: createChromeTabMock({ id: tabId }), frameId };
    return port;
  };

  /** Delivers a browser event to the listener the service registered for it. */
  const fire = (event: unknown, ...args: unknown[]) => {
    const [, listener] = (BrowserApi.addListener as jest.Mock).mock.calls.find(
      ([registered]) => registered === event,
    );
    listener(...args);
  };
  // Drives the real chrome events, so the suite exercises the same wiring the browser does.
  const connectPort = (port: chrome.runtime.Port) => fire(chrome.runtime.onConnect, port);
  const disconnectPort = (port: chrome.runtime.Port) => fire(port.onDisconnect, port);
  const userSwitchesToTab = (tabId: number) =>
    fire(chrome.tabs.onActivated, { tabId, windowId: 100 });
  /** One focused window, 100, with no active tab, so a tab activated in it is known to the lifecycle. */
  const emptyWindow = [{ id: 100, focused: true, tabs: [] }] as chrome.windows.Window[];
  /** Matches a list holding exactly `expected`, in any order: a frame reads the list as a set. */
  const sameSensors = (expected: Sensor[]) => ({
    asymmetricMatch: (actual: unknown) =>
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((sensor) => actual.includes(sensor)),
    toString: () => "SameSensors",
    toAsymmetricMatcher: () => `SameSensors<${expected.join(", ")}>`,
  });
  /** The `monitor` command a frame receives, carrying `sensors` as its enabled set. */
  const monitor = (tabId: number, frameId: number, ...sensors: Sensor[]) => [
    expect.objectContaining({ id: tabId }),
    { command: MonitoringCommand.Monitor, sensors: sameSensors(sensors) },
    { frameId },
  ];

  beforeEach(() => {
    authStatuses$ = new BehaviorSubject<Record<UserId, AuthenticationStatus>>({
      [USER]: AuthenticationStatus.Unlocked,
    });
    authService = mock<AuthService>();
    authService.authStatuses$ = authStatuses$;
    autofillOnPageLoad$ = new BehaviorSubject(false);
    autofillSettingsService = mock<AutofillSettingsServiceAbstraction>();
    autofillSettingsService.autofillOnPageLoad$ = autofillOnPageLoad$;

    jest.spyOn(BrowserApi, "addListener").mockImplementation();
    tabSendMessageSpy = jest.spyOn(BrowserApi, "tabSendMessage").mockResolvedValue(undefined);
    // The tab lifecycles read the browser's windows at init; default to none, so no tab warms.
    getWindowsSpy = jest.spyOn(BrowserApi, "getWindows").mockResolvedValue([]);

    const accountService = mockAccountServiceWith(USER);
    service = new DefaultAutofillLifecycleService(
      authService,
      logService,
      accountService,
      new FakeStateProvider(accountService),
      autofillSettingsService,
    );
  });

  afterEach(() => {
    service[Symbol.dispose]();
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  describe("init", () => {
    it("logs a warning and does nothing when it is called again", () => {
      service.init();
      const listeners = jest.mocked(BrowserApi.addListener).mock.calls.length;

      service.init();

      expect(logService.warning).toHaveBeenCalledWith(expect.stringContaining("more than once"));
      expect(BrowserApi.addListener).toHaveBeenCalledTimes(listeners);
    });

    it("does not warn on the first call", () => {
      service.init();

      expect(logService.warning).not.toHaveBeenCalled();
    });

    it("starts each subscription once, so a second call does not send any set twice", async () => {
      jest.useFakeTimers();
      getWindowsSpy.mockResolvedValue([
        { id: 100, focused: true, tabs: [{ id: 1, active: true }] },
      ] as chrome.windows.Window[]);
      service.init();
      service.init();
      await service.startMonitoringFrame(createChromeTabMock({ id: 1 }), 0, false);

      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      // Injected while the windows are read, warming up, then settled: each set once.
      expect(tabSendMessageSpy.mock.calls).toEqual([
        monitor(1, 0),
        monitor(1, 0, Sensor.Activity),
        monitor(1, 0, Sensor.FillTargeting),
      ]);
    });
  });

  describe("port registry", () => {
    // A frame the service holds is one that is sent a set when its tab is activated.
    const activatedFrames = async (tabId: number) => {
      tabSendMessageSpy.mockClear();
      userSwitchesToTab(tabId);
      await jest.advanceTimersByTimeAsync(0);
      return tabSendMessageSpy.mock.calls.map(([tab, , options]) => [tab.id, options?.frameId]);
    };

    beforeEach(async () => {
      jest.useFakeTimers();
      getWindowsSpy.mockResolvedValue(emptyWindow);
      service.init();
      await jest.advanceTimersByTimeAsync(0);
    });

    it("ignores port connections that do not have the correct port name", async () => {
      connectPort(makePort(0, "some-invalid-port-name"));

      expect(await activatedFrames(1)).toEqual([]);
    });

    it("holds a frame known by a connecting port", async () => {
      connectPort(makePort(0));

      expect(await activatedFrames(1)).toEqual([[1, 0]]);
    });

    it("deregisters a disconnecting port", async () => {
      const port = makePort(0);
      connectPort(port);

      disconnectPort(port);

      expect(await activatedFrames(1)).toEqual([]);
    });

    it("holds a frame that was injected into and has not connected", async () => {
      await service.startMonitoringFrame(createChromeTabMock({ id: 3 }), 2, false);

      expect(await activatedFrames(3)).toEqual([[3, 2]]);
    });
  });

  describe("enabled sets follow the tab lifecycles", () => {
    const COOL_DOWN_MS = 15_000;
    const twoTabsActiveOn = (activeTabId: number, focused = true) =>
      [
        {
          id: 100,
          focused,
          tabs: [1, 2].map((id) => ({ id, active: id === activeTabId })),
        },
      ] as chrome.windows.Window[];

    /** Starts the service on `windows`, with a frame connected on each of tabs 1 and 2. */
    const startOnTwoTabs = async (windows: chrome.windows.Window[]) => {
      getWindowsSpy.mockResolvedValue(windows);
      service.init();
      connectPort(makePort(0, AutofillPort.InjectedScript, 1));
      connectPort(makePort(0, AutofillPort.InjectedScript, 2));
      await jest.advanceTimersByTimeAsync(0);
    };

    beforeEach(() => jest.useFakeTimers());

    it("enables activity while a window's active tab warms up, then fill targeting once it settles", async () => {
      await startOnTwoTabs(twoTabsActiveOn(1));
      expect(tabSendMessageSpy.mock.calls).toEqual([monitor(1, 0, Sensor.Activity)]);

      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(tabSendMessageSpy.mock.calls).toEqual([
        monitor(1, 0, Sensor.Activity),
        monitor(1, 0, Sensor.FillTargeting),
      ]);
    });

    it("enables fill targeting as soon as the user interacts with a warming tab", async () => {
      await startOnTwoTabs(twoTabsActiveOn(1));

      service.reportActivity(createChromeTabMock({ id: 1 }), Activity.Active);
      await jest.advanceTimersByTimeAsync(0);

      expect(tabSendMessageSpy.mock.calls).toEqual([
        monitor(1, 0, Sensor.Activity),
        monitor(1, 0, Sensor.FillTargeting),
      ]);
    });

    it("leaves a background window's warming tab to its settle when the user interacts with it", async () => {
      await startOnTwoTabs(twoTabsActiveOn(1, false));

      service.reportActivity(createChromeTabMock({ id: 1 }), Activity.Active);
      await jest.advanceTimersByTimeAsync(0);
      expect(tabSendMessageSpy.mock.calls).toEqual([monitor(1, 0, Sensor.Activity)]);

      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(tabSendMessageSpy.mock.calls).toEqual([
        monitor(1, 0, Sensor.Activity),
        monitor(1, 0, Sensor.FillTargeting),
      ]);
    });

    it("enables fill targeting in a background window's active tab too", async () => {
      await startOnTwoTabs(twoTabsActiveOn(1, false));

      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(tabSendMessageSpy.mock.calls).toEqual([
        monitor(1, 0, Sensor.Activity),
        monitor(1, 0, Sensor.FillTargeting),
      ]);
    });

    it("sends a frame each set once, though it holds two ports", async () => {
      await startOnTwoTabs(twoTabsActiveOn(1));
      connectPort(makePort(0, AutofillPort.InjectedScript, 1));

      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(tabSendMessageSpy.mock.calls).toEqual([
        monitor(1, 0, Sensor.Activity),
        monitor(1, 0, Sensor.FillTargeting),
      ]);
    });

    it("empties a tab's set when its cool-down elapses, and not before", async () => {
      await startOnTwoTabs(twoTabsActiveOn(1));
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      tabSendMessageSpy.mockClear();

      userSwitchesToTab(2);
      await jest.advanceTimersByTimeAsync(COOL_DOWN_MS - 1);
      // Tab 2 has warmed up and settled by now; tab 1 is still cooling down.
      expect(tabSendMessageSpy.mock.calls).toEqual([
        monitor(2, 0, Sensor.Activity),
        monitor(2, 0, Sensor.FillTargeting),
      ]);

      await jest.advanceTimersByTimeAsync(1);

      expect(tabSendMessageSpy.mock.calls).toEqual([
        monitor(2, 0, Sensor.Activity),
        monitor(2, 0, Sensor.FillTargeting),
        monitor(1, 0),
      ]);
    });

    it("sends a tab nothing when the user returns to it during its cool-down", async () => {
      await startOnTwoTabs(twoTabsActiveOn(1));
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      tabSendMessageSpy.mockClear();

      userSwitchesToTab(2);
      await jest.advanceTimersByTimeAsync(COOL_DOWN_MS - 1);
      userSwitchesToTab(1);
      await jest.advanceTimersByTimeAsync(COOL_DOWN_MS * 2);

      // Tab 2 warmed up, settled, and emptied when its own cool-down elapsed. Tab 1 never changed.
      expect(tabSendMessageSpy.mock.calls).toEqual([
        monitor(2, 0, Sensor.Activity),
        monitor(2, 0, Sensor.FillTargeting),
        monitor(2, 0),
      ]);
    });

    it("warms up the active tab's frames when an account signs in", async () => {
      authStatuses$.next({ [USER]: AuthenticationStatus.LoggedOut });
      await startOnTwoTabs(twoTabsActiveOn(1));
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      expect(tabSendMessageSpy.mock.calls).toEqual([]);

      authStatuses$.next({ [USER]: AuthenticationStatus.Locked });
      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(tabSendMessageSpy.mock.calls).toEqual([
        monitor(1, 0, Sensor.Activity),
        monitor(1, 0, Sensor.FillTargeting),
      ]);
    });

    it("empties the set of every frame whose set was not empty when the last account signs out", async () => {
      await startOnTwoTabs(twoTabsActiveOn(1));
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      tabSendMessageSpy.mockClear();

      authStatuses$.next({ [USER]: AuthenticationStatus.LoggedOut });

      expect(tabSendMessageSpy.mock.calls).toEqual([monitor(1, 0)]);
    });

    it("empties a cold tab's navigation when the last account signs out", async () => {
      autofillOnPageLoad$.next(true);
      await startOnTwoTabs(twoTabsActiveOn(1));
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      // Tab 2 is passed through before it settles, so it turns cold.
      userSwitchesToTab(2);
      await jest.advanceTimersByTimeAsync(0);
      userSwitchesToTab(1);
      await jest.advanceTimersByTimeAsync(0);
      tabSendMessageSpy.mockClear();

      authStatuses$.next({ [USER]: AuthenticationStatus.LoggedOut });

      expect(tabSendMessageSpy.mock.calls).toEqual(
        expect.arrayContaining([monitor(1, 0), monitor(2, 0)]),
      );
      expect(tabSendMessageSpy.mock.calls).toHaveLength(2);
    });

    it("sends nothing when the account locks or unlocks", async () => {
      await startOnTwoTabs(twoTabsActiveOn(1));
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      tabSendMessageSpy.mockClear();

      authStatuses$.next({ [USER]: AuthenticationStatus.Locked });
      authStatuses$.next({ [USER]: AuthenticationStatus.Unlocked });
      await jest.advanceTimersByTimeAsync(COOL_DOWN_MS);

      expect(tabSendMessageSpy.mock.calls).toEqual([]);
    });

    it("sends nothing when the extension starts signed out", async () => {
      authStatuses$.next({ [USER]: AuthenticationStatus.LoggedOut });

      await startOnTwoTabs(twoTabsActiveOn(1));
      await jest.advanceTimersByTimeAsync(COOL_DOWN_MS);

      expect(tabSendMessageSpy.mock.calls).toEqual([]);
    });

    it("sends nothing to one signed-in account's tabs while another signs out", async () => {
      const other = "user-2" as UserId;
      authStatuses$.next({
        [USER]: AuthenticationStatus.Unlocked,
        [other]: AuthenticationStatus.Unlocked,
      });
      await startOnTwoTabs(twoTabsActiveOn(1));
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      tabSendMessageSpy.mockClear();

      authStatuses$.next({
        [USER]: AuthenticationStatus.Unlocked,
        [other]: AuthenticationStatus.LoggedOut,
      });

      expect(tabSendMessageSpy.mock.calls).toEqual([]);
    });

    describe("autofill on page load", () => {
      it("adds navigation to the frames of every tab that has taken an edge", async () => {
        await startOnTwoTabs(twoTabsActiveOn(1));
        await jest.advanceTimersByTimeAsync(SETTLE_MS);
        tabSendMessageSpy.mockClear();

        autofillOnPageLoad$.next(true);

        // Tab 2 has taken no edge, so monitoring is not running there.
        expect(tabSendMessageSpy.mock.calls).toEqual([
          monitor(1, 0, Sensor.FillTargeting, Sensor.Navigation),
        ]);
      });

      it("removes navigation from every frame's set when it is disabled", async () => {
        autofillOnPageLoad$.next(true);
        await startOnTwoTabs(twoTabsActiveOn(1));
        await jest.advanceTimersByTimeAsync(SETTLE_MS);
        tabSendMessageSpy.mockClear();

        autofillOnPageLoad$.next(false);

        expect(tabSendMessageSpy.mock.calls).toEqual([monitor(1, 0, Sensor.FillTargeting)]);
      });

      it("sends nothing to frames whose set does not change, as while signed out", async () => {
        authStatuses$.next({ [USER]: AuthenticationStatus.LoggedOut });
        await startOnTwoTabs(twoTabsActiveOn(1));

        autofillOnPageLoad$.next(true);

        expect(tabSendMessageSpy.mock.calls).toEqual([]);
      });

      it("leaves navigation disabled while there is no active account", async () => {
        const accountService = mockAccountServiceWith(USER);
        accountService.activeAccount$ = new BehaviorSubject(null);
        service[Symbol.dispose]();
        // The disposed service's listeners must not receive the ports below.
        jest.mocked(BrowserApi.addListener).mockClear();
        service = new DefaultAutofillLifecycleService(
          authService,
          logService,
          accountService,
          new FakeStateProvider(accountService),
          autofillSettingsService,
        );
        autofillOnPageLoad$.next(true);

        await startOnTwoTabs(twoTabsActiveOn(1));

        expect(tabSendMessageSpy.mock.calls).toEqual([monitor(1, 0, Sensor.Activity)]);
      });
    });
  });

  describe("startMonitoringFrame", () => {
    const COOL_DOWN_MS = 15_000;
    const tab = createChromeTabMock({ id: 1 });
    const activeTab1 = [
      { id: 100, focused: true, tabs: [{ id: 1, active: true }] },
    ] as chrome.windows.Window[];

    beforeEach(() => jest.useFakeTimers());

    it("sends fill targeting to a frame injected into a tab that has settled", async () => {
      getWindowsSpy.mockResolvedValue(activeTab1);
      service.init();
      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      await service.startMonitoringFrame(tab, 1, false);

      expect(tabSendMessageSpy.mock.calls).toEqual([monitor(1, 1, Sensor.FillTargeting)]);
    });

    it("sends activity to a frame injected while its tab warms up, then fill targeting when it settles", async () => {
      getWindowsSpy.mockResolvedValue(activeTab1);
      service.init();
      await jest.advanceTimersByTimeAsync(SETTLE_MS - 1);

      await service.startMonitoringFrame(tab, 1, false);
      expect(tabSendMessageSpy.mock.calls).toEqual([monitor(1, 1, Sensor.Activity)]);

      await jest.advanceTimersByTimeAsync(1);

      expect(tabSendMessageSpy.mock.calls).toEqual([
        monitor(1, 1, Sensor.Activity),
        monitor(1, 1, Sensor.FillTargeting),
      ]);
    });

    it.each([
      { arrivedWithLoad: true, verifications: 1 },
      { arrivedWithLoad: false, verifications: 0 },
    ])(
      "sends $verifications load verifications to a frame when its scripts arrivedWithLoad: $arrivedWithLoad",
      async ({ arrivedWithLoad, verifications }) => {
        getWindowsSpy.mockResolvedValue(activeTab1);
        service.init();
        await jest.advanceTimersByTimeAsync(SETTLE_MS);
        tabSendMessageSpy.mockClear();

        await service.startMonitoringFrame(tab, 1, arrivedWithLoad);

        expect(
          tabSendMessageSpy.mock.calls.filter(
            ([sentTo, message, options]) =>
              sentTo === tab &&
              message.command === MonitoringCommand.LoadVerified &&
              options?.frameId === 1,
          ),
        ).toHaveLength(verifications);
      },
    );

    it("makes a background tab known when a frame is injected, so it gets navigation", async () => {
      autofillOnPageLoad$.next(true);
      getWindowsSpy.mockResolvedValue(activeTab1);
      service.init();
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      tabSendMessageSpy.mockClear();

      await service.startMonitoringFrame(createChromeTabMock({ id: 2, active: false }), 0, false);
      await jest.advanceTimersByTimeAsync(0);

      // The frame is known before its tab is, so it is first sent the empty set of an unknown tab.
      expect(tabSendMessageSpy.mock.calls).toEqual([
        monitor(2, 0),
        monitor(2, 0, Sensor.Navigation),
      ]);
    });

    it("leaves a background tab without sensors when a frame is injected while signed out", async () => {
      autofillOnPageLoad$.next(true);
      authStatuses$.next({ [USER]: AuthenticationStatus.LoggedOut });
      getWindowsSpy.mockResolvedValue(activeTab1);
      service.init();
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      tabSendMessageSpy.mockClear();

      await service.startMonitoringFrame(createChromeTabMock({ id: 2, active: false }), 0, false);
      await jest.advanceTimersByTimeAsync(0);

      expect(tabSendMessageSpy.mock.calls).toEqual([monitor(2, 0)]);
    });

    it("sends a frame its set again when its scripts are injected again", async () => {
      getWindowsSpy.mockResolvedValue(activeTab1);
      service.init();
      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      await service.startMonitoringFrame(tab, 1, false);
      await service.startMonitoringFrame(tab, 1, false);

      expect(tabSendMessageSpy.mock.calls).toEqual([
        monitor(1, 1, Sensor.FillTargeting),
        monitor(1, 1, Sensor.FillTargeting),
      ]);
    });

    it("sends an empty set to a frame injected before the browser's windows have been read, then follows its tab", async () => {
      let answer: (windows: chrome.windows.Window[]) => void = () => undefined;
      getWindowsSpy.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      service.init();
      await service.startMonitoringFrame(tab, 1, false);
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      expect(tabSendMessageSpy.mock.calls).toEqual([monitor(1, 1)]);

      answer(activeTab1);
      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(tabSendMessageSpy.mock.calls).toEqual([
        monitor(1, 1),
        monitor(1, 1, Sensor.Activity),
        monitor(1, 1, Sensor.FillTargeting),
      ]);
    });

    it("empties the set of a frame that has no port when its tab's cool-down elapses", async () => {
      getWindowsSpy.mockResolvedValue(activeTab1);
      service.init();
      await service.startMonitoringFrame(tab, 1, false);
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      tabSendMessageSpy.mockClear();

      userSwitchesToTab(2);
      await jest.advanceTimersByTimeAsync(COOL_DOWN_MS);

      // Tab 2 warmed up and settled too; it has no frames.
      expect(tabSendMessageSpy.mock.calls).toEqual([monitor(1, 1)]);
    });

    it.each<[string, () => void]>([
      // A frame's injection seeds its tab into cold, so these frames' sets are empty only because
      // autofill on page load is off.
      [
        "whose tab is known only from the injection, with autofill on page load off",
        () => undefined,
      ],
      [
        "while signed out",
        () => {
          authStatuses$.next({ [USER]: AuthenticationStatus.LoggedOut });
          getWindowsSpy.mockResolvedValue(activeTab1);
        },
      ],
      [
        "when the browser's windows could not be read, with autofill on page load off",
        () => getWindowsSpy.mockRejectedValue(new Error("unavailable")),
      ],
    ])("sends only an empty set to a frame %s", async (_, arrange) => {
      arrange();
      service.init();
      await service.startMonitoringFrame(tab, 1, false);

      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(tabSendMessageSpy.mock.calls).toEqual([monitor(1, 1)]);
    });
  });

  describe("monitoring$", () => {
    const COOL_DOWN_MS = 15_000;
    const windows = [
      { id: 100, focused: true, tabs: [{ id: 1, active: true }] },
      { id: 101, focused: false, tabs: [{ id: 2, active: false }] },
    ] as chrome.windows.Window[];
    let subscriptions: Subscription;

    /** Records each value of `monitoring$` for tab 1 with `sensors`. */
    const watch = (sensors?: [Sensor, ...Sensor[]]) => {
      const values: boolean[] = [];
      const monitoring$ = sensors ? service.monitoring$(1, sensors) : service.monitoring$(1);
      subscriptions.add(monitoring$.subscribe((value) => values.push(value)));
      return values;
    };

    beforeEach(async () => {
      jest.useFakeTimers();
      getWindowsSpy.mockResolvedValue(windows);
      service.init();
      subscriptions = new Subscription();
      // The browser's windows are read, so tab 1 is warming up.
      await jest.advanceTimersByTimeAsync(0);
    });

    afterEach(() => subscriptions.unsubscribe());

    it("follows fill targeting from the tab's settle through its cool-down, though no frame was injected", async () => {
      const values = watch();
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      userSwitchesToTab(2);
      await jest.advanceTimersByTimeAsync(COOL_DOWN_MS);

      expect(values).toEqual([false, true, false]);
    });

    it("follows the sensors it is given", async () => {
      const values = watch([Sensor.Activity]);
      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(values).toEqual([true, false]);
    });

    it("is true only while every sensor it is given is enabled", async () => {
      const values = watch([Sensor.FillTargeting, Sensor.Navigation]);
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      expect(values).toEqual([false]);

      autofillOnPageLoad$.next(true);
      autofillOnPageLoad$.next(false);

      expect(values).toEqual([false, true, false]);
    });

    it("emits false when the tab is removed, and does not complete", async () => {
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      let completed = false;
      const values: boolean[] = [];
      subscriptions.add(
        service.monitoring$(1).subscribe({
          next: (value) => values.push(value),
          complete: () => (completed = true),
        }),
      );

      fire(chrome.tabs.onRemoved, 1, { windowId: 100, isWindowClosing: false });
      await jest.advanceTimersByTimeAsync(0);

      expect(values).toEqual([true, false]);
      expect(completed).toBe(false);
    });
  });

  describe("sending to a frame", () => {
    beforeEach(() => jest.useFakeTimers());

    it("addresses no frame when the frame has no id", async () => {
      getWindowsSpy.mockResolvedValue(emptyWindow);
      service.init();
      await jest.advanceTimersByTimeAsync(0);
      connectPort(makePort(undefined));

      userSwitchesToTab(1);
      await jest.advanceTimersByTimeAsync(0);

      expect(tabSendMessageSpy.mock.calls).toEqual([
        [
          expect.objectContaining({ id: 1 }),
          { command: MonitoringCommand.Monitor, sensors: [Sensor.Activity] },
          undefined,
        ],
      ]);
    });

    it("logs a message the browser could not deliver", async () => {
      const failure = new Error("no receiver");
      tabSendMessageSpy.mockRejectedValue(failure);
      service.init();

      await service.startMonitoringFrame(createChromeTabMock({ id: 1 }), 0, false);
      await jest.advanceTimersByTimeAsync(0);

      expect(logService.error).toHaveBeenCalledWith(failure);
    });
  });

  describe("scriptsReloading", () => {
    beforeEach(() => service.init());

    it("disconnects every connected port and clears the registry", () => {
      const port1 = makePort(0);
      const port2 = makePort(1);
      connectPort(port1);
      connectPort(port2);

      service.scriptsReloading();

      expect(port1.disconnect).toHaveBeenCalled();
      expect(port2.disconnect).toHaveBeenCalled();
      autofillOnPageLoad$.next(true);
      expect(tabSendMessageSpy).not.toHaveBeenCalled();
    });
  });

  describe("page transition buffering", () => {
    const COOL_DOWN_MS = 15_000;
    const tab = createChromeTabMock({ id: 1 });
    // The browser has tab 1 active in a focused window, so it becomes hot once it has settled, and
    // tab 2 in a window where it is not active, so it stays cold.
    const windows = [
      { id: 100, focused: true, tabs: [{ id: 1, active: true }] },
      { id: 101, focused: false, tabs: [{ id: 2, active: false }] },
    ] as chrome.windows.Window[];
    let resolved: PageTransitionResolved[];
    let subscription: Subscription;

    const stamped = (tabId: number, frameId: number | undefined, documentId: string) =>
      expect.objectContaining({ userId: USER, tabId, frameId, documentId, url: tab.url });

    beforeEach(async () => {
      jest.useFakeTimers();
      getWindowsSpy.mockResolvedValue(windows);
      service.init();
      resolved = [];
      subscription = service.pageTransitionResolved$.subscribe((report) => resolved.push(report));
      await jest.advanceTimersByTimeAsync(0);
    });

    afterEach(() => subscription?.unsubscribe());

    it("resolves a report once its tab is hot, stamped with the active account", async () => {
      service.reportPageTransition(tab, 0, "document-a");
      await jest.advanceTimersByTimeAsync(SETTLE_MS - 1);
      expect(resolved).toEqual([]);

      await jest.advanceTimersByTimeAsync(1);

      expect(resolved).toEqual([stamped(1, 0, "document-a")]);
    });

    it("resolves a report at once when its tab is already hot", async () => {
      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      service.reportPageTransition(tab, 0, "document-a");
      await jest.advanceTimersByTimeAsync(0);

      expect(resolved).toEqual([stamped(1, 0, "document-a")]);
    });

    it("resolves a report as soon as the user interacts with the settling tab", async () => {
      // The user clicks into a field before the settle elapses: the page load should not wait.
      service.reportPageTransition(tab, 0, "document-a");
      await jest.advanceTimersByTimeAsync(0);
      expect(resolved).toEqual([]);

      service.reportActivity(tab, Activity.Active);
      await jest.advanceTimersByTimeAsync(0);

      expect(resolved).toEqual([stamped(1, 0, "document-a")]);
    });

    it("ignores an idle report while the tab settles", async () => {
      service.reportPageTransition(tab, 0, "document-a");

      service.reportActivity(tab, Activity.Idle);
      await jest.advanceTimersByTimeAsync(SETTLE_MS - 1);

      expect(resolved).toEqual([]);
    });

    it("ignores an activity report that names no tab", async () => {
      service.reportPageTransition(tab, 0, "document-a");

      service.reportActivity(undefined, Activity.Active);
      await jest.advanceTimersByTimeAsync(SETTLE_MS - 1);

      expect(resolved).toEqual([]);
    });

    it("keeps a report for a tab that is not hot until it is", async () => {
      service.reportPageTransition(createChromeTabMock({ id: 2 }), 0, "document-b");
      await jest.advanceTimersByTimeAsync(COOL_DOWN_MS);

      expect(resolved).toEqual([]);
    });

    it("warns once that the browser supplied no document id, and drops the report", async () => {
      service.reportPageTransition(tab, 0, undefined);
      service.reportPageTransition(tab, 0, undefined);

      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(resolved).toEqual([]);
      expect(logService.warning).toHaveBeenCalledTimes(1);
      expect(logService.warning).toHaveBeenCalledWith(expect.stringContaining("no document id"));
    });

    it("drops a report that names no document, or no tab", async () => {
      service.reportPageTransition(tab, 0, undefined);
      service.reportPageTransition(tab, 0, "");
      service.reportPageTransition(createChromeTabMock({ id: undefined }), 0, "document-a");

      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(resolved).toEqual([]);
    });

    it("keeps a report that arrived before the accounts were observed", async () => {
      // A service worker woken by a report has not loaded its account state yet.
      subscription.unsubscribe();
      authStatuses$ = new BehaviorSubject<Record<UserId, AuthenticationStatus>>({
        [USER]: AuthenticationStatus.Unlocked,
      });
      const wakened = new Subject<Record<UserId, AuthenticationStatus>>();
      const accountService = mockAccountServiceWith(USER);
      authService.authStatuses$ = wakened;
      service[Symbol.dispose]();
      service = new DefaultAutofillLifecycleService(
        authService,
        logService,
        accountService,
        new FakeStateProvider(accountService),
        autofillSettingsService,
      );
      service.init();
      resolved = [];
      subscription = service.pageTransitionResolved$.subscribe((report) => resolved.push(report));
      service.reportPageTransition(tab, 0, "document-a");
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      expect(resolved).toEqual([]);

      wakened.next({ [USER]: AuthenticationStatus.Unlocked });
      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(resolved).toEqual([stamped(1, 0, "document-a")]);
    });

    it("drops a buffered report when its frame's last port disconnects", async () => {
      const port = makePort(0);
      connectPort(port);
      service.reportPageTransition(tab, 0, "document-a");

      disconnectPort(port);
      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(resolved).toEqual([]);
    });

    it("keeps a buffered report while another port of the frame remains", async () => {
      const bootstrap = makePort(0);
      const autofiller = makePort(0);
      connectPort(bootstrap);
      connectPort(autofiller);
      service.reportPageTransition(tab, 0, "document-a");

      disconnectPort(bootstrap);
      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(resolved).toEqual([stamped(1, 0, "document-a")]);
    });

    it("drops a buffered report when the scripts begin reloading", async () => {
      connectPort(makePort(0));
      service.reportPageTransition(tab, 0, "document-a");

      service.scriptsReloading();
      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(resolved).toEqual([]);
    });

    it("keeps a buffered report when its tab's cool-down ends in cold, which is not the loss of its frame", async () => {
      // Tab 2 becomes active, then the user leaves it, so its cool-down ends and it turns cold.
      // A transition reported while it cooled down waits for its next return rather than being lost.
      const tab2 = createChromeTabMock({ id: 2 });
      await service.startMonitoringFrame(tab2, 0, false);
      userSwitchesToTab(2);
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      userSwitchesToTab(1);
      service.reportPageTransition(tab2, 0, "document-b");
      await jest.advanceTimersByTimeAsync(COOL_DOWN_MS);
      expect(resolved).toEqual([]);

      userSwitchesToTab(2);
      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(resolved).toEqual([stamped(2, 0, "document-b")]);
    });

    it("resolves a page load in a background tab when the user first switches to it", async () => {
      // Tab 2 has never been active. Its frame's injection makes it known, so its navigation
      // sensor reports the page load, and the report waits for the tab's first focus.
      const tab2 = createChromeTabMock({ id: 2 });
      await service.startMonitoringFrame(tab2, 0, false);
      await jest.advanceTimersByTimeAsync(0);
      service.reportPageTransition(tab2, 0, "document-b");
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      expect(resolved).toEqual([]);

      userSwitchesToTab(2);
      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(resolved).toEqual([stamped(2, 0, "document-b")]);
    });

    it("keeps a report from a tab not yet known when its injection then seeds the tab", async () => {
      const tab2 = createChromeTabMock({ id: 2 });
      service.reportPageTransition(tab2, 0, "document-b");
      await service.startMonitoringFrame(tab2, 0, false);
      await jest.advanceTimersByTimeAsync(0);

      userSwitchesToTab(2);
      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(resolved).toEqual([stamped(2, 0, "document-b")]);
    });

    it("consumes a buffered report when a user-initiated fill targets its tab", async () => {
      service.reportPageTransition(tab, 0, "document-a");

      service.reportCommand(tab);
      await jest.advanceTimersByTimeAsync(SETTLE_MS);

      expect(resolved).toEqual([]);
    });
  });

  describe("lifecycleEnded$", () => {
    const tab = createChromeTabMock({ id: 1 });
    // Tab 1 is active in a focused window and becomes hot once it has settled. Tab 2 is active in
    // another window, so it is not.
    const windows = [
      { id: 100, focused: true, tabs: [{ id: 1, active: true }] },
      { id: 101, focused: false, tabs: [{ id: 2, active: true }] },
    ] as chrome.windows.Window[];

    /** Listens for the completion of the lifecycle of fills aimed at a frame, as a holder does when it learns of a fill. */
    const listen = (tabId: number, frameId: number | undefined) => {
      const heard = { completed: 0, ended: false };
      service.lifecycleEnded$(tabId, frameId).subscribe({
        next: () => heard.completed++,
        complete: () => (heard.ended = true),
      });
      return heard;
    };

    beforeEach(async () => {
      jest.useFakeTimers();
      getWindowsSpy.mockResolvedValue(windows);
      service.init();
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
    });

    /** The browser delivers a tab's removal to every listener of it. */
    const removeTabInBrowser = async (tabId: number) => {
      jest
        .mocked(BrowserApi.addListener)
        .mock.calls.filter(([registered]) => registered === chrome.tabs.onRemoved)
        .forEach(([, listener]) =>
          (listener as (...args: unknown[]) => void)(tabId, {
            windowId: 100,
            isWindowClosing: false,
          }),
        );
      await jest.advanceTimersByTimeAsync(0);
    };

    it("emits once when the frame's tab is removed, and ends", async () => {
      const heard = listen(1, 0);

      await removeTabInBrowser(1);

      expect(heard).toEqual({ completed: 1, ended: true });
    });

    it("does not tell a listener that arrives later of an earlier completion", async () => {
      await removeTabInBrowser(1);

      expect(listen(1, 0)).toEqual({ completed: 0, ended: false });
    });

    it("completes nothing when a tab changes state, so a tab that leaves hot keeps its lifecycle", async () => {
      const left = listen(1, 0);
      const other = listen(2, 0);

      userSwitchesToTab(2);
      await jest.advanceTimersByTimeAsync(0);

      expect(left).toEqual({ completed: 0, ended: false });
      expect(other).toEqual({ completed: 0, ended: false });
    });

    it("completes nothing when a newer transition for a frame resolves", async () => {
      const heard = listen(1, 0);
      const resolved: string[] = [];
      const subscription = service.pageTransitionResolved$.subscribe((report) =>
        resolved.push(report.documentId),
      );

      service.reportPageTransition(tab, 0, "document-a");
      await jest.advanceTimersByTimeAsync(0);
      service.reportPageTransition(tab, 0, "document-b");
      await jest.advanceTimersByTimeAsync(0);

      expect(resolved).toEqual(["document-a", "document-b"]);
      expect(heard).toEqual({ completed: 0, ended: false });
      subscription.unsubscribe();
    });

    it("reaches a frame without an id when its tab is removed, and not when another frame is lost", async () => {
      const port = makePort(0);
      connectPort(port);
      const topFrame = listen(1, undefined);

      disconnectPort(port);
      expect(topFrame).toEqual({ completed: 0, ended: false });

      await removeTabInBrowser(1);
      expect(topFrame).toEqual({ completed: 1, ended: true });
    });

    it("emits when the frame is lost, and not for another frame", () => {
      const port = makePort(0);
      connectPort(port);
      const lost = listen(1, 0);
      const other = listen(1, 1);

      disconnectPort(port);

      expect(lost.completed).toBe(1);
      expect(other.completed).toBe(0);
    });

    it("emits for every frame of a tab that is removed", async () => {
      const main = listen(1, 0);
      const child = listen(1, 3);
      const elsewhere = listen(2, 0);

      await removeTabInBrowser(1);

      expect(main.completed).toBe(1);
      expect(child.completed).toBe(1);
      expect(elsewhere.completed).toBe(0);
    });

    it.each([
      ["locks", AuthenticationStatus.Locked],
      ["logs out", AuthenticationStatus.LoggedOut],
    ])("emits once, and ends, when the active account %s", async (_, status) => {
      const heard = listen(1, 0);

      authStatuses$.next({ [USER]: status });
      await jest.advanceTimersByTimeAsync(0);

      expect(heard).toEqual({ completed: 1, ended: true });
    });

    it("does not emit when an account that is not active locks", async () => {
      const OTHER = "user-2" as UserId;
      authStatuses$.next({
        [USER]: AuthenticationStatus.Unlocked,
        [OTHER]: AuthenticationStatus.Unlocked,
      });
      await jest.advanceTimersByTimeAsync(0);
      const heard = listen(1, 0);

      authStatuses$.next({
        [USER]: AuthenticationStatus.Unlocked,
        [OTHER]: AuthenticationStatus.Locked,
      });
      await jest.advanceTimersByTimeAsync(0);

      expect(heard).toEqual({ completed: 0, ended: false });
    });

    it("completes without emitting when the service is disposed", () => {
      const heard = listen(1, 0);

      service[Symbol.dispose]();

      expect(heard).toEqual({ completed: 0, ended: true });
    });
  });

  describe("lifecycleEnded$ at startup", () => {
    // The accounts' first observation replays login, switch and bootstrapped as the service starts.
    // None of it is a change, so a listener that was there for all of it hears nothing.
    it("does not emit for the accounts' first observation", async () => {
      jest.useFakeTimers();
      getWindowsSpy.mockResolvedValue([
        { id: 100, focused: true, tabs: [{ id: 1, active: true }] },
      ] as chrome.windows.Window[]);
      const heard = { completed: 0 };
      service.lifecycleEnded$(1, 0).subscribe(() => heard.completed++);

      service.init();
      await jest.advanceTimersByTimeAsync(SETTLE_MS);
      expect(heard.completed).toBe(0);

      // the stream was live throughout, so the first observation was heard and ignored
      authStatuses$.next({ [USER]: AuthenticationStatus.Locked });
      await jest.advanceTimersByTimeAsync(0);
      expect(heard.completed).toBe(1);
    });
  });

  describe("automated-login step-ready relay", () => {
    const url = "https://idp.example.test/login";
    let tab: chrome.tabs.Tab;
    let resolved: AutomatedLoginStepReady[];
    let subscription: Subscription;

    beforeEach(() => {
      service.init();
      tab = createChromeTabMock({ id: 1 });
      resolved = [];
      subscription = service.automatedLoginStepReady$.subscribe((fact) => resolved.push(fact));
    });

    afterEach(() => subscription?.unsubscribe());

    it("relays a reported step-ready fact, carrying the stamped workflow identity", async () => {
      service.reportAutomatedLoginStepReady(tab, 0, url, AutomationWorkflow.autoSubmitLogin);
      await flushPromises();

      expect(resolved).toEqual([
        { tab, tabId: 1, frameId: 0, frameUrl: url, workflow: AutomationWorkflow.autoSubmitLogin },
      ]);
    });

    it("drops a report without a tab id", async () => {
      const tabWithoutId = createChromeTabMock({ id: undefined });

      service.reportAutomatedLoginStepReady(
        tabWithoutId,
        0,
        url,
        AutomationWorkflow.autoSubmitLogin,
      );
      await flushPromises();

      expect(resolved).toEqual([]);
    });

    it("drops a report without a url", async () => {
      service.reportAutomatedLoginStepReady(tab, 0, undefined, AutomationWorkflow.autoSubmitLogin);
      await flushPromises();

      expect(resolved).toEqual([]);
    });
  });

  describe("auto-submit flow-complete relay", () => {
    const host = "idp.example.test";
    let resolved: AutoSubmitFlowComplete[];
    let subscription: Subscription;

    beforeEach(() => {
      service.init();
      resolved = [];
      subscription = service.autoSubmitFlowComplete$.subscribe((fact) => resolved.push(fact));
    });

    afterEach(() => subscription?.unsubscribe());

    it("relays a reported flow-complete fact", async () => {
      service.reportAutoSubmitFlowComplete(1, host);
      await flushPromises();

      expect(resolved).toEqual([{ tabId: 1, host }]);
    });

    it("drops a report without a tab id", async () => {
      service.reportAutoSubmitFlowComplete(undefined, host);
      await flushPromises();

      expect(resolved).toEqual([]);
    });

    it("drops a report without a host", async () => {
      service.reportAutoSubmitFlowComplete(1, "");
      await flushPromises();

      expect(resolved).toEqual([]);
    });
  });

  describe("auto-submit invalidated relay", () => {
    const host = "auto-submit.example.test";
    let resolved: AutoSubmitInvalidated[];
    let subscription: Subscription;

    beforeEach(() => {
      service.init();
      resolved = [];
      subscription = service.autoSubmitInvalidated$.subscribe((fact) => resolved.push(fact));
    });

    afterEach(() => subscription?.unsubscribe());

    it("relays a single-host invalidation as a 'host' fact carrying the host", async () => {
      service.reportAutoSubmitInvalidated(1, host);
      await flushPromises();

      expect(resolved).toEqual([{ kind: "host", tabId: 1, host }]);
    });

    it("relays a whole-flow invalidation as a 'flow' fact when the host is omitted", async () => {
      service.reportAutoSubmitInvalidated(1);
      await flushPromises();

      expect(resolved).toEqual([{ kind: "flow", tabId: 1 }]);
    });

    it("drops a report without a tab id", async () => {
      service.reportAutoSubmitInvalidated(undefined, host);
      await flushPromises();

      expect(resolved).toEqual([]);
    });
  });
});
