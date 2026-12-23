import { expect, Page } from "@playwright/test";

import type { UpgradeTokenAction } from "@bitwarden/sdk-internal";

import { Account } from "../../../src/credentials";
import { disableEncryptedMigrator } from "../../../src/encrypted-migrator";
import { logInToWebVault } from "../../../src/login";
import { test } from "../../../src/seeder/fixtures";
import { Play } from "../../../src/seeder/play";
import { OrganizationUserType } from "../../../src/seeder/scenes/organization-user.scene";
import {
  AccountRecoveryMember,
  AccountRecoveryOrganization,
  newMemberPage,
  openItemUsername,
  seedAccountRecoveryAdministrator,
  seedAccountRecoveryMember,
  seedAccountRecoveryOrganization,
} from "../../../src/web/account-recovery";
import {
  approveAllDeviceRequests,
  approveDeviceRequest,
  requestAdminApproval,
  seedTrustedDeviceEncryption,
  syncAfterUnlock,
  unlockWithAdminApproval,
} from "../../../src/web/device-approvals";
import { upgradeToUserEncryptionV2WithMasterPassword } from "../../../src/web/user-encryption";

// The SDK unit tests (bitwarden/sdk-internal) cover the cryptography of each member state and the
// failures. These tests cover the web vault with the real server: the device that requested admin
// approval unlocks with the user key that the administrator sends.
//
// e2e has no SSO login. The member's device logs in with the master password and locks, and then
// requests admin approval. Each test logs everyone in before it turns on trusted device encryption,
// whose require SSO policy blocks the master password login of a User or a Custom member.
//
// The member's device receives the member's user V2 upgrade token at sync. With it, the SDK also
// unlocks with the V1 user key, so the device of a member who upgraded to user encryption V2
// unlocks with either the V1 or the V2 user key.

/** Up to four logins, a key rotation and an unlock with the approval. */
const APPROVAL_TIMEOUT_MS = 240_000;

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

type MemberState = {
  name: string;
  /** Leaves the member with a V1 user key when unset. */
  upgradeTokenAction?: UpgradeTokenAction;
};

const MEMBER_STATES: MemberState[] = [
  { name: "a member with a V1 user key" },
  {
    // The key rotation creates a V2 upgrade token, and the account recovery key keeps the V1 user
    // key until the SDK encrypted migrator of an Owner or Admin upgrades it.
    name: "a member who upgraded to user encryption V2",
    upgradeTokenAction: "CreateIfNeeded",
  },
  {
    // The key rotation re-encrypts the account recovery key with the V2 user key.
    name: "a member with a V2 user key",
    upgradeTokenAction: "Skip",
  },
];

/**
 * Seeds the organization, the administrator and the member in `memberState`, logs the member's
 * device and the administrator in, and turns on trusted device encryption.
 */
async function setUp(
  play: Play,
  page: Page,
  newPage: () => Promise<Page>,
  administrator: Administrator,
  memberState: MemberState,
) {
  const organization = await seedAccountRecoveryOrganization(play);
  const administratorAccount = await administrator.seed(play, organization);
  const member = await seedAccountRecoveryMember(play, organization);

  if (memberState.upgradeTokenAction != null) {
    const upgradingPage = await newPage();
    await upgradeToUserEncryptionV2WithMasterPassword(
      upgradingPage,
      member,
      memberState.upgradeTokenAction,
    );
    await upgradingPage.close();
  }

  // The server can push the logout after the key rotation to this session.
  const memberDevice = await newMemberPage(newPage);
  await logInToWebVault(memberDevice, member.account);
  // The SDK encrypted migrator would upgrade the account recovery key before the approval.
  await logInToWebVault(page, administratorAccount, { beforeLogIn: disableEncryptedMigrator });

  await seedTrustedDeviceEncryption(play, organization);
  await syncAfterUnlock(page, administratorAccount);

  return { organization, member, memberDevice };
}

async function expectMemberDecryptsVault(memberDevice: Page, member: AccountRecoveryMember) {
  await unlockWithAdminApproval(memberDevice);
  await expect(await openItemUsername(memberDevice, member)).toHaveValue(member.item.username);
}

test.describe("device approval by an administrator", () => {
  test.describe.configure({ timeout: APPROVAL_TIMEOUT_MS });

  for (const administrator of ADMINISTRATORS) {
    for (const memberState of MEMBER_STATES) {
      test(`${administrator.name} approves the device of ${memberState.name}`, async ({
        page,
        play,
        newPage,
      }) => {
        // Given the member's device that requests admin approval
        const { organization, member, memberDevice } = await setUp(
          play,
          page,
          newPage,
          administrator,
          memberState,
        );
        const requestId = await requestAdminApproval(memberDevice, member);

        // When the administrator approves the request
        await approveDeviceRequest(page, organization.organizationId, requestId);

        // Then the member's device unlocks and decrypts the vault
        await expectMemberDecryptsVault(memberDevice, member);
      });
    }
  }

  test("an Owner approves all requests, including the device of a member who upgraded to user encryption V2", async ({
    page,
    play,
    newPage,
  }) => {
    // Given the device of a member with a V2 upgrade token that requests admin approval
    const { organization, member, memberDevice } = await setUp(play, page, newPage, OWNER, {
      name: "a member who upgraded to user encryption V2",
      upgradeTokenAction: "CreateIfNeeded",
    });
    await requestAdminApproval(memberDevice, member);

    // When the Owner approves all requests
    await approveAllDeviceRequests(page, organization.organizationId);

    // Then the member's device unlocks and decrypts the vault
    await expectMemberDecryptsVault(memberDevice, member);
  });
});
