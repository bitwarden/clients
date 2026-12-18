import { expect } from "@playwright/test";

import { test } from "../../../src/seeder/fixtures";
import { seedOrganizationItem } from "../../../src/seeder/organization-item";
import { lockAndUnlock, logInWithLongLivedClient } from "../../../src/web/long-lived-client";
import { VaultItem } from "../../../src/web/vault-item";

test("decrypts an organization item after unlocking", async ({ page, play }) => {
  // Given the owner of an organization holding an item, logged in with the long-lived client on
  const item = await seedOrganizationItem(play);
  await logInWithLongLivedClient(page, item.owner);

  // When the owner locks and unlocks
  await lockAndUnlock(page, item.owner.password);

  // Then the organization's item opens, and shows its password
  const vaultItem = new VaultItem(page, item.cipherId);
  await vaultItem.open();
  await vaultItem.revealPassword();
  await expect(vaultItem.revealedPassword).toContainText(item.password);
});
