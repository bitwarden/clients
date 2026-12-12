import { request, test } from "@playwright/test";

import { IS_DEV_SERVER, WEB_VAULT_URL } from "./server";

/**
 * Keys of `FeatureFlagKeys` (src/Core/Constants.cs in bitwarden/server) that gate server
 * endpoints the suites call. Unlike a client flag, a test cannot override them.
 */
export const ServerFeatureFlag = Object.freeze({
  Pam: "pm-37044-pam-v-0",
  PamAccessConnector: "pm-42354-rotation-daemon",
} as const);
export type ServerFeatureFlag = (typeof ServerFeatureFlag)[keyof typeof ServerFeatureFlag];

/**
 * The server's flags from `GET /api/config` without a login. A flag that LaunchDarkly targets at
 * users or organizations reads as its default.
 */
async function serverFeatureStates(): Promise<Record<string, unknown>> {
  const api = await request.newContext({ ignoreHTTPSErrors: IS_DEV_SERVER });
  try {
    const response = await api.get(`${WEB_VAULT_URL.replace(/\/$/, "")}/api/config`);
    if (!response.ok()) {
      throw new Error(`${response.url()} failed: ${response.status()} ${await response.text()}`);
    }

    const body: { featureStates?: Record<string, unknown> } = await response.json();
    return body.featureStates ?? {};
  } finally {
    await api.dispose();
  }
}

/**
 * Skips the test when the server has `flag` off. Called from `beforeAll`, skips every test in
 * the file.
 */
export async function skipUnlessServerFlag(flag: ServerFeatureFlag): Promise<void> {
  const states = await serverFeatureStates();
  test.skip(states[flag] !== true, `${flag} is off on ${WEB_VAULT_URL}.`);
}
