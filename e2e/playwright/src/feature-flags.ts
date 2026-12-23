import { Page } from "@playwright/test";

import { automationDriver } from "./automation-driver";

/** Keys of `FeatureFlag` (libs/common/src/enums/feature-flag.enum.ts) the suites turn on. */
export const FeatureFlag = Object.freeze({
  SharedUnlock: "innovation-sprint-shared-unlock-part-2",
  // Registers the web ↔ extension IPC content script; read once when the extension starts.
  ContentScriptIpc: "content-script-ipc-channel-framework",
  // Lets the authenticator create ES384 passkeys.
  P384Passkeys: "p384-passkeys",
  // Lets the authenticator create ES512 passkeys.
  P521Passkeys: "p521-passkeys",
  // Lets the authenticator create ML-DSA passkeys.
  MlDsaPasskeys: "ml-dsa-passkeys",
  // The members table with template ids on its row menus.
  MembersTableV2: "pm-37463-members-table-v2",
  // Upgrades V1 users to user encryption V2, and members' account recovery keys after it.
  ForceUpgradeV2Encryption: "force-upgrade-v2-encryption",
} as const);
export type FeatureFlag = (typeof FeatureFlag)[keyof typeof FeatureFlag];

// Test-side shape of `FeatureFlagsCapability` (libs/automation-driver).
type FeatureFlagsCapability = {
  set(flag: FeatureFlag, value: boolean): Promise<void>;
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
