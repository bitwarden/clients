import { expect } from "@playwright/test";

import { logInToWebVault } from "../../../src/login";
import { test } from "../../../src/seeder/fixtures";
import { TargetSystemsTab, TargetSystemTemplate } from "../../../src/web/pam/rotation";
import { seedPamOrganization } from "../../../src/web/pam/seed";

const OWNER_EMAIL = "jane.doe@example.com";
const SUPPORTED = "Supported";

type KindCase = {
  template: TargetSystemTemplate;
  label: string;
  endingSessionsHint: string;
  name: string;
  renamed: string;
};

const KINDS: KindCase[] = [
  {
    template: "database",
    label: "Database",
    endingSessionsHint:
      "The access connector can end the account's other database sessions after rotation.",
    name: "Billing database",
    renamed: "Billing database replica",
  },
  {
    template: "host-local-admin",
    label: "Linux or Unix host",
    endingSessionsHint:
      "The access connector can sign the account out of the host and stop its processes after rotation.",
    name: "Build server",
    renamed: "Build server 2",
  },
];

for (const kind of KINDS) {
  test(`an owner adds a ${kind.label} target system, whose type survives a rename`, async ({
    page,
    play,
  }) => {
    // Given an organization without target systems
    const { owner, organizationId } = await seedPamOrganization(play, {
      email: OWNER_EMAIL,
      premium: true,
    });
    await logInToWebVault(page, owner);
    const targetSystems = new TargetSystemsTab(page, organizationId);
    await targetSystems.goto();

    // When the owner adds one from the template
    const createPage = await targetSystems.createFromTemplate(kind.template);
    await createPage.name.fill(kind.name);
    await createPage.save();

    // Then the list shows it with its type
    await expect(targetSystems.nameButton(kind.name)).toBeVisible();
    await expect(targetSystems.typeCells).toHaveText([kind.label]);

    // And its page shows the type, and that it ends sessions in its own way
    const saved = await targetSystems.open(kind.name);
    await expect(saved.name).toHaveValue(kind.name);
    await expect(saved.systemType).toContainText(kind.label);
    await expect(saved.endingSessions).toContainText(SUPPORTED);
    await expect(saved.endingSessions).toContainText(kind.endingSessionsHint);

    // When the owner renames it
    await saved.name.fill(kind.renamed);
    await saved.save();

    // Then, read back from the server, it keeps its type and how it ends sessions
    await targetSystems.goto();
    await expect(targetSystems.nameButton(kind.renamed)).toBeVisible();
    await expect(targetSystems.typeCells).toHaveText([kind.label]);
    const renamed = await targetSystems.open(kind.renamed);
    await expect(renamed.name).toHaveValue(kind.renamed);
    await expect(renamed.systemType).toContainText(kind.label);
    await expect(renamed.endingSessions).toContainText(SUPPORTED);
    await expect(renamed.endingSessions).toContainText(kind.endingSessionsHint);
  });
}
