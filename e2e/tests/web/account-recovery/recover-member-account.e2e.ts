import { randomUUID } from "node:crypto";

import { expect, Page } from "@playwright/test";

import type { UpgradeTokenAction } from "@bitwarden/sdk-internal";

import { Account } from "../../../src/credentials";
import { disableEncryptedMigrator } from "../../../src/encrypted-migrator";
import { enableFlags, FeatureFlag } from "../../../src/feature-flags";
import { logInToWebVault, openLoginPage } from "../../../src/login";
import { test } from "../../../src/seeder/fixtures";
import { Play } from "../../../src/seeder/play";
import { OrganizationUserType } from "../../../src/seeder/scenes/organization-user.scene";
import {
  AccountRecoveryMember,
  AccountRecoveryOrganization,
  logInAfterAccountRecovery,
  newMemberPage,
  openItemUsername,
  openMemberOptions,
  openMembersPage,
  recoverOrganizationMemberAccount,
  seedAccountRecoveryAdministrator,
  seedAccountRecoveryMember,
  seedAccountRecoveryOrganization,
  updateMasterPasswordAfterAccountRecovery,
  waitForAccountRecoveryKeyUpgrade,
} from "../../../src/web/account-recovery";
import { upgradeToUserEncryptionV2 } from "../../../src/web/user-encryption";

// The SDK e2e tests (bitwarden/sdk-internal e2e/wasm) cover the cryptography of each member state
// and the failures. The unit tests of `MemberActionsService.allowResetPassword` cover which roles
// and statuses the web vault offers account recovery for. These tests cover the web vault with the
// real server.

/** Up to four logins, a key rotation and two master password changes. */
const RECOVERY_TIMEOUT_MS = 240_000;

const ACCESS_DENIED = "Access denied. You do not have permission to view this page.";
const VAULT_URL = /#\/vault/;

const ADMINISTRATORS: {
  name: string;
  seed: (play: Play, organization: AccountRecoveryOrganization) => Promise<Account>;
}[] = [
  {
    name: "an Owner",
    seed: async (_play, organization) => organization.owner,
  },
  {
    name: "an Admin",
    seed: (play, organization) =>
      seedAccountRecoveryAdministrator(play, organization, OrganizationUserType.Admin),
  },
  {
    name: "a member with the custom permission to manage account recovery",
    seed: (play, organization) =>
      seedAccountRecoveryAdministrator(play, organization, OrganizationUserType.Custom, {
        manageResetPassword: true,
      }),
  },
];

const MEMBERS: {
  name: string;
  /** The key rotation that upgrades the member to user encryption V2, if any. */
  upgradeTokenAction?: UpgradeTokenAction;
  beforeAdministratorLogIn?: (page: Page) => Promise<void>;
}[] = [
  {
    name: "a member with a V1 user key",
  },
  {
    // The account recovery key holds the V1 user key, and the membership has a V2 upgrade token.
    name: "a member who upgraded to user encryption V2",
    upgradeTokenAction: "CreateIfNeeded",
    // The unlock of an Owner or Admin would upgrade the account recovery key.
    beforeAdministratorLogIn: disableEncryptedMigrator,
  },
  {
    // The account recovery key holds the V2 user key.
    name: "a member with a V2 user key",
    upgradeTokenAction: "Skip",
  },
];

/** Upgrades the member to user encryption V2 on a page of its own. */
async function upgradeMember(
  newPage: () => Promise<Page>,
  member: AccountRecoveryMember,
  upgradeTokenAction: UpgradeTokenAction,
) {
  const upgradingPage = await newPage();
  await upgradeToUserEncryptionV2(upgradingPage, member, upgradeTokenAction);
  await upgradingPage.close();
}

/** Recovers the member's account as the logged-in administrator. Returns the new master password. */
async function recoverAccount(
  page: Page,
  organization: AccountRecoveryOrganization,
  member: AccountRecoveryMember,
) {
  const recoveredMasterPassword = randomUUID();
  await recoverOrganizationMemberAccount(
    page,
    organization.organizationId,
    member,
    recoveredMasterPassword,
  );

  return recoveredMasterPassword;
}

/**
 * The member logs in with the recovered master password, changes it as the web vault asks, and
 * logs in again.
 */
async function logInAsRecoveredMember(
  newPage: () => Promise<Page>,
  member: AccountRecoveryMember,
  recoveredMasterPassword: string,
) {
  const changedMasterPassword = randomUUID();

  const memberPage = await newMemberPage(newPage);
  await logInAfterAccountRecovery(memberPage, {
    ...member.account,
    password: recoveredMasterPassword,
  });
  await updateMasterPasswordAfterAccountRecovery(
    memberPage,
    recoveredMasterPassword,
    changedMasterPassword,
  );
  await logInToWebVault(memberPage, { ...member.account, password: changedMasterPassword });

  return memberPage;
}

test.describe("account recovery by an administrator", () => {
  test.describe("recovery", () => {
    test.describe.configure({ timeout: RECOVERY_TIMEOUT_MS });

    for (const administrator of ADMINISTRATORS) {
      for (const { name, upgradeTokenAction, beforeAdministratorLogIn } of MEMBERS) {
        test(`${administrator.name} recovers the account of ${name}`, async ({
          page,
          play,
          newPage,
        }) => {
          // Given a member enrolled in account recovery
          const organization = await seedAccountRecoveryOrganization(play);
          const administratorAccount = await administrator.seed(play, organization);
          const member = await seedAccountRecoveryMember(play, organization);
          if (upgradeTokenAction != null) {
            await upgradeMember(newPage, member, upgradeTokenAction);
          }

          // When the administrator recovers the member's account, and the member logs in
          await logInToWebVault(page, administratorAccount, {
            beforeLogIn: beforeAdministratorLogIn,
          });
          const recoveredMasterPassword = await recoverAccount(page, organization, member);
          const memberPage = await logInAsRecoveredMember(newPage, member, recoveredMasterPassword);

          // Then the member decrypts the vault
          await expect(await openItemUsername(memberPage, member)).toHaveValue(
            member.item.username,
          );
        });
      }
    }

    test("an Owner recovers the account of a member whose account recovery key the SDK encrypted migrator upgraded", async ({
      page,
      play,
      newPage,
    }) => {
      // Given a member who upgraded to user encryption V2, and whose account recovery key the SDK
      // encrypted migrator upgraded to the V2 user key after the Owner's unlock
      const organization = await seedAccountRecoveryOrganization(play);
      const member = await seedAccountRecoveryMember(play, organization);
      await upgradeMember(newPage, member, "CreateIfNeeded");

      // The SDK reads the flag when the Owner's client starts, at login.
      await openLoginPage(page);
      await enableFlags(page, [FeatureFlag.ForceUpgradeV2Encryption]);
      const upgraded = waitForAccountRecoveryKeyUpgrade(page, organization.organizationId);
      await logInToWebVault(page, organization.owner);
      await upgraded;

      // When the Owner recovers the member's account, and the member logs in
      const recoveredMasterPassword = await recoverAccount(page, organization, member);
      const memberPage = await logInAsRecoveredMember(newPage, member, recoveredMasterPassword);

      // Then the member decrypts the vault
      await expect(await openItemUsername(memberPage, member)).toHaveValue(member.item.username);
    });
  });

  test.describe("recovery not offered", () => {
    test("a User cannot open the Members page", async ({ page, play }) => {
      // Given a User without custom permissions
      const organization = await seedAccountRecoveryOrganization(play);
      const member = await seedAccountRecoveryMember(play, organization);
      await logInToWebVault(page, member.account);

      // When the User opens the Members page
      await openMembersPage(page, organization.organizationId);

      // Then the web vault denies access and opens the vault
      await expect(page.getByText(ACCESS_DENIED)).toBeVisible();
      await expect(page).toHaveURL(VAULT_URL);
    });

    test("an Owner cannot recover the account of a member who is not enrolled", async ({
      page,
      play,
    }) => {
      // Given a member not enrolled in account recovery
      const organization = await seedAccountRecoveryOrganization(play);
      const member = await seedAccountRecoveryMember(play, organization, { enrolled: false });

      // When the Owner opens the member's options on the Members page
      await logInToWebVault(page, organization.owner);
      await openMembersPage(page, organization.organizationId);
      const options = await openMemberOptions(page, member);

      // Then the options do not include Recover account
      await expect(options.edit).toBeVisible();
      await expect(options.recoverAccount).toBeHidden();
    });
  });
});
