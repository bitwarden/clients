import { Observable } from "rxjs";

import type { ResolvedTransitionReport } from "../../lifecycle/transition-buffer";

/**
 * The scripted-automation workflows that report readiness through
 * {@link AutofillLifecycleService.reportAutomatedLoginStepReady}. Set by the validating background
 * (never by an injected frame), so an interpreter can trust the workflow identity. Auto-submit
 * login is the only workflow; the discriminant is the extension point for future automations.
 */
export const AutomationWorkflow = Object.freeze({
  autoSubmitLogin: "autoSubmitLogin",
} as const);

export type AutomationWorkflow = (typeof AutomationWorkflow)[keyof typeof AutomationWorkflow];

/**
 * A background-validated automated-login workflow frame reporting readiness for its next
 * fill-and-submit step. Distinct from a raw page transition: it asserts an automation is
 * *progressing*, and carries the workflow identity (stamped by the validating background, never by
 * the frame). See `lifecycle/design.md`.
 */
export type AutomatedLoginStepReady = Readonly<{
  tab: chrome.tabs.Tab;
  tabId: number;
  frameId: number | undefined;
  frameUrl: string;
  workflow: AutomationWorkflow;
}>;

/**
 * A policy-gated auto-submit login workflow reporting that its multi-step
 * fill-and-submit sequence has finished.
 */
export type AutoSubmitFlowComplete = Readonly<{
  tabId: number;
  host: string;
}>;

/**
 * The authoritative fact that an auto-submit target has been retired from the
 * active workflow by *invalidation*.
 *
 * `kind` discriminates the two retirements the workflow makes:
 * - `"host"`: a single host left the active set; the workflow's other hosts remain.
 * - `"flow"`: the whole workflow was torn down at once, retiring every host.
 *
 * A *completed* flow also retires its host, but reports that through
 * {@link AutoSubmitFlowComplete} instead — the two events are distinct.
 */
export type AutoSubmitInvalidated =
  | Readonly<{ kind: "host"; tabId: number; host: string }>
  | Readonly<{ kind: "flow"; tabId: number }>;

/**
 * A page transition that the buffer resolved into a fill opportunity (see `lifecycle/design.md`).
 * It identifies the reporting document and carries none of its content, and it carries the token
 * that is cancelled when the transition expires.
 *
 * Resolution does not check that the document is still live, or that the account that reported it
 * is the active account. The consumer checks both before it acts.
 */
export type PageTransitionResolved = ResolvedTransitionReport;

/**
 * Owns the autofill monitoring lifecycle in the extension. Tracks which injected frames are live,
 * commanding them to start and stop monitoring as their tabs' lifecycles change, and buffering
 * page-transition reports until their tab is hot. See `lifecycle/design.md` for the full design.
 */
export abstract class AutofillLifecycleService {
  /**
   * Starts the service. Call it once, when the background starts.
   */
  abstract init: () => void;
  /**
   * Records a page transition reported by a page-lifecycle monitor. The transition is buffered
   * until its tab is hot, at which point `pageTransitionResolved$` emits it, unless it is dropped
   * first. See `lifecycle/design.md`, "Buffering transitions".
   *
   * `frameId` and `documentId` should be browser-supplied values. A transition that supplies no tab
   * or no document id cannot be validated later, and is dropped.
   */
  abstract reportPageTransition: (
    tab: chrome.tabs.Tab,
    frameId: number | undefined,
    documentId: string | undefined,
  ) => void;
  /**
   * Emits each page transition that resolved into a fill opportunity.
   */
  abstract pageTransitionResolved$: Observable<PageTransitionResolved>;
  /**
   * Emits once, and then ends, when the lifecycle of this frame ends: its tab is removed, the frame
   * is lost, or the active account locks, logs out, or changes. The top frame has no frame id. See
   * `lifecycle/completion/model.md`.
   *
   * The stream is not replayed. It reports completions that occur after it is subscribed, so
   * subscribe when the work that depends on the frame begins. The stream ends without emitting when
   * the service is disposed.
   */
  abstract lifecycleEnded$: (tabId: number, frameId: number | undefined) => Observable<void>;
  /**
   * Reports that the user, or a policy, has instructed a fill of the tab. Only the autofill
   * orchestrator calls it.
   */
  abstract reportCommand: (tab: chrome.tabs.Tab) => void;
  /**
   * Records that a background-validated automated-login workflow frame is ready for its next
   * fill-and-submit step. The caller is responsible for the workflow's policy validation
   * before reporting.
   *
   * `url` and `frameId` should report browser-supplied values. They are carried
   * through to downstream automated logins. Reports that fail to supply a tab
   * and URL are dropped.
   *
   * `workflow` must not be derived from a frame-controlled message body.
   */
  abstract reportAutomatedLoginStepReady: (
    tab: chrome.tabs.Tab,
    frameId: number | undefined,
    url: string | undefined,
    workflow: AutomationWorkflow,
  ) => void;
  /**
   * Emits each automated-login step-ready fact for a consumer (the orchestrator) to interpret.
   */
  abstract automatedLoginStepReady$: Observable<AutomatedLoginStepReady>;
  /**
   * Records that a policy-gated auto-submit login workflow has completed its
   * multi-step fill-and-submit sequence. The caller is responsible for the
   * workflow's policy validation before reporting.
   *
   * `tabId` and `host` should report browser-supplied values. Reports that fail
   * to supply either are dropped, so a downstream signal always carries a
   * definite tab and host.
   */
  abstract reportAutoSubmitFlowComplete: (
    tabId: number | undefined,
    host: string | undefined,
  ) => void;
  /**
   * Emits each auto-submit flow-complete fact for the lifecycle state machine to interpret.
   */
  abstract autoSubmitFlowComplete$: Observable<AutoSubmitFlowComplete>;
  /**
   * Records that an auto-submit target has been retired from the active workflow.
   * The single authoritative entry point for every internal invalidation path in
   * the validating background. The caller is responsible for the workflow's policy
   * validation before reporting.
   *
   * `tabId` should report a browser-supplied value; a report without one is
   * dropped, so a downstream signal always carries a definite tab. Pass the removed
   * `host` to invalidate a single host (`kind: "host"`); omit it to invalidate the
   * whole flow (`kind: "flow"`).
   */
  abstract reportAutoSubmitInvalidated: (tabId: number | undefined, host?: string) => void;
  /**
   * Emits each auto-submit invalidation fact for the lifecycle state machine to interpret.
   */
  abstract autoSubmitInvalidated$: Observable<AutoSubmitInvalidated>;
  /**
   * Reports that a frame's scripts have finished injecting. If the frame's tab is in a monitoring
   * state, the frame starts now. Otherwise it starts when the tab enters one. A frame in a removed
   * tab is ignored. Call it once for each injection.
   */
  abstract startMonitoringFrame: (tab: chrome.tabs.Tab, frameId: number) => Promise<void>;
  /**
   * Whether the tab is in a monitoring state: its current value when subscribed, then each
   * change. `true` does not mean that any of the tab's frames has started monitoring. A removed tab
   * is not in a monitoring state. The stream does not end when the tab is removed; it ends when the
   * service is disposed.
   */
  abstract monitoring$: (tabId: number) => Observable<boolean>;
  /**
   * Reports that the autofill scripts are about to be injected into every frame anew. The scripts
   * in place are replaced, so the service forgets every frame and disconnects every port. It sends
   * no stop command. A frame injected afterwards starts if its tab is in a monitoring state. Call
   * it before re-injecting the scripts into open tabs.
   */
  abstract scriptsReloading: () => void;
}
