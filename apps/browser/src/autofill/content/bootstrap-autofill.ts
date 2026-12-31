import DomElementVisibilityService from "../services/dom-element-visibility.service";
import { DomQueryService } from "../services/dom-query.service";
import { setupAutofillInitDisconnectAction } from "../utils";

import AutofillInit from "./autofill-init";
import { ActivitySensor, AutofillMonitor, NavigationSensor, Sensor } from "./monitoring";

(function (windowContext) {
  if (!windowContext.bitwardenAutofillInit) {
    // Navigation registers first, so it captures the load transition as close to the scripts'
    // arrival as it can.
    const monitor = new AutofillMonitor();
    monitor.register(Sensor.Navigation, new NavigationSensor());
    monitor.register(Sensor.Activity, new ActivitySensor());

    const domQueryService = new DomQueryService();
    const domElementVisibilityService = new DomElementVisibilityService();
    windowContext.bitwardenAutofillInit = new AutofillInit(
      domQueryService,
      domElementVisibilityService,
    );
    setupAutofillInitDisconnectAction(windowContext, monitor);

    windowContext.bitwardenAutofillInit.init(monitor);
    monitor.init();
  }
})(window);
