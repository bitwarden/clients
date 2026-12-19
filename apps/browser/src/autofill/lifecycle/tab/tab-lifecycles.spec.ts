import { of } from "rxjs";

import { TabEdgeCause, TabState } from "../enums";
import type { TabEdge } from "../types";

import { TabEvent, TabSignalKind } from "./enums";
import { TabLifecycles } from "./tab-lifecycles";

const SETTLE_MS = 500;
const COOL_DOWN_MS = 15_000;

describe("TabLifecycles", () => {
  let lifecycles: TabLifecycles;
  let edges: Array<readonly [number, TabEdge]>;

  beforeEach(() => {
    jest.useFakeTimers();
    lifecycles = new TabLifecycles({ settleMs$: of(SETTLE_MS), coolDownMs$: of(COOL_DOWN_MS) });
    edges = [];
    lifecycles.tabLifecycleChanged$.subscribe((edge) => edges.push(edge));
  });

  afterEach(() => {
    lifecycles[Symbol.dispose]();
    jest.useRealTimers();
  });

  const activate = (tabId: number, signedIn: boolean) =>
    lifecycles.apply({
      kind: TabSignalKind.Tab,
      tabId,
      event: { kind: TabEvent.Activate, focused: true },
      signedIn,
    });

  it("starts the machine of a tab first heard of while signed in from cold", () => {
    activate(1, true);

    expect(edges.map(([, edge]) => [edge.from, edge.to, edge.cause])).toEqual([
      [TabState.Frozen, TabState.Cold, TabEdgeCause.Seed],
      [TabState.Cold, TabState.WarmUp, TabEdgeCause.Activate],
    ]);
  });

  it("starts the machine of a tab first heard of while signed out from frozen, so it ignores the activation", () => {
    activate(1, false);

    expect(edges).toEqual([]);
  });

  it("gives every tab that has a machine a login, and no tab that does not", () => {
    activate(1, false);
    lifecycles.apply({ kind: TabSignalKind.All, event: { kind: TabEvent.Login }, signedIn: true });

    expect(edges.map(([tabId, edge]) => [tabId, edge.to])).toEqual([[1, TabState.Cold]]);
  });

  it("ends a removed tab's machine, so its wait does not elapse", async () => {
    activate(1, true);
    lifecycles.apply({ kind: TabSignalKind.Removed, tabId: 1 });
    edges.length = 0;

    await jest.advanceTimersByTimeAsync(SETTLE_MS);

    expect(edges).toEqual([]);
  });

  describe("a frame injection", () => {
    const injected = (tabId: number, signedIn: boolean) =>
      lifecycles.apply({ kind: TabSignalKind.Injected, tabId, signedIn });

    it("makes a tab known while signed in by seeding it into cold", () => {
      injected(1, true);

      expect(edges).toEqual([
        [1, { from: TabState.Frozen, to: TabState.Cold, cause: TabEdgeCause.Seed, focused: false }],
      ]);
    });

    it("reports nothing while signed out, so the tab stays frozen", () => {
      injected(1, false);

      expect(edges).toEqual([]);
    });

    it("thaws a tab injected while signed out on login, with a login edge and no seed", () => {
      injected(1, false);

      lifecycles.apply({
        kind: TabSignalKind.All,
        event: { kind: TabEvent.Login },
        signedIn: true,
      });

      expect(edges.map(([, edge]) => [edge.from, edge.to, edge.cause])).toEqual([
        [TabState.Frozen, TabState.Cold, TabEdgeCause.Login],
      ]);
    });

    it("reports nothing for a tab that is already known", () => {
      activate(1, true);
      edges.length = 0;

      injected(1, true);

      expect(edges).toEqual([]);
    });

    it("gives the tab a machine that later events drive", () => {
      injected(1, true);
      edges.length = 0;

      activate(1, true);

      expect(edges.map(([, edge]) => [edge.from, edge.to])).toEqual([
        [TabState.Cold, TabState.WarmUp],
      ]);
    });
  });

  describe("an interaction", () => {
    it("settles a warming tab before the timer", () => {
      activate(1, true);
      edges.length = 0;

      lifecycles.interact(1);

      expect(edges.map(([, edge]) => [edge.from, edge.to, edge.cause])).toEqual([
        [TabState.WarmUp, TabState.Hot, TabEdgeCause.Interact],
      ]);
    });

    it("starts no machine for a tab that has none, so the tab's first event still seeds it", () => {
      lifecycles.interact(1);
      activate(1, true);

      expect(edges.map(([, edge]) => [edge.from, edge.to])).toEqual([
        [TabState.Frozen, TabState.Cold],
        [TabState.Cold, TabState.WarmUp],
      ]);
    });
  });

  it("lets a listener activate a tab from within its seed's delivery", () => {
    // `edges` subscribed in `beforeEach`, before this listener, so it hears the seed before the
    // activation the listener causes. A listener subscribed after this one would hear them reversed.
    lifecycles.tabLifecycleChanged$.subscribe(([tabId, edge]) => {
      if (edge.cause === TabEdgeCause.Seed) {
        activate(tabId, true);
      }
    });

    lifecycles.apply({ kind: TabSignalKind.Injected, tabId: 1, signedIn: true });

    expect(edges.map(([, edge]) => [edge.from, edge.to, edge.cause])).toEqual([
      [TabState.Frozen, TabState.Cold, TabEdgeCause.Seed],
      [TabState.Cold, TabState.WarmUp, TabEdgeCause.Activate],
    ]);
  });

  describe("a command", () => {
    it("makes a warming tab hot before it settles", async () => {
      activate(1, true);
      edges.length = 0;

      lifecycles.command(1);

      expect(edges.map(([, edge]) => [edge.from, edge.to, edge.cause])).toEqual([
        [TabState.WarmUp, TabState.Hot, TabEdgeCause.Command],
      ]);
    });

    it("starts no machine for a tab that has none, so a command for a closed tab leaves nothing", async () => {
      lifecycles.command(1);
      activate(1, true);

      expect(edges.map(([, edge]) => [edge.from, edge.to])).toEqual([
        [TabState.Frozen, TabState.Cold],
        [TabState.Cold, TabState.WarmUp],
      ]);
    });

    it("is ignored once the lifecycles are disposed", () => {
      activate(1, true);
      edges.length = 0;
      lifecycles[Symbol.dispose]();

      lifecycles.command(1);

      expect(edges).toEqual([]);
    });
  });

  it("ends every machine when disposed, and completes its streams", async () => {
    let completed = 0;
    lifecycles.tabLifecycleChanged$.subscribe({ complete: () => completed++ });
    lifecycles.tabRemoved$.subscribe({ complete: () => completed++ });
    activate(1, true);
    edges.length = 0;

    lifecycles[Symbol.dispose]();
    await jest.advanceTimersByTimeAsync(SETTLE_MS);

    expect(edges).toEqual([]);
    expect(completed).toBe(2);
  });

  it("ignores a signal after it is disposed", () => {
    lifecycles[Symbol.dispose]();

    activate(1, true);

    expect(edges).toEqual([]);
  });
});
