import { set_test_encrypted_migrator_scheduler, TestMigration } from "@bitwarden/sdk-internal";

import { AutomationCapability } from "../automation-capability";

/** A migration the SDK's encrypted migrator finds not needed, so the migrator runs nothing. */
const NOT_NEEDED_MIGRATION: TestMigration = {
  needs_migration: async () => "NotNeeded",
  run: async () => {},
};

/**
 * Controls the SDK's encrypted migrator. Available on every client. The SDK keeps the setting in
 * memory, so it lasts until the page loads again.
 */
export class EncryptedMigratorCapability extends AutomationCapability {
  readonly automationName = "encryptedMigrator";

  /** Stops the encrypted migrator from running its migrations. */
  disable(): void {
    set_test_encrypted_migrator_scheduler(NOT_NEEDED_MIGRATION, 30_000);
  }

  /** Runs every migration `triggerDelayMs` after the next unlock or sync of a user. */
  enable(triggerDelayMs: number): void {
    set_test_encrypted_migrator_scheduler(undefined, triggerDelayMs);
  }
}
