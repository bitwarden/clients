import { browser, expect } from "@wdio/globals";

import { Account } from "../../../src/credentials";
import { logInToWebVault } from "../../../src/login";
import { usePlay } from "../../../src/seeder/fixtures";
import { Play } from "../../../src/seeder/play";
import { useFreshSession } from "../../../src/web/fixtures";
import { ApprovalsPage } from "../../../src/web/pam/approvals";
import { GatedItem } from "../../../src/web/pam/gated-item";
import { seedGatedItem, seedPamMember, seedPamOrganization } from "../../../src/web/pam/seed";

const REASON = "Rotating the replica's certificates";
const DENIAL = "Use the staging replica instead";
const WITHDRAWAL = "The maintenance window moved to Friday";

/** A member who has asked for a governed item under a rule an approver decides, logged in. */
async function requestApproval(play: Play) {
  const organization = await seedPamOrganization(play);
  const member = await seedPamMember(play, organization);
  const seeded = await seedGatedItem(play, organization, member, { requireHumanApproval: true });

  await logInToWebVault(browser, member.account);
  const item = new GatedItem(browser, seeded.cipherId);
  await item.open();
  await item.requestAccess(REASON);
  await expect(item.pendingCard).toBeDisplayed();

  return { owner: organization.owner, item, seeded };
}

/** The owner's Approvals page, in a browser of their own beside the member's. */
async function openApprovals(newBrowser: () => Promise<WebdriverIO.Browser>, owner: Account) {
  const ownerBrowser = await newBrowser();
  await logInToWebVault(ownerBrowser, owner);
  const approvals = new ApprovalsPage(ownerBrowser);
  await approvals.goto();

  return approvals;
}

describe("human approval", () => {
  useFreshSession();
  const seeding = usePlay();

  it("an approver approves a request, and the member starts access", async () => {
    // Given a member's pending request
    const { owner, item, seeded } = await requestApproval(seeding.play);
    await expect(item.passwordField).not.toBeDisplayed();

    // When the owner approves it
    const approvals = await openApprovals(seeding.newBrowser, owner);
    await approvals.approve(seeded.name);

    // Then the member can start access, and sees the password
    await item.reopen();
    await expect(item.approvedCard).toBeDisplayed();
    await item.startAccess();
    await expect(item.activeLeaseCard).toBeDisplayed();
    await item.revealPassword();
    await expect(item.revealedPassword).toHaveText(expect.stringContaining(seeded.password));
  });

  it("an approver denies a request", async () => {
    // Given a member's pending request
    const { owner, item, seeded } = await requestApproval(seeding.play);

    // When the owner denies it, with a reason
    const approvals = await openApprovals(seeding.newBrowser, owner);
    await approvals.deny(seeded.name, DENIAL);

    // Then the member has no access, and can ask again
    await item.reopen();
    await expect(item.requestCard).toBeDisplayed();
    await expect(item.passwordField).not.toBeDisplayed();
  });

  it("a member withdraws a pending request", async () => {
    // Given a member's pending request
    const { item } = await requestApproval(seeding.play);

    // When the member withdraws it
    await item.cancelRequest();

    // Then it is no longer pending, and the member can ask again
    await expect(item.pendingCard).not.toBeDisplayed();
    await expect(item.requestCard).toBeDisplayed();
  });

  it("an approver withdraws an approval the member has not started", async () => {
    // Given a member's request the owner approved
    const { owner, item, seeded } = await requestApproval(seeding.play);
    const approvals = await openApprovals(seeding.newBrowser, owner);
    await approvals.approve(seeded.name);

    // When the owner withdraws the approval, with a reason
    await approvals.withdrawApproval(seeded.name, WITHDRAWAL);

    // Then the member cannot start access, and can ask again
    await item.reopen();
    await expect(item.requestCard).toBeDisplayed();
    await expect(item.approvedCard).not.toBeDisplayed();
    await expect(item.passwordField).not.toBeDisplayed();
  });

  it("an approver revokes a member's running access", async () => {
    // Given a member holding a lease the owner approved
    const { owner, item, seeded } = await requestApproval(seeding.play);
    const approvals = await openApprovals(seeding.newBrowser, owner);
    await approvals.approve(seeded.name);
    await item.reopen();
    await item.startAccess();
    await expect(item.passwordField).toBeDisplayed();

    // When the owner revokes it
    await approvals.reload();
    await approvals.revoke(seeded.name);

    // Then the password is withheld again, and the member can ask again
    await item.reopen();
    await expect(item.requestCard).toBeDisplayed();
    await expect(item.activeLeaseCard).not.toBeDisplayed();
    await expect(item.passwordField).not.toBeDisplayed();
  });
});
