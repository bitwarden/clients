import { EMPTY } from "rxjs";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";

import { AutofillLifecycleService } from "./abstractions/autofill-lifecycle.service";

/**
 * Foreground stand-in for the autofill lifecycle. The lifecycle is a
 * background-only responsibility — it owns the injected-script ports,
 * each frame's enabled set, and page-transition buffering, all of which live in the
 * service worker. The popup builds its own `AutofillService` but never drives
 * the injection paths that touch the lifecycle, so it binds this no-op rather
 * than a second, partially-live `DefaultAutofillLifecycleService`.
 *
 * These methods are safe to leave empty because the popup never invokes them:
 * the lifecycle members are reached only through `AutofillService`'s injection
 * paths (`injectAutofillScripts`, `reloadAutofillScripts`,
 * `loadAutofillScriptsOnInstall`), and every caller of those lives in the
 * background. Each method logs a warning if called, turning that invariant into
 * a runtime tripwire: a warning here means a popup-reachable code path now
 * drives the lifecycle and belongs on the real service in the background.
 */
export class NoopAutofillLifecycleService implements AutofillLifecycleService {
  constructor(private logService: LogService) {}

  // Inert streams, not tripwires: an unused observable is harmless, and the
  // popup never subscribes to them. Only the invoked methods below warn.
  readonly pageTransitionResolved$ = EMPTY;
  readonly automatedLoginStepReady$ = EMPTY;
  readonly autoSubmitFlowComplete$ = EMPTY;
  readonly autoSubmitInvalidated$ = EMPTY;
  readonly lifecycleEnded$ = () => EMPTY;
  readonly monitoring$ = () => EMPTY;

  init() {
    this.warnInvoked("init");
  }

  reportPageTransition() {
    this.warnInvoked("reportPageTransition");
  }

  reportCommand() {
    this.warnInvoked("reportCommand");
  }

  reportActivity() {
    this.warnInvoked("reportActivity");
  }

  reportAutomatedLoginStepReady() {
    this.warnInvoked("reportAutomatedLoginStepReady");
  }

  reportAutoSubmitFlowComplete() {
    this.warnInvoked("reportAutoSubmitFlowComplete");
  }

  reportAutoSubmitInvalidated() {
    this.warnInvoked("reportAutoSubmitInvalidated");
  }

  startMonitoringFrame(): Promise<void> {
    this.warnInvoked("startMonitoringFrame");
    return Promise.resolve();
  }

  scriptsReloading() {
    this.warnInvoked("scriptsReloading");
  }

  /**
   * Reports an unexpected foreground call. Only the method name is logged —
   * the `(tab, frameId)` arguments are withheld so a tab URL never reaches the
   * log.
   */
  private warnInvoked(method: string) {
    this.logService.warning(
      `NoopAutofillLifecycleService.${method} was invoked in the foreground. ` +
        "The autofill lifecycle runs only in the background service worker, so this call has no effect. " +
        "It likely belongs on the real service in the background.",
    );
  }
}
