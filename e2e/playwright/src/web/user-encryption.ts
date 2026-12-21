import { Page } from "@playwright/test";

import type { AutomationDriver, SdkCapability } from "@bitwarden/automation-driver";
import type { UserId } from "@bitwarden/common/types/guid";
import type { KeyRotationMethod, UpgradeTokenAction } from "@bitwarden/sdk-internal";

import { Account } from "../credentials";
import { enableFlags, FeatureFlag } from "../feature-flags";
import { logInToWebVault, openLoginPage } from "../login";

/**
 * Logs the master password user in and upgrades the user to user encryption V2 with a key
 * rotation. See `upgradeToUserEncryptionV2`.
 */
export async function upgradeToUserEncryptionV2WithMasterPassword(
  page: Page,
  user: { account: Account; userId: string },
  upgradeTokenAction: UpgradeTokenAction,
): Promise<void> {
  await upgradeToUserEncryptionV2(
    page,
    user.userId,
    { Password: { password: user.account.password } },
    upgradeTokenAction,
    (page) => logInToWebVault(page, user.account),
  );
}

/**
 * Logs the user in with `logIn` and upgrades the user to user encryption V2 with a key rotation.
 * `logIn` logs in with the unlock method that `keyRotationMethod` names.
 *
 * With `CreateIfNeeded`, the key rotation creates a V2 upgrade token, and an account recovery key
 * keeps the V1 user key until an Owner or Admin upgrades it. With `Skip`, the key rotation creates
 * no V2 upgrade token and re-encrypts the account recovery keys with the V2 user key.
 *
 * The key rotation trusts every organization and emergency access public key that the web vault
 * asks the user to confirm. The test calls the SDK through the `sdk` automation capability. The
 * server logs the user out afterwards.
 */
export async function upgradeToUserEncryptionV2(
  page: Page,
  userId: string,
  keyRotationMethod: KeyRotationMethod,
  upgradeTokenAction: UpgradeTokenAction,
  logIn: (page: Page) => Promise<void>,
): Promise<void> {
  // The SDK reads the flag when the user's client starts, at login.
  await openLoginPage(page);
  await enableFlags(page, [FeatureFlag.ForceUpgradeV2Encryption]);
  await logIn(page);

  // `automationDriver` cannot pass the callback, which must run in the page.
  await page.evaluate(
    async ([userId, keyRotationMethod, upgradeTokenAction]) => {
      const driver = (window as unknown as { bitwardenAutomationDriver: AutomationDriver })
        .bitwardenAutomationDriver;
      const sdk = driver.get<SdkCapability>("sdk");
      if (sdk == null) {
        throw new Error("The web vault has no sdk automation capability.");
      }

      await sdk.forUser(userId as UserId, async (client) => {
        const userCryptoManagement = client.user_crypto_management();
        // The organization list is empty when the key rotation creates a V2 upgrade token.
        const { organization_memberships, emergency_access_memberships } =
          await userCryptoManagement.get_untrusted_memberships(upgradeTokenAction);
        await userCryptoManagement.rotate_user_keys({
          key_rotation_method: keyRotationMethod,
          trusted_emergency_access_public_keys: emergency_access_memberships.map(
            ({ public_key }) => public_key,
          ),
          trusted_organization_public_keys: organization_memberships.map(
            ({ public_key }) => public_key,
          ),
          upgrade_token_action: upgradeTokenAction,
        });
      });
    },
    [userId, keyRotationMethod, upgradeTokenAction] as const,
  );
}
