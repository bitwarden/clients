import { Page } from "@playwright/test";

import { expect, test as base } from "../../../src/browser/fixtures";
import {
  deletePasskeyItems,
  openPasskeyPopout,
  pickOnlyPasskey,
  savePasskeyAsNewLogin,
} from "../../../src/browser/passkey-popout";
import { RelyingPartyPage } from "../../../src/browser/relying-party/page";
import { CoseAlgorithm, RelyingParty, Verdict } from "../../../src/browser/relying-party/server";
import { LoginPage } from "../../../src/login";

// The popup redirects to a tab route (/tabs/vault or /tabs/current) once unlocked.
const VAULT_URL = /#\/tabs\//;
const RP_ID = "localhost";

const test = base.extend<{ relyingParty: RelyingParty; site: Page }>({
  relyingParty: async ({}, use) => {
    const relyingParty = await RelyingParty.start();
    await use(relyingParty);
    await relyingParty.close();
  },

  /** The relying party's page, with the extension logged in and no passkeys for the site. */
  site: async ({ context, popup, relyingParty }, use) => {
    const login = new LoginPage(popup);
    await login.logIn();
    await login.waitForVault(VAULT_URL);
    await deletePasskeyItems(context, RP_ID);

    const site = await context.newPage();
    await site.goto(relyingParty.origin);

    await use(site);

    await deletePasskeyItems(context, RP_ID);
  },
});

async function verdict(site: Page): Promise<Verdict> {
  const result = site.locator(`#${RelyingPartyPage.Result}`);
  await expect(result).not.toBeEmpty();
  return JSON.parse((await result.textContent()) ?? "");
}

const cases = [
  {
    title: "category 1 (ES256)",
    offered: [CoseAlgorithm.ES256],
    expected: CoseAlgorithm.ES256,
  },
  {
    title: "category 2 (ES384)",
    offered: [CoseAlgorithm.ES384],
    expected: CoseAlgorithm.ES384,
  },
  {
    title: "category 2 over category 1, whatever the RP's order",
    offered: [CoseAlgorithm.ES256, CoseAlgorithm.ES384],
    expected: CoseAlgorithm.ES384,
  },
];

for (const { title, offered, expected } of cases) {
  test(`registers and signs in with a passkey: ${title}`, async ({
    context,
    relyingParty,
    site,
  }) => {
    // Given a relying party that offers these algorithms
    relyingParty.algorithms = offered;

    // When the user saves a new passkey for the site
    const savePopout = await openPasskeyPopout(context, () =>
      site.click(`#${RelyingPartyPage.Register}`),
    );
    await savePasskeyAsNewLogin(savePopout);

    // Then the relying party verifies the registration with the expected algorithm
    expect(await verdict(site)).toEqual({ verified: true, alg: expected });

    // When the user signs in with it
    const pickPopout = await openPasskeyPopout(context, () =>
      site.click(`#${RelyingPartyPage.SignIn}`),
    );
    await pickOnlyPasskey(pickPopout);

    // Then the relying party verifies the assertion
    expect(await verdict(site)).toEqual({ verified: true, alg: expected });
  });
}
