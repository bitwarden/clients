import { browser, expect } from "@wdio/globals";

import { logInToWebVault } from "../../../src/login";
import { poll } from "../../../src/poll";
import { usePlay } from "../../../src/seeder/fixtures";
import { Play } from "../../../src/seeder/play";
import { OrganizationAccessRuleScene } from "../../../src/seeder/scenes/organization-access-rule.scene";
import { OrganizationCollectionScene } from "../../../src/seeder/scenes/organization-collection.scene";
import { useFreshSession } from "../../../src/web/fixtures";
import { AccessRulesPage } from "../../../src/web/pam/access-rules";
import { seedPamOrganization } from "../../../src/web/pam/seed";

const SHARED_FOLDER = "Production servers";
const RULE = "Production break-glass";

/** The owner of an organization with PAM, holding one shared folder. */
async function seedPamOwner(play: Play) {
  const { owner, organizationId, organizationKeyB64 } = await seedPamOrganization(play);
  const sharedFolder = await play.scene(
    new OrganizationCollectionScene({ organizationId, organizationKeyB64, name: SHARED_FOLDER }),
  );

  return {
    account: owner,
    organizationId,
    sharedFolderId: sharedFolder.result.collectionId,
  };
}

describe("access rules", () => {
  useFreshSession();
  const seeding = usePlay();

  it("creates a rule governing a shared folder", async () => {
    // Given an organization with a shared folder and no access rules
    const { account, organizationId } = await seedPamOwner(seeding.play);
    await logInToWebVault(browser, account);

    const accessRules = new AccessRulesPage(browser);
    await accessRules.goto(organizationId);
    await expect(accessRules.emptyState).toBeDisplayed();

    // When the owner creates a rule over the shared folder
    const editPage = await accessRules.createFromEmptyState();
    await editPage.name.setValue(RULE);
    await editPage.addSharedFolder(SHARED_FOLDER);
    await editPage.save();

    // Then the list shows the rule, active, governing that folder
    await expect(accessRules.activeBadge(RULE)).toBeDisplayed();
    await accessRules.sharedFoldersBadge(RULE).moveTo();
    await poll(
      () => accessRules.sharedFoldersDescription(RULE),
      (description) => description === SHARED_FOLDER,
      { message: "the shared folders badge to describe the shared folder" },
    );
  });

  it("renames a rule and describes it", async () => {
    // Given a rule over the shared folder
    const { account, organizationId, sharedFolderId } = await seedPamOwner(seeding.play);
    await seeding.play.scene(
      new OrganizationAccessRuleScene({
        organizationId,
        name: RULE,
        collectionIds: [sharedFolderId],
      }),
    );
    await logInToWebVault(browser, account);

    const accessRules = new AccessRulesPage(browser);
    await accessRules.goto(organizationId);

    // When the owner renames it and adds a description
    const renamed = "Production on-call";
    const description = "Granted to whoever holds the pager.";
    const editPage = await accessRules.openRule(RULE);
    await expect(editPage.name).toHaveValue(RULE);
    await editPage.name.setValue(renamed);
    await editPage.description.setValue(description);
    await editPage.save();

    // Then the list shows it under the new name only, and the rule kept the description
    await expect(accessRules.row(renamed)).toBeDisplayed();
    await expect(accessRules.row(RULE)).not.toExist();
    await expect(accessRules.row(renamed)).toHaveText(expect.stringContaining(description));
  });

  it("deactivates a rule once confirmed", async () => {
    // Given an active rule over the shared folder
    const { account, organizationId, sharedFolderId } = await seedPamOwner(seeding.play);
    await seeding.play.scene(
      new OrganizationAccessRuleScene({
        organizationId,
        name: RULE,
        collectionIds: [sharedFolderId],
      }),
    );
    await logInToWebVault(browser, account);

    const accessRules = new AccessRulesPage(browser);
    await accessRules.goto(organizationId);
    await expect(accessRules.activeBadge(RULE)).toBeDisplayed();

    // When the owner deactivates it and confirms
    await accessRules.deactivate(RULE);

    // Then the rule shows as inactive
    await expect(accessRules.inactiveBadge(RULE)).toBeDisplayed();
    await expect(accessRules.activeBadge(RULE)).not.toExist();
  });

  it("deletes a rule once confirmed", async () => {
    // Given the organization's only rule
    const { account, organizationId, sharedFolderId } = await seedPamOwner(seeding.play);
    await seeding.play.scene(
      new OrganizationAccessRuleScene({
        organizationId,
        name: RULE,
        collectionIds: [sharedFolderId],
      }),
    );
    await logInToWebVault(browser, account);

    const accessRules = new AccessRulesPage(browser);
    await accessRules.goto(organizationId);
    await expect(accessRules.row(RULE)).toBeDisplayed();

    // When the owner deletes it and confirms
    await accessRules.delete(RULE);

    // Then the list is back to its empty state
    await expect(accessRules.emptyState).toBeDisplayed();
  });
});
