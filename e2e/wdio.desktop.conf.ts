import {
  DESKTOP_CAPABILITY,
  cleanUpDesktopEnvironment,
  prepareDesktopEnvironment,
} from "./src/desktop/environment";
import { baseConfig, TRACE_SERVICE } from "./wdio.base";

export const config: WebdriverIO.Config = {
  ...baseConfig,
  specs: ["./tests/desktop/**/*.e2e.ts"],
  services: [["electron", {}], TRACE_SERVICE],
  capabilities: [DESKTOP_CAPABILITY],

  beforeSession: (_config, _capabilities, specs) => prepareDesktopEnvironment(specs),
  afterSession: cleanUpDesktopEnvironment,
};
