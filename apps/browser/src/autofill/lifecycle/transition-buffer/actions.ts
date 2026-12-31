import { TabEdgeCause, TabState } from "../enums";
import type { TabEdge } from "../types";

import { BufferAction } from "./enums";

// The questions the controller asks of each edge the machine reports. See `model.md`, "Semantics",
// and `lifecycle/design.md`, "Buffering transitions", for what the answers mean.

/** Whether `state` is a buffering state: a page transition reported in it is buffered. */
function isBufferingState(state: TabState): boolean {
  return (
    state === TabState.Cold ||
    state === TabState.WarmUp ||
    state === TabState.Warm ||
    state === TabState.CoolDown
  );
}

/**
 * Whether this edge drops the tab's waiting page transitions. A tab's seed is its creation, not a
 * change that leaves a state, so a transition buffered before the tab was known keeps waiting.
 *
 * A change into warm drops the waiting transitions. So does a change from warm into any state but
 * hot: what is buffered on a warm tab waits only for the user to return to its window.
 */
export function dropPageTransition({ from, to, cause }: TabEdge): boolean {
  if (cause === TabEdgeCause.Seed) {
    return false;
  }
  const fromWarmToNotHot = from === TabState.Warm && to !== TabState.Hot;
  return !isBufferingState(from) || to === TabState.Warm || fromWarmToNotHot;
}

/** Whether this edge ends the release of the tab's opportunities, so that they expire. */
export function endResolvedPageTransition({ from }: TabEdge): boolean {
  return from === TabState.Hot;
}

/** Whether a page transition reported after this edge is buffered. */
export function bufferPageTransition({ to }: TabEdge): boolean {
  return isBufferingState(to);
}

/** Whether this edge resolves the tab's waiting page transitions into opportunities. */
export function resolvePageTransition({ to }: TabEdge): boolean {
  return to === TabState.Hot;
}

/**
 * What to do with a page transition reported after `edge`. Pass `undefined` when the machine has
 * not reported one for the tab yet.
 */
export function reportBufferAction(edge: TabEdge | undefined): BufferAction {
  if (edge === undefined) {
    return BufferAction.Buffer;
  }
  if (resolvePageTransition(edge)) {
    return BufferAction.Resolve;
  }
  return bufferPageTransition(edge) ? BufferAction.Buffer : BufferAction.Drop;
}

/** What to do with the page transitions already waiting when `edge` arrives. */
export function edgeBufferAction(edge: TabEdge): BufferAction {
  if (dropPageTransition(edge)) {
    return BufferAction.Drop;
  }
  if (resolvePageTransition(edge)) {
    return edge.cause === TabEdgeCause.Command ? BufferAction.Drop : BufferAction.Resolve;
  }
  if (!bufferPageTransition(edge)) {
    return BufferAction.Drop;
  }
  return BufferAction.Buffer;
}
