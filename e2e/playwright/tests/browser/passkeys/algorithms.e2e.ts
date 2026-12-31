import { Page } from "@playwright/test";

import { expect, test as base } from "../../../src/browser/fixtures";
import {
  deletePasskeyItems,
  openPasskeyPopout,
  pickOnlyPasskey,
  savePasskeyAsNewLogin,
  showPasskeyPromptsInPopout,
} from "../../../src/browser/passkey-popout";
import { RelyingPartyPage } from "../../../src/browser/relying-party/page";
import { CoseAlgorithm, RelyingParty, Verdict } from "../../../src/browser/relying-party/server";
import { disableFlags, enableFlags, FeatureFlag } from "../../../src/feature-flags";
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

  /**
   * The relying party's page, with the extension logged in, ES384, ES512, and
   * ML-DSA creation on, and no passkeys for the site.
   */
  site: async ({ context, popup, relyingParty }, use) => {
    const login = new LoginPage(popup);
    await login.logIn();
    await login.waitForVault(VAULT_URL);
    await enableFlags(popup, [
      FeatureFlag.P384Passkeys,
      FeatureFlag.P521Passkeys,
      FeatureFlag.MlDsaPasskeys,
    ]);
    await deletePasskeyItems(context, RP_ID);
    await showPasskeyPromptsInPopout(context);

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
    title: "category 2 (ML-DSA-44)",
    offered: [CoseAlgorithm.MLDSA44],
    expected: CoseAlgorithm.MLDSA44,
  },
  {
    title: "category 2 (ML-DSA-65)",
    offered: [CoseAlgorithm.MLDSA65],
    expected: CoseAlgorithm.MLDSA65,
  },
  {
    title: "category 2 (ML-DSA-87)",
    offered: [CoseAlgorithm.MLDSA87],
    expected: CoseAlgorithm.MLDSA87,
  },
  {
    title: "category 2 over category 1, whatever the RP's order",
    offered: [CoseAlgorithm.ES256, CoseAlgorithm.ES384],
    expected: CoseAlgorithm.ES384,
  },
  {
    title: "category 2 in order",
    offered: [CoseAlgorithm.ES512, CoseAlgorithm.ES384],
    expected: CoseAlgorithm.ES512,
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

const fallbacks = [
  { flag: FeatureFlag.P384Passkeys, offered: CoseAlgorithm.ES384 },
  { flag: FeatureFlag.P521Passkeys, offered: CoseAlgorithm.ES512 },
  { flag: FeatureFlag.MlDsaPasskeys, offered: CoseAlgorithm.MLDSA44 },
];

for (const { flag, offered } of fallbacks) {
  test(`falls back to ES256 when ${flag} is off`, async ({
    context,
    popup,
    relyingParty,
    site,
  }) => {
    // Given the flag is off, and a relying party that prefers the algorithm it gates
    await disableFlags(popup, [flag]);
    relyingParty.algorithms = [offered, CoseAlgorithm.ES256];

    // When the user saves a new passkey for the site
    const savePopout = await openPasskeyPopout(context, () =>
      site.click(`#${RelyingPartyPage.Register}`),
    );
    await savePasskeyAsNewLogin(savePopout);

    // Then the passkey uses ES256
    expect(await verdict(site)).toEqual({ verified: true, alg: CoseAlgorithm.ES256 });
  });
}
