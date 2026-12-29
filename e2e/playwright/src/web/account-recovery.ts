import { randomUUID } from "node:crypto";

import { expect, Locator, Page } from "@playwright/test";

import { PolicyType } from "@bitwarden/sdk-internal";

import { Account } from "../credentials";
import { enableFlags, FeatureFlag } from "../feature-flags";
import { LoginPage, openLoginPage } from "../login";
import { Play } from "../seeder/play";
import { OrganizationPolicyScene } from "../seeder/scenes/organization-policy.scene";
import {
  OrganizationUserPermissions,
  OrganizationUserScene,
  OrganizationUserStatusType,
  OrganizationUserType,
} from "../seeder/scenes/organization-user.scene";
import { PlanType, SingleOrganizationScene } from "../seeder/scenes/single-organization.scene";
import { seededAccount, SingleUserScene } from "../seeder/scenes/single-user.scene";
import { UserLoginCipherScene } from "../seeder/scenes/user-login-cipher.scene";

import { skipOnboardingDialogs } from "./onboarding";

const MEMBERS_OPTIONS_BUTTON = (organizationUserId: string) =>
  `#members-v2_button_options-${organizationUserId}`;
const MEMBERS_EDIT_MENU_ITEM = (organizationUserId: string) =>
  `#members-v2_menu-item_edit-member-${organizationUserId}`;
const MEMBERS_RECOVER_ACCOUNT_MENU_ITEM = (organizationUserId: string) =>
  `#members-v2_menu-item_recover-account-${organizationUserId}`;
const MEMBERS_RECOVER_ACCOUNT_BUTTON = (organizationUserId: string) =>
  `#members-v2_button_recover-account-${organizationUserId}`;
const CURRENT_PASSWORD_INPUT = "#input-password-form_current-password";
const NEW_PASSWORD_INPUT = "#input-password-form_new-password";
const NEW_PASSWORD_CONFIRM_INPUT = "#input-password-form_new-password-confirm";
const CHECK_FOR_BREACHES_CHECKBOX = "#input-password-form_check-for-breaches";
const SAVE_BUTTON = "account-recovery-dialog-save-button";
const LOGIN_EMAIL_INPUT = "login-email-input";
const LOGIN_USERNAME = "login-username";

/** Where the web vault sends a member whose master password an administrator set. */
const CHANGE_PASSWORD_URL = /#\/change-password/;
const CHANGE_PASSWORD_TIMEOUT_MS = 60_000;
const UPDATE_TEMP_PASSWORD_PATH = "/accounts/update-temp-password";
/** The SignalR hub the web vault receives push notifications from, e.g. `ws://localhost:61840/hub`. */
const NOTIFICATIONS_HUB = /\/hub(\?|$)/;
/** Where the SDK encrypted migrator sends the upgraded account recovery keys. */
const V2_UPGRADES_PATH = (organizationId: string) =>
  `/organizations/${organizationId}/users/keys/v2-upgrades`;
/** The SDK encrypted migrator runs 5 seconds after an unlock. */
const ACCOUNT_RECOVERY_KEY_UPGRADE_TIMEOUT_MS = 30_000;

/** `PBKDF2KdfConfig.ITERATIONS.defaultValue`, which e2e cannot import from @bitwarden/legacy-crypto. */
const KDF_ITERATIONS = 600_000;

export type AccountRecoveryOrganization = {
  owner: Account;
  organizationId: string;
  organizationKeyB64: string;
};

export type AccountRecoveryMember = {
  account: Account;
  userId: string;
  organizationUserId: string;
  /** A login item in the member's individual vault, encrypted with the member's user key. */
  item: { cipherId: string; username: string };
};

/** The items of the options menu of a member's row on the Members page. */
export type MemberOptions = {
  edit: Locator;
  recoverAccount: Locator;
};

/**
 * An organization on the Enterprise plan with the account recovery administration policy turned
 * on, and its Owner.
 */
export async function seedAccountRecoveryOrganization(
  play: Play,
): Promise<AccountRecoveryOrganization> {
  const owner = await play.scene(
    new SingleUserScene({
      email: "account-recovery-owner@example.com",
      password: randomUUID(),
      kdfIterations: KDF_ITERATIONS,
    }),
  );
  const organization = await play.scene(
    new SingleOrganizationScene({
      ownerUserId: owner.result.userId,
      planType: PlanType.EnterpriseAnnually,
      name: "Account recovery org",
      domain: "account-recovery.example.com",
      seats: 5,
    }),
  );

  // The account recovery administration policy requires the single organization policy.
  const { organizationId } = organization.result;
  await play.scene(
    new OrganizationPolicyScene({ organizationId, type: PolicyType.SingleOrg, enabled: true }),
  );
  await play.scene(
    new OrganizationPolicyScene({
      organizationId,
      type: PolicyType.ResetPassword,
      enabled: true,
      policySettings: { autoEnrollEnabled: false },
    }),
  );

  return {
    owner: seededAccount(owner),
    organizationId,
    organizationKeyB64: organization.result.organizationKeyB64,
  };
}

/** A confirmed Admin or Custom member of `organization`, not enrolled in account recovery. */
export async function seedAccountRecoveryAdministrator(
  play: Play,
  organization: AccountRecoveryOrganization,
  type: OrganizationUserType,
  permissions?: OrganizationUserPermissions,
): Promise<Account> {
  const user = await play.scene(
    new SingleUserScene({
      email: "account-recovery-administrator@example.com",
      password: randomUUID(),
      kdfIterations: KDF_ITERATIONS,
    }),
  );
  await play.scene(
    new OrganizationUserScene({
      userId: user.result.userId,
      organizationId: organization.organizationId,
      organizationKeyB64: organization.organizationKeyB64,
      organizationUserType: type,
      organizationUserStatusType: OrganizationUserStatusType.Confirmed,
      permissions,
    }),
  );

  return seededAccount(user);
}

/**
 * A confirmed User of `organization` with a V1 user key and a login item in the member's
 * individual vault. The member is enrolled in account recovery unless `enrolled` is false.
 */
export async function seedAccountRecoveryMember(
  play: Play,
  organization: AccountRecoveryOrganization,
  { enrolled }: { enrolled: boolean } = { enrolled: true },
): Promise<AccountRecoveryMember> {
  const user = await play.scene(
    new SingleUserScene({
      email: "account-recovery-member@example.com",
      password: randomUUID(),
      kdfIterations: KDF_ITERATIONS,
    }),
  );
  const username = "account-recovery-member-login";
  const item = await play.scene(
    new UserLoginCipherScene({
      userId: user.result.userId,
      userKeyB64: user.result.decryptedKeyB64,
      name: "Account recovery item",
      username,
    }),
  );
  const membership = await play.scene(
    new OrganizationUserScene({
      userId: user.result.userId,
      organizationId: organization.organizationId,
      organizationKeyB64: organization.organizationKeyB64,
      organizationUserType: OrganizationUserType.User,
      organizationUserStatusType: OrganizationUserStatusType.Confirmed,
      userKeyB64: enrolled ? user.result.decryptedKeyB64 : undefined,
    }),
  );

  return {
    account: seededAccount(user),
    userId: user.result.userId,
    organizationUserId: membership.result.organizationUserId,
    item: { cipherId: item.result.cipherId, username },
  };
}

/**
 * Waits for the SDK encrypted migrator of `page` to upgrade the pending account recovery keys of
 * `organizationId`. Call it before the login of the Owner or Admin whose unlock starts the
 * migrator.
 */
export function waitForAccountRecoveryKeyUpgrade(
  page: Page,
  organizationId: string,
): Promise<void> {
  return page
    .waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith(V2_UPGRADES_PATH(organizationId)),
      { timeout: ACCOUNT_RECOVERY_KEY_UPGRADE_TIMEOUT_MS },
    )
    .then((response) => expect(response.ok()).toBe(true));
}

/** Opens the Members page of the logged-in user. */
export async function openMembersPage(page: Page, organizationId: string): Promise<void> {
  // The v2 table has template ids for its row menus; the default one has none.
  await enableFlags(page, [FeatureFlag.MembersTableV2]);
  await page.goto(`/#/organizations/${organizationId}/members`);
}

/** Opens the options menu of the member's row on the Members page. */
export async function openMemberOptions(
  page: Page,
  member: AccountRecoveryMember,
): Promise<MemberOptions> {
  await page.locator(MEMBERS_OPTIONS_BUTTON(member.organizationUserId)).click();

  return {
    edit: page.locator(MEMBERS_EDIT_MENU_ITEM(member.organizationUserId)),
    recoverAccount: page.locator(MEMBERS_RECOVER_ACCOUNT_MENU_ITEM(member.organizationUserId)),
  };
}

/** Sets a new master password for `member` from the Members page of the logged-in administrator. */
export async function recoverOrganizationMemberAccount(
  page: Page,
  organizationId: string,
  member: AccountRecoveryMember,
  newMasterPassword: string,
): Promise<void> {
  await openMembersPage(page, organizationId);

  // Without the permission to manage users, the row has a Recover button instead of the options
  // menu.
  const options = page.locator(MEMBERS_OPTIONS_BUTTON(member.organizationUserId));
  const recoverButton = page.locator(MEMBERS_RECOVER_ACCOUNT_BUTTON(member.organizationUserId));
  await expect(options.or(recoverButton)).toBeVisible();
  if (await recoverButton.isVisible()) {
    await recoverButton.click();
  } else {
    await (await openMemberOptions(page, member)).recoverAccount.click();
  }

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.locator(NEW_PASSWORD_INPUT).fill(newMasterPassword);
  await page.locator(NEW_PASSWORD_CONFIRM_INPUT).fill(newMasterPassword);
  await page.getByTestId(SAVE_BUTTON).click();
  await expect(dialog).toBeHidden();
}

/**
 * Opens a page for the member that does not connect to the notifications hub.
 *
 * The server pushes a logout to the member's sessions after the account recovery, and again after
 * the member changes the master password. It can deliver the push seconds later, to the session of
 * the next login, which logs the member out mid-test.
 */
export async function newMemberPage(newPage: () => Promise<Page>): Promise<Page> {
  const page = await newPage();
  await page.routeWebSocket(NOTIFICATIONS_HUB, (webSocket) => webSocket.close());

  return page;
}

/**
 * Logs the member in with the master password an administrator set. The web vault then asks the
 * member to change it, before it opens the vault.
 */
export async function logInAfterAccountRecovery(page: Page, account: Account): Promise<void> {
  await skipOnboardingDialogs(page);
  await openLoginPage(page);
  await new LoginPage(page).logIn(account);
  await page.waitForURL(CHANGE_PASSWORD_URL, { timeout: CHANGE_PASSWORD_TIMEOUT_MS });
}

/** Changes the master password on the page the web vault opens after account recovery. */
export async function updateMasterPasswordAfterAccountRecovery(
  page: Page,
  currentMasterPassword: string,
  newMasterPassword: string,
): Promise<void> {
  await page.locator(CURRENT_PASSWORD_INPUT).fill(currentMasterPassword);
  await page.locator(NEW_PASSWORD_INPUT).fill(newMasterPassword);
  await page.locator(NEW_PASSWORD_CONFIRM_INPUT).fill(newMasterPassword);
  // The breach check calls an external service.
  await page.locator(CHECK_FOR_BREACHES_CHECKBOX).uncheck();
  const updated = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      new URL(response.url()).pathname.endsWith(UPDATE_TEMP_PASSWORD_PATH),
    { timeout: CHANGE_PASSWORD_TIMEOUT_MS },
  );
  await page.locator(NEW_PASSWORD_CONFIRM_INPUT).press("Enter");
  expect((await updated).ok()).toBe(true);

  // A changed master password logs the member out.
  await expect(page.getByTestId(LOGIN_EMAIL_INPUT)).toBeVisible({
    timeout: CHANGE_PASSWORD_TIMEOUT_MS,
  });
}

/** The username field of the member's item, opened through the vault's deep link. */
export async function openItemUsername(
  page: Page,
  member: AccountRecoveryMember,
): Promise<Locator> {
  await page.goto(`/#/vault?itemId=${member.item.cipherId}`);

  return page.getByTestId(LOGIN_USERNAME);
}
