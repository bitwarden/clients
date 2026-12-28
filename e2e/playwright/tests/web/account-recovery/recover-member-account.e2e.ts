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
import { upgradeToUserEncryptionV2WithMasterPassword } from "../../../src/web/user-encryption";

// The SDK e2e tests (bitwarden/sdk-internal e2e/wasm) cover the cryptography of each member state
// and the failures. The unit tests of `MemberActionsService.allowResetPassword` cover which roles
// and statuses the web vault offers account recovery for. These tests cover the web vault with the
// real server.

/** Up to four logins, a key rotation and two master password changes. */
const RECOVERY_TIMEOUT_MS = 240_000;

const ACCESS_DENIED = "Access denied. You do not have permission to view this page.";
const VAULT_URL = /#\/vault/;

type Administrator = {
  name: string;
  seed: (play: Play, organization: AccountRecoveryOrganization) => Promise<Account>;
};

const OWNER: Administrator = {
  name: "an Owner",
  seed: async (_play, organization) => organization.owner,
};
const ADMIN: Administrator = {
  name: "an Admin",
  seed: (play, organization) =>
    seedAccountRecoveryAdministrator(play, organization, OrganizationUserType.Admin),
};
const CUSTOM: Administrator = {
  name: "a member with the custom permission to manage account recovery",
  seed: (play, organization) =>
    seedAccountRecoveryAdministrator(play, organization, OrganizationUserType.Custom, {
      manageResetPassword: true,
    }),
};

const ADMINISTRATORS = [OWNER, ADMIN, CUSTOM];
/** Only the unlock of an Owner or Admin makes the SDK encrypted migrator upgrade account recovery keys. */
const OWNER_AND_ADMIN = [OWNER, ADMIN];

/** Upgrades the member to user encryption V2 on a page of its own. */
async function upgradeMember(
  newPage: () => Promise<Page>,
  member: AccountRecoveryMember,
  upgradeTokenAction: UpgradeTokenAction,
): Promise<void> {
  const upgradingPage = await newPage();
  await upgradeToUserEncryptionV2WithMasterPassword(upgradingPage, member, upgradeTokenAction);
  await upgradingPage.close();
}

/** Recovers the member's account as the logged-in administrator. Returns the new master password. */
async function recoverAccount(
  page: Page,
  organization: AccountRecoveryOrganization,
  member: AccountRecoveryMember,
): Promise<string> {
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
): Promise<Page> {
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
      test(`${administrator.name} recovers the account of a member with a V1 user key`, async ({
        page,
        play,
        newPage,
      }) => {
        // Given a member with a V1 user key, enrolled in account recovery
        const organization = await seedAccountRecoveryOrganization(play);
        const administratorAccount = await administrator.seed(play, organization);
        const member = await seedAccountRecoveryMember(play, organization);

        // When the administrator recovers the member's account, and the member logs in
        await logInToWebVault(page, administratorAccount);
        const recoveredMasterPassword = await recoverAccount(page, organization, member);
        const memberPage = await logInAsRecoveredMember(newPage, member, recoveredMasterPassword);

        // Then the member decrypts the vault
        await expect(await openItemUsername(memberPage, member)).toHaveValue(member.item.username);
      });
    }

    for (const administrator of ADMINISTRATORS) {
      test(`${administrator.name} recovers the account of a member who upgraded to user encryption V2`, async ({
        page,
        play,
        newPage,
      }) => {
        // Given a member who upgraded to user encryption V2. The account recovery key holds the
        // V1 user key, and the membership has a V2 upgrade token.
        const organization = await seedAccountRecoveryOrganization(play);
        const administratorAccount = await administrator.seed(play, organization);
        const member = await seedAccountRecoveryMember(play, organization);
        await upgradeMember(newPage, member, "CreateIfNeeded");

        // When the administrator recovers the member's account, and the member logs in. The
        // unlock of an Owner or Admin would upgrade the account recovery key.
        await logInToWebVault(page, administratorAccount, {
          beforeLogIn: disableEncryptedMigrator,
        });
        const recoveredMasterPassword = await recoverAccount(page, organization, member);
        const memberPage = await logInAsRecoveredMember(newPage, member, recoveredMasterPassword);

        // Then the member decrypts the vault
        await expect(await openItemUsername(memberPage, member)).toHaveValue(member.item.username);
      });
    }

    for (const administrator of ADMINISTRATORS) {
      test(`${administrator.name} recovers the account of a member with a V2 user key`, async ({
        page,
        play,
        newPage,
      }) => {
        // Given a member with a V2 user key. The account recovery key holds the V2 user key.
        const organization = await seedAccountRecoveryOrganization(play);
        const administratorAccount = await administrator.seed(play, organization);
        const member = await seedAccountRecoveryMember(play, organization);
        await upgradeMember(newPage, member, "Skip");

        // When the administrator recovers the member's account, and the member logs in
        await logInToWebVault(page, administratorAccount);
        const recoveredMasterPassword = await recoverAccount(page, organization, member);
        const memberPage = await logInAsRecoveredMember(newPage, member, recoveredMasterPassword);

        // Then the member decrypts the vault
        await expect(await openItemUsername(memberPage, member)).toHaveValue(member.item.username);
      });
    }

    for (const administrator of OWNER_AND_ADMIN) {
      test(`${administrator.name} recovers the account of a member whose account recovery key the SDK encrypted migrator upgraded`, async ({
        page,
        play,
        newPage,
      }) => {
        // Given a member who upgraded to user encryption V2, and whose account recovery key the
        // SDK encrypted migrator upgraded to the V2 user key after the Owner's or Admin's unlock
        const organization = await seedAccountRecoveryOrganization(play);
        const administratorAccount = await administrator.seed(play, organization);
        const member = await seedAccountRecoveryMember(play, organization);
        await upgradeMember(newPage, member, "CreateIfNeeded");

        // The SDK reads the flag when the Owner's or Admin's client starts, at login.
        await openLoginPage(page);
        await enableFlags(page, [FeatureFlag.ForceUpgradeV2Encryption]);
        const upgraded = waitForAccountRecoveryKeyUpgrade(page, organization.organizationId);
        await logInToWebVault(page, administratorAccount);
        await upgraded;

        // When the Owner or Admin recovers the member's account, and the member logs in
        const recoveredMasterPassword = await recoverAccount(page, organization, member);
        const memberPage = await logInAsRecoveredMember(newPage, member, recoveredMasterPassword);

        // Then the member decrypts the vault
        await expect(await openItemUsername(memberPage, member)).toHaveValue(member.item.username);
      });
    }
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
