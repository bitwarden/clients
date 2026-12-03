import { browser, expect } from "@wdio/globals";

import { logInToWebVault } from "../../../src/login";
import { usePlay } from "../../../src/seeder/fixtures";
import { useFreshSession } from "../../../src/web/fixtures";
import { GatedItem } from "../../../src/web/pam/gated-item";
import { seedGatedItem, seedPamMember, seedPamOrganization } from "../../../src/web/pam/seed";

const REASON = "Rotating the replica's certificates";

describe("automatic approval", () => {
  useFreshSession();
  const seeding = usePlay();

  it("a member requests access to a governed item, starts it, and sees its password", async () => {
    // Given a member who can read a governed item, without access to it yet
    const organization = await seedPamOrganization(seeding.play);
    const member = await seedPamMember(seeding.play, organization);
    const seeded = await seedGatedItem(seeding.play, organization, member);
    await logInToWebVault(browser, member.account);

    const item = new GatedItem(browser, seeded.cipherId);
    await item.open();
    await expect(item.requestCard).toBeDisplayed();
    await expect(item.passwordField).not.toBeDisplayed();

    // When the member requests access, which the rule approves on its own
    await item.requestAccess(REASON);

    // Then the request is approved, and starting access shows the password
    await expect(item.approvedCard).toBeDisplayed();
    await expect(item.passwordField).not.toBeDisplayed();
    await item.startAccess();
    await expect(item.activeLeaseCard).toBeDisplayed();
    await item.revealPassword();
    await expect(item.revealedPassword).toHaveText(expect.stringContaining(seeded.password));
  });

  it("a member ends their access early", async () => {
    // Given a member holding a lease on a governed item
    const organization = await seedPamOrganization(seeding.play);
    const member = await seedPamMember(seeding.play, organization);
    const seeded = await seedGatedItem(seeding.play, organization, member);
    await logInToWebVault(browser, member.account);

    const item = new GatedItem(browser, seeded.cipherId);
    await item.open();
    await item.requestAccess(REASON);
    await item.startAccess();
    await expect(item.passwordField).toBeDisplayed();

    // When the member ends it
    await item.endAccess();

    // Then the password is withheld again, and the member can request access anew
    await expect(item.requestCard).toBeDisplayed();
    await expect(item.passwordField).not.toBeDisplayed();
  });

  it("a member without a PAM license cannot request access", async () => {
    // Given a member without a PAM license who can read a governed item
    const organization = await seedPamOrganization(seeding.play);
    const member = await seedPamMember(seeding.play, organization, { accessPam: false });
    const seeded = await seedGatedItem(seeding.play, organization, member);
    await logInToWebVault(browser, member.account);

    // When the member opens the item
    const item = new GatedItem(browser, seeded.cipherId);
    await item.open();

    // Then it explains the license is missing, and offers no request
    await expect(item.unlicensedCard).toBeDisplayed();
    await expect(item.requestAccessButton).not.toBeDisplayed();
    await expect(item.passwordField).not.toBeDisplayed();
  });
});
