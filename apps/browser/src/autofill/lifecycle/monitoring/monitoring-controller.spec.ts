import { mock } from "jest-mock-extended";
import { filter, Subject, switchMap, take } from "rxjs";

import { Sensor } from "../../content/monitoring/enums";
import { createChromeTabMock } from "../../spec/autofill-mocks";
import { TabEdgeCause, TabState } from "../enums";
import type { TabEdge } from "../types";

import { MonitoringController } from "./monitoring-controller";
import type { FrameCommand, FrameLost } from "./types";

const edge = (from: TabState, to: TabState): TabEdge => ({
  from,
  to,
  cause: TabEdgeCause.Settle,
  focused: true,
});
const activates = edge(TabState.Cold, TabState.WarmUp);
const settles = edge(TabState.WarmUp, TabState.Hot);
const leaves = edge(TabState.CoolDown, TabState.Cold);

/** Enabled sets are compared as sets: a frame does not depend on the order they list sensors in. */
const sensors = (...named: Sensor[]): ReadonlySet<Sensor> => new Set(named);
const FILL = sensors(Sensor.FillTargeting);
const NONE = sensors();

const tab1 = createChromeTabMock({ id: 1 });
const tab2 = createChromeTabMock({ id: 2 });

const portFor = (tab: chrome.tabs.Tab, frameId: number | undefined) =>
  mock<chrome.runtime.Port>({ sender: { tab, frameId } });

describe("MonitoringController", () => {
  let controller: MonitoringController;
  let tabChanged$: Subject<readonly [number, TabEdge]>;
  let tabRemoved$: Subject<number>;
  let frameInjected$: Subject<{ tab: chrome.tabs.Tab; frameId: number | undefined }>;
  let portConnected$: Subject<chrome.runtime.Port>;
  let portDisconnected$: Subject<chrome.runtime.Port>;
  let scriptsReloading$: Subject<void>;
  let navigationEnabled$: Subject<boolean>;
  let errors: unknown[];
  let commands: Array<
    [tabId: number | undefined, frameId: number | undefined, ReadonlySet<Sensor>]
  >;
  let lost: FrameLost[];

  /** Injects a frame, and forgets the enabled set an injection always sends. */
  const known = (tab: chrome.tabs.Tab, frameId: number | undefined) => {
    frameInjected$.next({ tab, frameId });
    commands.length = 0;
  };

  beforeEach(() => {
    tabChanged$ = new Subject();
    tabRemoved$ = new Subject();
    frameInjected$ = new Subject();
    portConnected$ = new Subject();
    portDisconnected$ = new Subject();
    scriptsReloading$ = new Subject();
    navigationEnabled$ = new Subject();
    errors = [];
    controller = new MonitoringController(
      {
        tabLifecycleChanged$: tabChanged$,
        tabRemoved$,
        frameInjected$,
        portConnected$,
        portDisconnected$: (port) => portDisconnected$.pipe(filter((p) => p === port)),
        scriptsReloading$,
        navigationEnabled$,
      },
      (error) => errors.push(error),
      () => {},
    );
    commands = [];
    lost = [];
    controller.commands$.subscribe(({ tab, frameId, sensors }: FrameCommand) =>
      commands.push([tab.id, frameId, new Set(sensors)]),
    );
    controller.frameLost$.subscribe((frame) => lost.push(frame));
  });

  afterEach(() => controller[Symbol.dispose]());

  describe("enabled sets", () => {
    const entering = (state: TabState) =>
      edge(state === TabState.Cold ? TabState.Frozen : TabState.Cold, state);

    it.each<[TabState, boolean, Sensor[]]>([
      [TabState.Frozen, false, []],
      [TabState.Frozen, true, []],
      [TabState.Cold, false, []],
      [TabState.Cold, true, [Sensor.Navigation]],
      [TabState.WarmUp, false, [Sensor.Activity]],
      [TabState.WarmUp, true, [Sensor.Activity, Sensor.Navigation]],
      [TabState.Warm, false, [Sensor.FillTargeting]],
      [TabState.Warm, true, [Sensor.FillTargeting, Sensor.Navigation]],
      [TabState.Hot, false, [Sensor.FillTargeting]],
      [TabState.Hot, true, [Sensor.FillTargeting, Sensor.Navigation]],
      [TabState.CoolDown, false, [Sensor.FillTargeting]],
      [TabState.CoolDown, true, [Sensor.FillTargeting, Sensor.Navigation]],
    ])(
      "sends a frame injected into a tab that entered %s, navigation enabled: %s, %j",
      (state, navigation, expected) => {
        navigationEnabled$.next(navigation);
        tabChanged$.next([1, entering(state)]);

        frameInjected$.next({ tab: tab1, frameId: 0 });

        expect(commands).toEqual([[1, 0, sensors(...expected)]]);
      },
    );

    it("sends a known frame its tab's new set when the tab takes an edge", () => {
      navigationEnabled$.next(true);
      known(tab1, 0);

      tabChanged$.next([1, entering(TabState.WarmUp)]);

      expect(commands).toEqual([[1, 0, sensors(Sensor.Activity, Sensor.Navigation)]]);
    });

    it("sends a frame of a tab that has taken no edge an empty set, as monitoring is not running there", () => {
      navigationEnabled$.next(true);

      frameInjected$.next({ tab: tab1, frameId: 0 });

      expect(commands).toEqual([[1, 0, NONE]]);
    });
  });

  describe("a tab's enabled set changes", () => {
    it("sends each frame of the tab the new set, and no frame of another tab", () => {
      known(tab1, 0);
      known(tab1, 5);
      known(tab2, 0);

      tabChanged$.next([1, settles]);

      expect(commands).toEqual([
        [1, 0, FILL],
        [1, 5, FILL],
      ]);
    });

    it("sends a frame that is known only by its port", () => {
      portConnected$.next(portFor(tab1, 0));

      tabChanged$.next([1, settles]);

      expect(commands).toEqual([[1, 0, FILL]]);
    });

    it("sends a frame once, though it holds two ports", () => {
      portConnected$.next(portFor(tab1, 0));
      portConnected$.next(portFor(tab1, 0));

      tabChanged$.next([1, settles]);

      expect(commands).toEqual([[1, 0, FILL]]);
    });

    it("sends activity while the tab warms up, then fill targeting when it settles", () => {
      known(tab1, 0);

      tabChanged$.next([1, activates]);
      tabChanged$.next([1, settles]);

      expect(commands).toEqual([
        [1, 0, sensors(Sensor.Activity)],
        [1, 0, FILL],
      ]);
    });

    it("says nothing for an edge that leaves the set as it was", () => {
      known(tab1, 0);
      tabChanged$.next([1, settles]);
      commands.length = 0;

      tabChanged$.next([1, edge(TabState.Hot, TabState.CoolDown)]);
      tabChanged$.next([1, edge(TabState.CoolDown, TabState.Hot)]);

      expect(commands).toEqual([]);
    });

    it("empties the set of each frame that was sent one", () => {
      known(tab1, 0);
      known(tab1, 5);
      tabChanged$.next([1, settles]);
      commands.length = 0;

      tabChanged$.next([1, leaves]);

      expect(commands).toEqual([
        [1, 0, NONE],
        [1, 5, NONE],
      ]);
    });

    it("does not send an empty set to a frame that was never sent one", () => {
      portConnected$.next(portFor(tab1, 0));

      tabChanged$.next([1, edge(TabState.Warm, TabState.Cold)]);

      expect(commands).toEqual([]);
    });
  });

  describe("whether navigation is enabled changes", () => {
    beforeEach(() => {
      known(tab1, 0);
      known(tab2, 0);
      tabChanged$.next([1, settles]);
      tabChanged$.next([2, edge(TabState.Frozen, TabState.Cold)]);
      commands.length = 0;
    });

    it("sends every frame its tab's new set", () => {
      navigationEnabled$.next(true);

      expect(commands).toEqual([
        [1, 0, sensors(Sensor.FillTargeting, Sensor.Navigation)],
        [2, 0, sensors(Sensor.Navigation)],
      ]);
    });

    it("sends only the frames whose set changes", () => {
      tabChanged$.next([2, edge(TabState.Cold, TabState.Frozen)]);
      commands.length = 0;

      navigationEnabled$.next(true);

      expect(commands).toEqual([[1, 0, sensors(Sensor.FillTargeting, Sensor.Navigation)]]);
    });

    it("sends nothing when it is told the value it already has", () => {
      navigationEnabled$.next(false);

      expect(commands).toEqual([]);
    });
  });

  describe("a frame is injected", () => {
    it("is sent its tab's set, even when it is empty", () => {
      frameInjected$.next({ tab: tab1, frameId: 0 });

      expect(commands).toEqual([[1, 0, NONE]]);
      expect(controller.frameSensors(1, 0)).toEqual(NONE);
    });

    it("is sent its tab's set after the tab changed, so the order of the two does not matter", () => {
      tabChanged$.next([1, settles]);

      frameInjected$.next({ tab: tab1, frameId: 0 });

      expect(commands).toEqual([[1, 0, FILL]]);
    });

    it("is sent its set again when it is injected again, as a new document is", () => {
      tabChanged$.next([1, settles]);
      frameInjected$.next({ tab: tab1, frameId: 0 });

      frameInjected$.next({ tab: tab1, frameId: 0 });

      expect(commands).toEqual([
        [1, 0, FILL],
        [1, 0, FILL],
      ]);
    });

    it("is sent an empty set after its tab's cool-down ended in cold", () => {
      tabChanged$.next([1, settles]);
      tabChanged$.next([1, leaves]);

      frameInjected$.next({ tab: tab1, frameId: 0 });

      expect(commands).toEqual([[1, 0, NONE]]);
    });
  });

  describe("frameSensors", () => {
    it("is the set the frame was last sent", () => {
      known(tab1, 0);

      tabChanged$.next([1, settles]);

      expect(controller.frameSensors(1, 0)).toEqual(FILL);
    });

    it("is empty again once the frame is sent an empty set", () => {
      known(tab1, 0);
      tabChanged$.next([1, settles]);

      tabChanged$.next([1, leaves]);

      expect(controller.frameSensors(1, 0)).toEqual(NONE);
    });

    it("is empty for an unknown frame", () => {
      tabChanged$.next([1, settles]);

      expect(controller.frameSensors(1, 0)).toEqual(NONE);
    });

    it("keeps frames apart, a frame with no id from frame 0", () => {
      known(tab1, 0);
      known(tab1, undefined);
      tabChanged$.next([1, settles]);
      portConnected$.next(portFor(tab1, 0));

      portDisconnected$.next(portFor(tab1, 0));

      expect(controller.frameSensors(1, undefined)).toEqual(FILL);
    });

    it("is already updated when a command is heard", () => {
      known(tab1, 0);
      const heard: ReadonlySet<Sensor>[] = [];
      controller.commands$.subscribe(() => heard.push(controller.frameSensors(1, 0)));

      tabChanged$.next([1, settles]);

      expect(heard).toEqual([FILL]);
    });
  });

  describe("tabSensors$", () => {
    const sensorsOf = (tabId: number) => {
      const values: ReadonlySet<Sensor>[] = [];
      const subscription = controller.tabSensors$(tabId).subscribe((value) => values.push(value));
      return { values, subscription };
    };

    it("emits the tab's current set when subscribed, then each change", () => {
      tabChanged$.next([1, settles]);
      const { values } = sensorsOf(1);

      tabChanged$.next([1, leaves]);
      tabChanged$.next([1, activates]);

      expect(values).toEqual([FILL, NONE, sensors(Sensor.Activity)]);
    });

    it("follows the tab's state, not its frames, so a tab with no frame has its set", () => {
      const { values } = sensorsOf(1);

      tabChanged$.next([1, settles]);

      expect(values).toEqual([NONE, FILL]);
    });

    it("follows whether navigation is enabled", () => {
      tabChanged$.next([1, edge(TabState.Frozen, TabState.Cold)]);
      const { values } = sensorsOf(1);

      navigationEnabled$.next(true);
      navigationEnabled$.next(false);

      expect(values).toEqual([NONE, sensors(Sensor.Navigation), NONE]);
    });

    it("is empty for a tab that has taken no edge, even while navigation is enabled", () => {
      const { values } = sensorsOf(1);

      navigationEnabled$.next(true);

      expect(values).toEqual([NONE]);
    });

    it.each<[string, readonly [number, TabEdge]]>([
      ["an edge that leaves the set as it was", [1, edge(TabState.Hot, TabState.CoolDown)]],
      ["another tab's edge", [2, settles]],
    ])("emits nothing for %s", (_, change) => {
      tabChanged$.next([1, settles]);
      const { values } = sensorsOf(1);

      tabChanged$.next(change);

      expect(values).toEqual([FILL]);
    });

    it("emits nothing when a tab whose set was empty is removed", () => {
      const { values } = sensorsOf(1);

      tabRemoved$.next(1);

      expect(values).toEqual([NONE]);
    });

    it("emits an empty set to a subscriber of a tab that was removed", () => {
      tabChanged$.next([1, settles]);
      tabRemoved$.next(1);

      expect(sensorsOf(1).values).toEqual([NONE]);
    });

    it("emits an empty set when the tab is removed, and does not complete", () => {
      tabChanged$.next([1, settles]);
      let completed = false;
      const values: ReadonlySet<Sensor>[] = [];
      controller.tabSensors$(1).subscribe({
        next: (value) => values.push(value),
        complete: () => (completed = true),
      });

      tabRemoved$.next(1);

      expect(values).toEqual([FILL, NONE]);
      expect(completed).toBe(false);
    });

    it("is already updated when a frame's command is heard", () => {
      known(tab1, 0);
      const seen: ReadonlySet<Sensor>[] = [];
      controller.commands$
        .pipe(switchMap(() => controller.tabSensors$(1).pipe(take(1))))
        .subscribe((value) => seen.push(value));

      tabChanged$.next([1, settles]);

      expect(seen).toEqual([FILL]);
    });

    it("completes when the controller is disposed", () => {
      let completed = false;
      controller.tabSensors$(1).subscribe({ complete: () => (completed = true) });

      controller[Symbol.dispose]();

      expect(completed).toBe(true);
    });
  });

  describe("a port disconnects", () => {
    it("loses the frame with its last port, and not before", () => {
      const first = portFor(tab1, 0);
      const second = portFor(tab1, 0);
      portConnected$.next(first);
      portConnected$.next(second);

      portDisconnected$.next(first);
      expect(lost).toEqual([]);

      portDisconnected$.next(second);
      expect(lost).toEqual([{ tabId: 1, frameId: 0 }]);
    });

    it("does not send the lost frame its tab's set", () => {
      const port = portFor(tab1, 0);
      portConnected$.next(port);
      portDisconnected$.next(port);

      tabChanged$.next([1, settles]);

      expect(commands).toEqual([]);
    });

    it("keeps a frame that was injected and never held a port", () => {
      known(tab1, 0);
      portDisconnected$.next(portFor(tab1, 0));

      expect(lost).toEqual([]);
    });

    it("ignores a port that reports no tab", () => {
      const port = mock<chrome.runtime.Port>({ sender: {} });
      portConnected$.next(port);

      portDisconnected$.next(port);

      expect(lost).toEqual([]);
    });
  });

  describe("a frame's document is replaced", () => {
    beforeEach(() => {
      const oldDocument = portFor(tab1, 0);
      portConnected$.next(oldDocument);
      tabChanged$.next([1, settles]);
      frameInjected$.next({ tab: tab1, frameId: 0 });
      portDisconnected$.next(oldDocument);
      commands.length = 0;
    });

    it("sends the new document its set when it connects after the old one's last port left", () => {
      portConnected$.next(portFor(tab1, 0));

      expect(commands).toEqual([[1, 0, FILL]]);
      expect(controller.frameSensors(1, 0)).toEqual(FILL);
    });

    it("empties the new document's set when its tab's cool-down ends in cold", () => {
      portConnected$.next(portFor(tab1, 0));
      commands.length = 0;

      tabChanged$.next([1, leaves]);

      expect(commands).toEqual([[1, 0, NONE]]);
    });
  });

  describe("a port connects", () => {
    it("sends a frame known only by its port its tab's set", () => {
      tabChanged$.next([1, settles]);

      portConnected$.next(portFor(tab1, 0));

      expect(commands).toEqual([[1, 0, FILL]]);
    });

    it("sends nothing to a frame already sent its tab's set", () => {
      tabChanged$.next([1, settles]);
      known(tab1, 0);

      portConnected$.next(portFor(tab1, 0));

      expect(commands).toEqual([]);
    });
  });

  describe("a tab is removed", () => {
    it("knows no frame injected or connected afterwards, so a late injection leaves nothing", () => {
      tabChanged$.next([1, settles]);
      tabRemoved$.next(1);

      frameInjected$.next({ tab: tab1, frameId: 0 });
      portConnected$.next(portFor(tab1, 5));

      expect(commands).toEqual([]);
      expect(controller.frames()).toEqual([]);
    });

    it("is applied after the change that caused it, so every frame the change reaches is sent its set first", () => {
      known(tab1, 0);
      known(tab1, 5);
      controller.commands$.subscribe(({ frameId }) => {
        if (frameId === 0) {
          tabRemoved$.next(1);
        }
      });

      tabChanged$.next([1, settles]);

      expect(commands).toEqual([
        [1, 0, FILL],
        [1, 5, FILL],
      ]);
      expect(lost).toEqual([
        { tabId: 1, frameId: 0 },
        { tabId: 1, frameId: 5 },
      ]);
      expect(controller.frames()).toEqual([]);
    });

    it("loses its frames and no others, and the tab's changes send nothing", () => {
      known(tab1, 0);
      known(tab1, 5);
      known(tab2, 0);

      tabRemoved$.next(1);
      tabChanged$.next([1, settles]);

      expect(lost).toEqual([
        { tabId: 1, frameId: 0 },
        { tabId: 1, frameId: 5 },
      ]);
      expect(controller.frames().map(({ tab }) => tab.id)).toEqual([2]);
      expect(commands).toEqual([]);
    });
  });

  describe("the scripts begin reloading", () => {
    it("forgets every frame and disconnects the ports, and reports no loss, as the frames still exist", () => {
      const first = portFor(tab1, 0);
      const second = portFor(tab2, 0);
      portConnected$.next(first);
      portConnected$.next(second);

      scriptsReloading$.next();

      expect(first.disconnect).toHaveBeenCalled();
      expect(second.disconnect).toHaveBeenCalled();
      expect(lost).toEqual([]);
      expect(controller.frames()).toEqual([]);
    });

    it("keeps each tab's eligible sensors, so a frame injected afterwards is sent its tab's set", () => {
      tabChanged$.next([1, settles]);
      frameInjected$.next({ tab: tab1, frameId: 0 });
      scriptsReloading$.next();
      commands.length = 0;

      frameInjected$.next({ tab: tab1, frameId: 0 });

      expect(commands).toEqual([[1, 0, FILL]]);
    });
  });

  describe("a port", () => {
    it("is not heard to disconnect once the scripts begin reloading, so its listener is released", () => {
      const port = portFor(tab1, 0);
      portConnected$.next(port);
      scriptsReloading$.next();
      frameInjected$.next({ tab: tab1, frameId: 0 });

      portDisconnected$.next(port);

      expect(lost).toEqual([]);
      expect(controller.frames().map(({ tab }) => tab.id)).toEqual([1]);
    });

    it("is heard to disconnect once, in the order it arrived", () => {
      const port = portFor(tab1, 0);
      portConnected$.next(port);

      portDisconnected$.next(port);
      portConnected$.next(portFor(tab1, 0));
      portDisconnected$.next(port);

      expect(lost).toEqual([{ tabId: 1, frameId: 0 }]);
      expect(controller.frames()).toHaveLength(1);
    });
  });

  it("holds the frames as they were when a source fails, reports the failure, and reads no further events", () => {
    const failingRemoved$ = new Subject<number>();
    const injected$ = new Subject<{ tab: chrome.tabs.Tab; frameId: number | undefined }>();
    const changed$ = new Subject<readonly [number, TabEdge]>();
    const failing = new MonitoringController(
      {
        tabLifecycleChanged$: changed$,
        tabRemoved$: failingRemoved$,
        frameInjected$: injected$,
        portConnected$: new Subject<never>(),
        portDisconnected$: () => new Subject<never>(),
        scriptsReloading$: new Subject<never>(),
        navigationEnabled$: new Subject<never>(),
      },
      (error) => errors.push(error),
      () => {},
    );
    changed$.next([1, settles]);
    injected$.next({ tab: tab1, frameId: 0 });

    failingRemoved$.error(new Error("browser"));
    injected$.next({ tab: tab2, frameId: 0 });
    changed$.next([1, leaves]);

    expect(errors).toEqual([new Error("browser")]);
    expect(failing.frames()).toEqual([{ tab: tab1, frameId: 0 }]);
    expect(failing.frameSensors(1, 0)).toEqual(FILL);
    failing[Symbol.dispose]();
  });

  describe("an event caused by applying another", () => {
    it("is applied after the event that caused it, so one tab's frames are sent their sets together", () => {
      known(tab1, 0);
      known(tab1, 5);
      // the first frame's command causes a frame to be injected
      let injected = false;
      controller.commands$.subscribe(({ frameId }) => {
        if (frameId === 0 && !injected) {
          injected = true;
          frameInjected$.next({ tab: tab1, frameId: 9 });
        }
      });

      tabChanged$.next([1, settles]);

      expect(commands).toEqual([
        [1, 0, FILL],
        [1, 5, FILL],
        [1, 9, FILL],
      ]);
    });
  });

  it("reports nothing once disposed", () => {
    known(tab1, 0);
    controller[Symbol.dispose]();

    tabChanged$.next([1, settles]);

    expect(commands).toEqual([]);
  });
});
