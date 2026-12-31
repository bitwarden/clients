import { Page } from "@playwright/test";

import type { EncryptedMigratorCapability } from "@bitwarden/automation-driver";

import { automationDriver } from "./automation-driver";

/**
 * Stops the SDK encrypted migrator of `page` from running its migrations. It runs by default. A
 * page load resets the setting, so call it after each load, e.g. in `logInToWebVault`'s
 * `beforeLogIn`.
 */
export async function disableEncryptedMigrator(page: Page): Promise<void> {
  await automationDriver<EncryptedMigratorCapability>(page, "encryptedMigrator").disable();
}
