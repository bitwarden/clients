import { resolve } from "node:path";

import { IS_DEV_SERVER, WEB_VAULT_URL } from "./src/server";
import { baseConfig } from "./wdio.base";

const FRESH_SESSION_HOOKS = resolve(__dirname, "src/web/fresh-session.hooks.ts");

export const config: WebdriverIO.Config = {
  ...baseConfig,
  // `.e2e.ts` keeps the repo's jest projects from picking tests up.
  specs: ["./tests/web/**/*.e2e.ts"],
  baseUrl: WEB_VAULT_URL,
  mochaOpts: { ...baseConfig.mochaOpts, require: [FRESH_SESSION_HOOKS] },
  capabilities: [
    {
      browserName: "chrome",
      acceptInsecureCerts: IS_DEV_SERVER,
      "goog:chromeOptions": { args: ["--headless=new", "--window-size=1440,900"] },
    },
  ],
};
