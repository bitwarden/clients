import { randomUUID } from "node:crypto";

import { expect, Page, request } from "@playwright/test";

import { Account } from "../credentials";
import { disableFlags, enableFlags, FeatureFlag } from "../feature-flags";
import { LoginPage, logInToWebVault } from "../login";
import { Play } from "../seeder/play";
import {
  OrganizationUserPermissions,
  OrganizationUserScene,
  OrganizationUserStatusType,
  OrganizationUserType,
} from "../seeder/scenes/organization-user.scene";
import { PlanType, SingleOrganizationScene } from "../seeder/scenes/single-organization.scene";
import { seededAccount, SingleUserScene } from "../seeder/scenes/single-user.scene";
import { UserLoginCipherScene } from "../seeder/scenes/user-login-cipher.scene";
import { IS_DEV_SERVER, WEB_VAULT_URL } from "../server";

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

/**
 * The web vault raises a lower PBKDF2 iteration count on login, which changes the master password
 * unlock data while the test works with it.
 */
const KDF_ITERATIONS = 600_000;

/** The server's `Bit.Core.AdminConsole.Enums.PolicyType`, which the public API reads as numbers. */
const PolicyType = Object.freeze({
  SingleOrg: 3,
  ResetPassword: 8,
} as const);
type PolicyType = (typeof PolicyType)[keyof typeof PolicyType];

/** The SDK's `UpgradeTokenAction` for a key rotation. */
export type UpgradeTokenAction = "CreateIfNeeded" | "Skip";

/** The part of the SDK's `PasswordManagerClient` that a V2 upgrade calls. */
type RotatingSdkClient = {
  user_crypto_management(): {
    get_untrusted_organization_public_keys(
      upgradeTokenAction: UpgradeTokenAction,
    ): Promise<{ public_key: string }[]>;
    rotate_user_keys(request: unknown): Promise<void>;
  };
};

/** The page's automation driver, reduced to the `sdk` capability (libs/automation-driver). */
type SdkAutomationWindow = {
  bitwardenAutomationDriver: {
    get(name: "sdk"): {
      forUser(userId: string, fn: (client: RotatingSdkClient) => Promise<void>): Promise<void>;
    };
  };
};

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

  // The SeederApi cannot turn on a policy yet, so the test turns it on through the public API.
  // The account recovery administration policy requires the single organization policy.
  const { organizationId, apiKey } = organization.result;
  await enablePolicy(organizationId, apiKey, PolicyType.SingleOrg, {});
  await enablePolicy(organizationId, apiKey, PolicyType.ResetPassword, {
    autoEnrollEnabled: false,
  });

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

async function enablePolicy(
  organizationId: string,
  apiKey: string,
  type: PolicyType,
  data: Record<string, unknown>,
) {
  const api = await request.newContext({ ignoreHTTPSErrors: IS_DEV_SERVER });
  try {
    const token = await api.post(`${WEB_VAULT_URL}/identity/connect/token`, {
      form: {
        grant_type: "client_credentials",
        scope: "api.organization",
        client_id: `organization.${organizationId}`,
        client_secret: apiKey,
      },
    });
    expect(token.ok(), await token.text()).toBe(true);
    const { access_token } = await token.json();

    const policy = await api.put(`${WEB_VAULT_URL}/api/public/policies/${type}`, {
      headers: { Authorization: `Bearer ${access_token}` },
      data: { enabled: true, data },
    });
    expect(policy.ok(), await policy.text()).toBe(true);
  } finally {
    await api.dispose();
  }
}

/** Opens the login page, once the web vault has attached its automation driver. */
async function openLoginPage(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId(LOGIN_EMAIL_INPUT)).toBeVisible();
}

/**
 * Logs the administrator in with the V2 upgrade off. With it on, the unlock of an Owner or Admin
 * upgrades the members' account recovery keys, which removes their V2 upgrade tokens.
 */
export async function logInAsAdministrator(page: Page, administrator: Account) {
  await openLoginPage(page);
  await disableFlags(page, [FeatureFlag.ForceUpgradeV2Encryption]);
  await logInToWebVault(page, administrator);
}

/**
 * Logs the member in and upgrades the member to user encryption V2 with a key rotation.
 *
 * With `CreateIfNeeded`, the key rotation creates a V2 upgrade token, and the account recovery key
 * keeps the V1 user key until an Owner or Admin upgrades it. With `Skip`, the key rotation creates
 * no V2 upgrade token and re-encrypts the account recovery key with the V2 user key.
 *
 * The web vault's key rotation creates no V2 upgrade token, and the automatic V2 upgrade skips
 * members enrolled in account recovery. So the test calls the SDK through the dev-only `sdk`
 * automation capability, as the background V2 upgrade would. The server signs the member out
 * afterwards.
 */
export async function upgradeToUserEncryptionV2(
  page: Page,
  member: AccountRecoveryMember,
  upgradeTokenAction: UpgradeTokenAction,
) {
  // The SDK reads the flag when the member's client starts, at login.
  await openLoginPage(page);
  await enableFlags(page, [FeatureFlag.ForceUpgradeV2Encryption]);
  await logInToWebVault(page, member.account);

  // `automationDriver` cannot pass the callback, which must run in the page.
  await page.evaluate(
    async ([userId, password, upgradeTokenAction]) => {
      const sdk = (window as unknown as SdkAutomationWindow).bitwardenAutomationDriver.get("sdk");
      await sdk.forUser(userId, async (client) => {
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
    [member.userId, member.account.password, upgradeTokenAction] as const,
  );
}

/** Opens the Members page of the logged-in user. */
export async function openMembersPage(page: Page, organizationId: string) {
  // The v2 table has template ids for its row menus; the default one has none.
  await enableFlags(page, [FeatureFlag.MembersTableV2]);
  await page.goto(`/#/organizations/${organizationId}/members`);
}

/** Opens the options menu of the member's row on the Members page. */
export async function openMemberOptions(page: Page, member: AccountRecoveryMember) {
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
) {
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
export async function newMemberPage(newPage: () => Promise<Page>) {
  const page = await newPage();
  await page.routeWebSocket(NOTIFICATIONS_HUB, (webSocket) => webSocket.close());

  return page;
}

/**
 * Logs the member in with the master password an administrator set. The web vault then asks the
 * member to change it, before it opens the vault.
 */
export async function logInAfterAccountRecovery(page: Page, account: Account) {
  await skipOnboardingDialogs(page);
  await page.goto("/");
  await new LoginPage(page).logIn(account);
  await page.waitForURL(CHANGE_PASSWORD_URL, { timeout: CHANGE_PASSWORD_TIMEOUT_MS });
}

/** Changes the master password on the page the web vault opens after account recovery. */
export async function updateMasterPasswordAfterAccountRecovery(
  page: Page,
  currentMasterPassword: string,
  newMasterPassword: string,
) {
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
  // The submit button has neither a test id nor an id; Enter submits the form.
  await page.locator(NEW_PASSWORD_CONFIRM_INPUT).press("Enter");
  expect((await updated).ok()).toBe(true);

  // A changed master password logs the member out.
  await expect(page.getByTestId(LOGIN_EMAIL_INPUT)).toBeVisible({
    timeout: CHANGE_PASSWORD_TIMEOUT_MS,
  });
}

/** The username field of the member's item, opened through the vault's deep link. */
export async function openItemUsername(page: Page, member: AccountRecoveryMember) {
  await page.goto(`/#/vault?itemId=${member.item.cipherId}`);

  return page.getByTestId(LOGIN_USERNAME);
}
