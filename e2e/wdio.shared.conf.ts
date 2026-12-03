import { CHROME_CAPABILITY, giveChromeOwnProfile } from "./src/capabilities";
import {
  cleanUpDesktopEnvironment,
  DESKTOP_CAPABILITY,
  prepareDesktopEnvironment,
} from "./src/desktop/environment";
import { CHROME_PROFILE_DIR } from "./src/paths";
import { WEB_VAULT_URL } from "./src/server";
import { DESKTOP_INSTANCE, EXTENSION_INSTANCE } from "./src/shared/instances";
import { baseConfig } from "./wdio.base";

/**
 * Desktop writes its native messaging manifest into the Chrome profile, and fakes biometrics, so
 * the extension can use both like it would next to an installed app.
 */
const SHARED_DESKTOP_ENV = {
  BITWARDEN_CHROME_PROFILE_DIR: CHROME_PROFILE_DIR,
  USE_AUTOMATION_BIOMETRICS: "1",
};

/**
 * Chrome with the extension next to the desktop app, as one multiremote session per spec file.
 * Every spec gets both, though the web vault ones only use the extension: WebdriverIO cannot
 * give one spec a smaller session.
 */
export const config: WebdriverIO.MultiremoteConfig = {
  ...baseConfig,
  // Workers would share desktop app data, the IPC and SSH sockets, and the native messaging manifest dir.
  maxInstances: 1,
  specs: ["./tests/shared/**/*.e2e.ts"],
  baseUrl: WEB_VAULT_URL,
  services: [["electron", {}]],
  capabilities: {
    [EXTENSION_INSTANCE]: { capabilities: CHROME_CAPABILITY },
    [DESKTOP_INSTANCE]: { capabilities: DESKTOP_CAPABILITY },
  },

  beforeSession: (_config, capabilities, specs) => {
    giveChromeOwnProfile(
      (capabilities as unknown as Record<string, { capabilities: WebdriverIO.Capabilities }>)[
        EXTENSION_INSTANCE
      ].capabilities,
    );
    prepareDesktopEnvironment(specs, SHARED_DESKTOP_ENV);
  },
  afterSession: cleanUpDesktopEnvironment,
};
