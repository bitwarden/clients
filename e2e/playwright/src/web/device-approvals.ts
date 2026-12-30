import { expect, Page } from "@playwright/test";

import type { LockCapability } from "@bitwarden/automation-driver";
import type { UserId } from "@bitwarden/common/types/guid";

import { automationDriver } from "../automation-driver";
import { Account } from "../credentials";
import { LockScreen } from "../lock-screen";
import { Play } from "../seeder/play";
import {
  MemberDecryptionType,
  OrganizationSsoScene,
} from "../seeder/scenes/organization-sso.scene";

import { AccountRecoveryMember, AccountRecoveryOrganization } from "./account-recovery";

const OPTIONS_BUTTON = "device-approvals-options-button";
const APPROVE_ALL_MENU_ITEM = "device-approvals-approve-all-menu-item";
const REQUEST_OPTIONS_BUTTON = (requestId: string) =>
  `device-approvals-request-options-button-${requestId}`;
const APPROVE_REQUEST_MENU_ITEM = (requestId: string) =>
  `device-approvals-approve-request-menu-item-${requestId}`;

const ADMIN_APPROVAL_REQUESTED_URL = "/#/admin-approval-requested";
const ADMIN_AUTH_REQUEST_PATH = "/auth-requests/admin-request";
const ORGANIZATION_AUTH_REQUESTS_PATH = (organizationId: string) =>
  `/organizations/${organizationId}/auth-requests`;
const VAULT_URL = /#\/vault/;
const UNLOCK_TIMEOUT_MS = 60_000;

/**
 * Turns on SSO with trusted device encryption for the organization, which shows the Device
 * approvals page to its administrators.
 *
 * The server also turns on the require SSO policy, which stops a User or a Custom member from
 * logging in with a master password. Log those members in before this.
 */
export async function seedTrustedDeviceEncryption(
  play: Play,
  organization: AccountRecoveryOrganization,
) {
  await play.scene(
    new OrganizationSsoScene({
      organizationId: organization.organizationId,
      identifier: "device-approvals-sso",
      memberDecryptionType: MemberDecryptionType.TrustedDeviceEncryption,
      authority: "https://sso.example.com",
      clientId: "device-approvals",
      clientSecret: "device-approvals",
    }),
  );
}

/**
 * Locks the member's logged-in device and requests admin approval from it. Returns the id of the
 * admin device request.
 *
 * Without SSO in e2e, the member logs in with the master password instead. The web vault keeps the
 * private key of the request on the device, and uses it when the request is approved.
 */
export async function requestAdminApproval(page: Page, member: AccountRecoveryMember) {
  await automationDriver<LockCapability>(page, "lock").lock(member.userId as UserId);
  await new LockScreen(page).waitUntilShown();

  const created = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith(ADMIN_AUTH_REQUEST_PATH),
  );
  await page.goto(ADMIN_APPROVAL_REQUESTED_URL);
  const response = await created;
  expect(response.ok()).toBe(true);

  return ((await response.json()) as { id: string }).id;
}

/**
 * Locks and unlocks the administrator's logged-in page. The web vault syncs at unlock, which loads
 * the organization's SSO settings.
 */
export async function syncAfterUnlock(page: Page, administrator: Account) {
  const lock = automationDriver<LockCapability>(page, "lock");
  const [user] = await lock.listUsers();
  await lock.lock(user.userId);

  const lockScreen = new LockScreen(page);
  await lockScreen.waitUntilShown();
  await lockScreen.unlockWithMasterPassword(administrator.password);
}

/** Opens the Device approvals page of the logged-in administrator. */
export async function openDeviceApprovalsPage(page: Page, organizationId: string) {
  await page.goto(`/#/organizations/${organizationId}/settings/device-approvals`);
}

/** Approves one admin device request from the Device approvals page. */
export async function approveDeviceRequest(page: Page, organizationId: string, requestId: string) {
  await openDeviceApprovalsPage(page, organizationId);
  await page.getByTestId(REQUEST_OPTIONS_BUTTON(requestId)).click();

  const approved = waitForApproval(
    page,
    `${ORGANIZATION_AUTH_REQUESTS_PATH(organizationId)}/${requestId}`,
  );
  await page.getByTestId(APPROVE_REQUEST_MENU_ITEM(requestId)).click();
  await approved;
}

/** Approves every pending admin device request from the Device approvals page. */
export async function approveAllDeviceRequests(page: Page, organizationId: string) {
  await openDeviceApprovalsPage(page, organizationId);
  await page.getByTestId(OPTIONS_BUTTON).click();

  const approved = waitForApproval(page, ORGANIZATION_AUTH_REQUESTS_PATH(organizationId));
  await page.getByTestId(APPROVE_ALL_MENU_ITEM).click();
  await approved;
}

/**
 * Reloads the member's device on the admin approval page, which unlocks it with the approved
 * request and opens the vault.
 */
export async function unlockWithAdminApproval(page: Page) {
  await page.reload();
  await page.waitForURL(VAULT_URL, { timeout: UNLOCK_TIMEOUT_MS });
}

/** The server returns no body when it approves. */
async function waitForApproval(page: Page, path: string) {
  const response = await page.waitForResponse(
    (response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(path),
  );
  expect(response.status()).toBe(200);
}
