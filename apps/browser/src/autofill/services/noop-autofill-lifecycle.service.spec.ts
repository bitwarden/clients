import { mock } from "jest-mock-extended";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";

import { createChromeTabMock } from "../spec/autofill-mocks";

import {
  AutofillLifecycleService,
  AutomationWorkflow,
} from "./abstractions/autofill-lifecycle.service";
import { NoopAutofillLifecycleService } from "./noop-autofill-lifecycle.service";

describe("NoopAutofillLifecycleService", () => {
  const logService = mock<LogService>();
  // Typed as the abstraction — the popup consumes it through that token, and
  // the abstraction's signatures carry the (tab, frameId) arguments the no-op
  // ignores.
  let service: AutofillLifecycleService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new NoopAutofillLifecycleService(logService);
  });

  // The lifecycle runs only in the background; reaching any member from the
  // foreground is a bug. Each call must announce itself rather than silently
  // doing nothing, and must name the member so the offending path is findable.
  it.each([
    ["init", () => service.init()],
    [
      "reportPageTransition",
      () => service.reportPageTransition(createChromeTabMock(), 0, "https://example.test"),
    ],
    [
      "reportAutomatedLoginStepReady",
      () =>
        service.reportAutomatedLoginStepReady(
          createChromeTabMock(),
          0,
          "https://example.test",
          AutomationWorkflow.autoSubmitLogin,
        ),
    ],
    ["reportAutoSubmitFlowComplete", () => service.reportAutoSubmitFlowComplete(1, "example.test")],
    ["reportAutoSubmitInvalidated", () => service.reportAutoSubmitInvalidated(1, "example.test")],
    ["startMonitoringFrame", () => service.startMonitoringFrame(createChromeTabMock(), 0, true)],
    ["scriptsReloading", () => service.scriptsReloading()],
    ["reportCommand", () => service.reportCommand(createChromeTabMock())],
  ])("warns when %s is invoked", async (method, invoke) => {
    await invoke();

    expect(logService.warning).toHaveBeenCalledTimes(1);
    expect(logService.warning).toHaveBeenCalledWith(
      expect.stringContaining(`NoopAutofillLifecycleService.${method}`),
    );
  });

  // The observable members are inert, not tripwires: they must be valid, empty
  // streams that emit nothing and never warn, since the popup binds them but is
  // free to subscribe.
  it("exposes inert streams that emit nothing and do not warn", () => {
    const emissions: unknown[] = [];
    let pageTransitionCompleted = false;
    let stepReadyCompleted = false;
    let flowCompleteCompleted = false;
    let invalidatedCompleted = false;
    let monitoringCompleted = false;
    let lifecycleEndedStreamEnded = false;

    service.pageTransitionResolved$.subscribe({
      next: (value) => emissions.push(value),
      complete: () => (pageTransitionCompleted = true),
    });
    service.automatedLoginStepReady$.subscribe({
      next: (value) => emissions.push(value),
      complete: () => (stepReadyCompleted = true),
    });
    service.autoSubmitFlowComplete$.subscribe({
      next: (value) => emissions.push(value),
      complete: () => (flowCompleteCompleted = true),
    });
    service.autoSubmitInvalidated$.subscribe({
      next: (value) => emissions.push(value),
      complete: () => (invalidatedCompleted = true),
    });
    service.monitoring$(1).subscribe({
      next: (value) => emissions.push(value),
      complete: () => (monitoringCompleted = true),
    });
    service.lifecycleEnded$(1, 0).subscribe({
      next: (value) => emissions.push(value),
      complete: () => (lifecycleEndedStreamEnded = true),
    });

    expect(emissions).toEqual([]);
    expect(pageTransitionCompleted).toBe(true);
    expect(stepReadyCompleted).toBe(true);
    expect(flowCompleteCompleted).toBe(true);
    expect(invalidatedCompleted).toBe(true);
    expect(monitoringCompleted).toBe(true);
    expect(lifecycleEndedStreamEnded).toBe(true);
    expect(logService.warning).not.toHaveBeenCalled();
  });

  it("withholds the tab and frame entirely so no tab data reaches the log", async () => {
    const tab = createChromeTabMock({ id: 8675309, url: "https://secret.example/abc" });

    await service.startMonitoringFrame(tab, 90210, true);

    // A single string argument — no second arg can smuggle the tab object into
    // the log behind the message.
    const call = logService.warning.mock.calls[0];
    expect(call).toHaveLength(1);

    const [message] = call;
    expect(message).not.toContain("secret.example");
    expect(message).not.toContain("https");
    expect(message).not.toContain("8675309");
    expect(message).not.toContain("90210");
  });
});
