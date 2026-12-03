import { IS_DEV_SERVER, WEB_VAULT_URL } from "./src/server";
import { baseConfig } from "./wdio.base";

export const config: WebdriverIO.Config = {
  ...baseConfig,
  // `.e2e.ts` keeps the repo's jest projects from picking tests up.
  specs: ["./tests/web/**/*.e2e.ts"],
  baseUrl: WEB_VAULT_URL,
  capabilities: [
    {
      browserName: "chrome",
      acceptInsecureCerts: IS_DEV_SERVER,
      "goog:chromeOptions": { args: ["--headless=new", "--window-size=1440,900"] },
    },
  ],
};
