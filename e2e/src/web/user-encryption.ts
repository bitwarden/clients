import { Page } from "@playwright/test";

import type { AutomationDriver, SdkCapability } from "@bitwarden/automation-driver";
import type { UserId } from "@bitwarden/common/types/guid";
import type { UpgradeTokenAction } from "@bitwarden/sdk-internal";

import { Account } from "../credentials";
import { enableFlags, FeatureFlag } from "../feature-flags";
import { logInToWebVault, openLoginPage } from "../login";

/**
 * Logs the user in and upgrades the user to user encryption V2 with a key rotation.
 *
 * With `CreateIfNeeded`, the key rotation creates a V2 upgrade token, and an account recovery key
 * keeps the V1 user key until an Owner or Admin upgrades it. With `Skip`, the key rotation creates
 * no V2 upgrade token and re-encrypts the account recovery keys with the V2 user key.
 *
 * The test calls the SDK through the dev-only `sdk` automation capability. The server logs the user
 * out afterwards.
 */
export async function upgradeToUserEncryptionV2(
  page: Page,
  user: { account: Account; userId: string },
  upgradeTokenAction: UpgradeTokenAction,
) {
  // The SDK reads the flag when the user's client starts, at login.
  await openLoginPage(page);
  await enableFlags(page, [FeatureFlag.ForceUpgradeV2Encryption]);
  await logInToWebVault(page, user.account);

  // `automationDriver` cannot pass the callback, which must run in the page.
  await page.evaluate(
    async ([userId, password, upgradeTokenAction]) => {
      const driver = (window as unknown as { bitwardenAutomationDriver: AutomationDriver })
        .bitwardenAutomationDriver;
      const sdk = driver.get<SdkCapability>("sdk");
      if (sdk == null) {
        throw new Error("The web vault has no sdk automation capability. Is it a dev build?");
      }

      await sdk.forUser(userId as UserId, async (client) => {
        const userCryptoManagement = client.user_crypto_management();
        // Empty when the key rotation creates a V2 upgrade token.
        const organizations =
          await userCryptoManagement.get_untrusted_organization_public_keys(upgradeTokenAction);
        await userCryptoManagement.rotate_user_keys({
          key_rotation_method: { Password: { password } },
          trusted_emergency_access_public_keys: [],
          trusted_organization_public_keys: organizations.map(({ public_key }) => public_key),
          upgrade_token_action: upgradeTokenAction,
        });
      });
    },
    [user.userId, user.account.password, upgradeTokenAction] as const,
  );
}
