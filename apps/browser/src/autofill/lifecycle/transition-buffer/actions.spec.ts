import { TabEdgeCause, TabState } from "../enums";
import type { TabEdge } from "../types";

import {
  bufferPageTransition,
  dropPageTransition,
  edgeBufferAction,
  reportBufferAction,
  resolvePageTransition,
} from "./actions";
import { BufferAction } from "./enums";

/**
 * An edge arriving at `to`. The predicates read an edge rather than a state, so a test has to name
 * one. A test that omits `from` is about `to` alone.
 */
const arrivingAt = (to: TabState, from: TabState = TabState.Frozen): TabEdge => ({
  from,
  to,
  cause: TabEdgeCause.Settle,
  focused: false,
});

/** An edge from `from` into hot. Only `from` decides whether such an edge drops what is waiting. */
const leaving = (from: TabState): TabEdge => arrivingAt(TabState.Hot, from);

describe("edge predicates", () => {
  describe("dropPageTransition", () => {
    // A change into hot drops what is waiting only when the state it leaves does not buffer: the
    // inverse of `bufferPageTransition`'s set, asked of the other end of the edge.
    const cases: Array<[TabState, boolean]> = [
      [TabState.Frozen, true],
      [TabState.Cold, false],
      [TabState.WarmUp, false],
      [TabState.Warm, false],
      [TabState.Hot, true],
      [TabState.CoolDown, false],
    ];
    it.each(cases)("leaving %s → %s", (from, expected) => {
      expect(dropPageTransition(leaving(from))).toBe(expected);
    });

    it("leaves a transition waiting when the tab is seeded, since a seed leaves no state", () => {
      const seed: TabEdge = {
        from: TabState.Frozen,
        to: TabState.Cold,
        cause: TabEdgeCause.Seed,
        focused: false,
      };

      expect(dropPageTransition(seed)).toBe(false);
    });

    it("reads the state left, not the one arrived at, when neither is warm", () => {
      expect(dropPageTransition(arrivingAt(TabState.Hot, TabState.Cold))).toBe(false);
      expect(dropPageTransition(arrivingAt(TabState.Cold, TabState.Hot))).toBe(true);
    });

    it.each([TabState.Cold, TabState.WarmUp, TabState.Hot, TabState.CoolDown])(
      "drops the waiting transitions at a change from %s into warm",
      (from) => {
        expect(dropPageTransition(arrivingAt(TabState.Warm, from))).toBe(true);
      },
    );

    it.each([TabState.Frozen, TabState.Cold])(
      "drops the waiting transitions at a change from warm into %s",
      (to) => {
        expect(dropPageTransition(arrivingAt(to, TabState.Warm))).toBe(true);
      },
    );
  });

  describe("bufferPageTransition", () => {
    // Cold and warm both wait for the user: cold to select the tab, warm to return to its window.
    const cases: Array<[TabState, boolean]> = [
      [TabState.Frozen, false],
      [TabState.Cold, true],
      [TabState.WarmUp, true],
      [TabState.Warm, true],
      [TabState.Hot, false],
      [TabState.CoolDown, true],
    ];
    it.each(cases)("arriving at %s → %s", (to, expected) => {
      expect(bufferPageTransition(arrivingAt(to))).toBe(expected);
    });
  });

  describe("resolvePageTransition", () => {
    const cases: Array<[TabState, boolean]> = [
      [TabState.Frozen, false],
      [TabState.Cold, false],
      [TabState.WarmUp, false],
      [TabState.Warm, false],
      [TabState.Hot, true],
      [TabState.CoolDown, false],
    ];
    it.each(cases)("arriving at %s → %s", (to, expected) => {
      expect(resolvePageTransition(arrivingAt(to))).toBe(expected);
    });
  });
});
describe("buffer actions", () => {
  describe("reportBufferAction — a transition reported after the tab's last edge", () => {
    const cases: Array<[TabState | undefined, BufferAction]> = [
      [undefined, BufferAction.Buffer], // no machine edge observed yet
      [TabState.Frozen, BufferAction.Drop],
      [TabState.Cold, BufferAction.Buffer],
      [TabState.WarmUp, BufferAction.Buffer],
      [TabState.Warm, BufferAction.Buffer], // waits for the user to return to the window
      [TabState.Hot, BufferAction.Resolve], // reported while hot resolves at once
      [TabState.CoolDown, BufferAction.Buffer],
    ];
    it.each(cases)("arriving at %s → %s", (to, expected) => {
      expect(reportBufferAction(to === undefined ? undefined : arrivingAt(to))).toBe(expected);
    });
  });

  describe("edgeBufferAction — a transition waiting when the edge arrives", () => {
    const settle = TabEdgeCause.Settle;
    const cases: Array<[string, TabState, TabState, TabEdgeCause, BufferAction]> = [
      // Leaving a state that does not buffer drops. Leaving Frozen is the case this rule exists for: a transition
      // reported before the machine classified the tab is kept, and the login edge is what settles
      // it — dropped, because it was reported while no account could have filled it.
      [
        "Frozen → Cold (login)",
        TabState.Frozen,
        TabState.Cold,
        TabEdgeCause.Login,
        BufferAction.Drop,
      ],
      // The same endpoints with the opposite outcome: a seed is the tab's creation, not a change
      // that leaves frozen, so a transition buffered before the tab was known keeps waiting.
      [
        "Frozen → Cold (seed)",
        TabState.Frozen,
        TabState.Cold,
        TabEdgeCause.Seed,
        BufferAction.Buffer,
      ],
      // The user returns to the window.
      ["Warm → Hot (focus)", TabState.Warm, TabState.Hot, TabEdgeCause.Focus, BufferAction.Resolve],
      [
        "Warm → Cold (deactivate)",
        TabState.Warm,
        TabState.Cold,
        TabEdgeCause.Deactivate,
        BufferAction.Drop,
      ],
      // Nothing normally waits on a hot tab. These rows pin the rule as total, so no sequence of
      // edges can carry a transition through a state that does not buffer.
      ["Hot → Warm (blur)", TabState.Hot, TabState.Warm, TabEdgeCause.Blur, BufferAction.Drop],
      [
        "Hot → CoolDown (deactivate)",
        TabState.Hot,
        TabState.CoolDown,
        TabEdgeCause.Deactivate,
        BufferAction.Drop,
      ],
      // A change into hot from a buffering state resolves.
      ["WarmUp → Hot (settle)", TabState.WarmUp, TabState.Hot, settle, BufferAction.Resolve],
      [
        "CoolDown → Hot (return)",
        TabState.CoolDown,
        TabState.Hot,
        TabEdgeCause.Activate,
        BufferAction.Resolve,
      ],
      // A command-driven hot entry consumes rather than resolves.
      [
        "WarmUp → Hot (command)",
        TabState.WarmUp,
        TabState.Hot,
        TabEdgeCause.Command,
        BufferAction.Drop,
      ],
      // An interaction-driven hot entry resolves, as the settle it cut short would have.
      [
        "WarmUp → Hot (interact)",
        TabState.WarmUp,
        TabState.Hot,
        TabEdgeCause.Interact,
        BufferAction.Resolve,
      ],
      // A change into a state that does not buffer drops — logout is dominant.
      [
        "Cold → Frozen (logout)",
        TabState.Cold,
        TabState.Frozen,
        TabEdgeCause.Logout,
        BufferAction.Drop,
      ],
      // A change into warm drops, although warm buffers what is reported afterwards.
      ["WarmUp → Warm (settle bg)", TabState.WarmUp, TabState.Warm, settle, BufferAction.Drop],
      [
        "CoolDown → Warm (return bg)",
        TabState.CoolDown,
        TabState.Warm,
        TabEdgeCause.Activate,
        BufferAction.Drop,
      ],
      // Buffering → buffering keeps waiting; cool-down → cold survives.
      [
        "Cold → WarmUp (activate)",
        TabState.Cold,
        TabState.WarmUp,
        TabEdgeCause.Activate,
        BufferAction.Buffer,
      ],
      [
        "WarmUp → Cold (deactivate)",
        TabState.WarmUp,
        TabState.Cold,
        TabEdgeCause.Deactivate,
        BufferAction.Buffer,
      ],
      [
        "CoolDown → Cold (elapse)",
        TabState.CoolDown,
        TabState.Cold,
        TabEdgeCause.CoolDownElapsed,
        BufferAction.Buffer,
      ],
    ];
    // `focused` is fixed because the action does not read it; the endpoints and the cause decide.
    it.each(cases)("%s", (_name, from, to, cause, expected) => {
      expect(edgeBufferAction({ from, to, cause, focused: false })).toBe(expected);
    });
  });
});
