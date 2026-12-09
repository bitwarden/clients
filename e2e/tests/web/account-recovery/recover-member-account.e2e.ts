import { randomUUID } from "node:crypto";

import { expect, Page } from "@playwright/test";

import { logInToWebVault } from "../../../src/login";
import { test } from "../../../src/seeder/fixtures";
import { Play } from "../../../src/seeder/play";
import {
  AccountRecoveryMember,
  AccountRecoveryOrganization,
  logInAfterAccountRecovery,
  openItemUsername,
  recoverOrganizationMemberAccount,
  seedAccountRecoveryMember,
  seedAccountRecoveryOrganization,
  updateMasterPasswordAfterAccountRecovery,
  upgradeToUserEncryptionV2,
} from "../../../src/web/account-recovery";

// The SDK e2e tests (bitwarden/sdk-internal e2e/wasm) cover the cryptography of each member state
// and the failures. These tests cover the web vault with the real server.

/** Up to four logins, a key rotation and two master password changes. */
const TIMEOUT_MS = 240_000;

async function seed(play: Play) {
  const organization = await seedAccountRecoveryOrganization(play);
  const member = await seedAccountRecoveryMember(play, organization);

  return { organization, member };
}

/**
 * The Owner recovers the member's account. Then the member logs in with the new master password,
 * changes it as the web vault asks, and logs in again.
 */
async function recoverAndLogInAsMember(
  page: Page,
  newPage: () => Promise<Page>,
  organization: AccountRecoveryOrganization,
  member: AccountRecoveryMember,
) {
  const recoveredMasterPassword = randomUUID();
  const changedMasterPassword = randomUUID();

  await logInToWebVault(page, organization.owner);
  await recoverOrganizationMemberAccount(
    page,
    organization.organizationId,
    member,
    recoveredMasterPassword,
  );

  const memberPage = await newPage();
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

test("an Owner recovers the account of a member with a V1 user key", async ({
  page,
  play,
  newPage,
}) => {
  test.setTimeout(TIMEOUT_MS);

  // Given a member enrolled in account recovery
  const { organization, member } = await seed(play);

  // When the Owner recovers the member's account, and the member logs in
  const memberPage = await recoverAndLogInAsMember(page, newPage, organization, member);

  // Then the member decrypts the vault
  await expect(await openItemUsername(memberPage, member)).toHaveValue(member.item.username);
});

test("an Owner recovers the account of a member who upgraded to user encryption V2", async ({
  page,
  play,
  newPage,
}) => {
  test.setTimeout(TIMEOUT_MS);

  // Given a member enrolled in account recovery, upgraded to user encryption V2. The account
  // recovery key holds the V1 user key, and the membership has a V2 upgrade token. The server must
  // have the force-upgrade-v2-encryption flag off: with it on, the Owner's unlock upgrades the
  // account recovery key and removes the V2 upgrade token.
  const { organization, member } = await seed(play);
  const upgradingPage = await newPage();
  await logInToWebVault(upgradingPage, member.account);
  await upgradeToUserEncryptionV2(upgradingPage, member);
  await upgradingPage.close();

  // When the Owner recovers the member's account, and the member logs in
  const memberPage = await recoverAndLogInAsMember(page, newPage, organization, member);

  // Then the member decrypts the vault with the V2 user key
  await expect(await openItemUsername(memberPage, member)).toHaveValue(member.item.username);
});
