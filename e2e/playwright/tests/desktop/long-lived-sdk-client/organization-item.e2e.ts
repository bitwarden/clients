import { mergeTests } from "@playwright/test";

import { expect, test as desktopTest } from "../../../src/desktop/fixtures";
import { lockAll, LockOutcome } from "../../../src/desktop/lock";
import { LockScreen } from "../../../src/lock-screen";
import { LoginPage } from "../../../src/login";
import { enableLongLivedClient } from "../../../src/long-lived-client";
import { test as seederTest } from "../../../src/seeder/fixtures";
import { seedOrganizationItem } from "../../../src/seeder/organization-item";
import { skipOnboardingDialogs } from "../../../src/web/onboarding";

const test = mergeTests(desktopTest, seederTest);

const VAULT_URL = /#\/vault/;

test("decrypts an organization item after unlocking", async ({ app, window, play }) => {
  // Given the owner of an organization holding an item, logged in with the long-lived client on
  const item = await seedOrganizationItem(play);
  await enableLongLivedClient(window);
  const login = new LoginPage(window);
  await login.logIn(item.owner);
  await login.waitForVault(VAULT_URL);

  // When the owner locks, which reloads the renderer, and unlocks
  const lockedWindow = await lockAll(app, window, LockOutcome.Reload);
  await skipOnboardingDialogs(lockedWindow);
  await new LockScreen(lockedWindow).unlockWithMasterPassword(item.owner.password);
  await new LoginPage(lockedWindow).waitForVault(VAULT_URL);

  // Then the vault lists the organization's item under its decrypted name
  await expect(lockedWindow.getByText(item.name).first()).toBeVisible();
});
