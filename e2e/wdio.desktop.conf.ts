import {
  DESKTOP_CAPABILITY,
  cleanUpDesktopEnvironment,
  prepareDesktopEnvironment,
} from "./src/desktop/environment";
import { baseConfig } from "./wdio.base";

export const config: WebdriverIO.Config = {
  ...baseConfig,
  // Workers would share desktop app data, the IPC and SSH sockets, and the native messaging manifest dir.
  maxInstances: 1,
  specs: ["./tests/desktop/**/*.e2e.ts"],
  services: [["electron", {}]],
  capabilities: [DESKTOP_CAPABILITY],

  beforeSession: (_config, _capabilities, specs) => prepareDesktopEnvironment(specs),
  afterSession: cleanUpDesktopEnvironment,
};
