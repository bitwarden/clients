import { Page } from "@playwright/test";

import { automationDriver } from "./automation-driver";

/** Keys of `FeatureFlag` (libs/common/src/enums/feature-flag.enum.ts) the suites turn on. */
export const FeatureFlag = Object.freeze({
  SharedUnlock: "innovation-sprint-shared-unlock-part-2",
  // Registers the web ↔ extension IPC content script; read once when the extension starts.
  ContentScriptIpc: "content-script-ipc-channel-framework",
  // The redesigned vault, whose onboarding opens dialogs and the side nav on its own after login.
  VFO1Foundation: "vfo1-foundation",
  // Lets the authenticator create ES384 passkeys.
  P384Passkeys: "p384-passkeys",
  // Gives each user one SDK client for the life of the process. See `long-lived-client.ts` for
  // when to turn it on.
  LongLivedSdkClient: "pm-31844-long-lived-sdk-client",
} as const);
export type FeatureFlag = (typeof FeatureFlag)[keyof typeof FeatureFlag];

// Test-side shape of `FeatureFlagsCapability` (libs/automation-driver).
type FeatureFlagsCapability = {
  set(flag: FeatureFlag, value: boolean): Promise<void>;
  get(flag: FeatureFlag): Promise<unknown>;
};

/** Overrides `flags` to on in the client `page` belongs to. Overrides beat the server's config. */
export async function enableFlags(page: Page, flags: FeatureFlag[]) {
  const featureFlags = automationDriver<FeatureFlagsCapability>(page, "featureFlags");

  for (const flag of flags) {
    await featureFlags.set(flag, true);
  }
}

/** Overrides `flags` to off in the client `page` belongs to. */
export async function disableFlags(page: Page, flags: FeatureFlag[]) {
  const featureFlags = automationDriver<FeatureFlagsCapability>(page, "featureFlags");

  for (const flag of flags) {
    await featureFlags.set(flag, false);
  }
}

/** The value of `flag` the client `page` belongs to sees, override or server config. */
export function flagValue(page: Page, flag: FeatureFlag): Promise<unknown> {
  return automationDriver<FeatureFlagsCapability>(page, "featureFlags").get(flag);
}
