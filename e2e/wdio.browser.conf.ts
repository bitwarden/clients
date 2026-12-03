import { CHROME_CAPABILITY, FIREFOX_CAPABILITY, giveChromeOwnProfile } from "./src/capabilities";
import { baseConfig } from "./wdio.base";

const BROWSERS_ENV = process.env.BROWSERS ?? "chrome,firefox";

const CAPABILITIES: Record<string, WebdriverIO.Capabilities> = {
  chrome: CHROME_CAPABILITY,
  firefox: FIREFOX_CAPABILITY,
};

const selected = BROWSERS_ENV.split(",")
  .map((name) => name.trim().toLowerCase())
  .filter(Boolean);
const unknown = selected.filter((name) => !(name in CAPABILITIES));
if (unknown.length > 0) {
  throw new Error(`Unknown BROWSERS ${unknown.join(", ")}; use ${Object.keys(CAPABILITIES)}.`);
}

export const config: WebdriverIO.Config = {
  ...baseConfig,
  specs: ["./tests/browser/**/*.e2e.ts"],
  capabilities: selected.map((name) => CAPABILITIES[name]),

  beforeSession: (_config, capabilities) =>
    giveChromeOwnProfile(capabilities as WebdriverIO.Capabilities),
};
