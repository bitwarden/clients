import { expect } from "@wdio/globals";

import { byTestId, xpathLiteral } from "../../selectors";

import { confirmSimpleDialog } from "./simple-dialog";

/** Prefixes the request's id, e.g. `approvals-cell-item-<id>`. */
const ITEM_CELL = "approvals-cell-item-";
const APPROVE_BUTTON = "approvals-approve-";
const DENY_BUTTON = "approvals-deny-";
const WITHDRAW_BUTTON = "approvals-withdraw-";
const REVOKE_BUTTON = "approvals-revoke-";

const DECIDE_COMMENT_INPUT = "#pam-decide-dialog_textarea_comment";
const DECIDE_CONFIRM_BUTTON = "#pam-decide-dialog_button_confirm";
const WITHDRAW_REASON_INPUT = "#pam-withdraw-approval-dialog_textarea_reason";
const WITHDRAW_CONFIRM_BUTTON = "#pam-withdraw-approval-dialog_button_confirm";

/** The approver's inbox, `/pam/approvals`, listing requests on the shared folders they manage. */
export class ApprovalsPage {
  constructor(private readonly driver: WebdriverIO.Browser) {}

  async goto() {
    await this.driver.url("/#/pam/approvals");
  }

  async approve(itemName: string) {
    await byTestId(this.driver, APPROVE_BUTTON + (await this.requestId(itemName))).click();
    await this.confirmDecision();
  }

  /** Denies the request, which needs a reason. */
  async deny(itemName: string, reason: string) {
    await byTestId(this.driver, DENY_BUTTON + (await this.requestId(itemName))).click();
    await this.driver.$(DECIDE_COMMENT_INPUT).setValue(reason);
    await this.confirmDecision();
  }

  /** Withdraws an approval the requester has not started, which needs a reason. */
  async withdrawApproval(itemName: string, reason: string) {
    await byTestId(this.driver, WITHDRAW_BUTTON + (await this.requestId(itemName))).click();
    await this.driver.$(WITHDRAW_REASON_INPUT).setValue(reason);
    const confirm = this.driver.$(WITHDRAW_CONFIRM_BUTTON);
    await confirm.click();
    await expect(confirm).not.toBeDisplayed();
  }

  /** Ends the requester's running lease, once confirmed. */
  async revoke(itemName: string) {
    const revoke = byTestId(this.driver, REVOKE_BUTTON + (await this.requestId(itemName)));
    await confirmSimpleDialog(this.driver, () => revoke.click());
  }

  /**
   * Reloads the page, which re-reads the requests. Another user's change, such as the requester
   * starting access, reaches an open page only through push notifications.
   */
  async reload() {
    // `refresh` never settles while requests are intercepted to tag them with the play id.
    await this.driver.url("about:blank");
    await this.goto();
  }

  /**
   * The id of the one request listed for the item. Rows are keyed by request id, which a request
   * made through the client hands to no one, so it is read off the item's cell.
   */
  private async requestId(itemName: string): Promise<string> {
    const cells = this.driver.$$(
      `//*[starts-with(@data-testid, "${ITEM_CELL}")][contains(., ${xpathLiteral(itemName)})]`,
    );
    await expect(cells).toBeElementsArrayOfSize(1);
    const testId = await cells[0].getAttribute("data-testid");
    return testId.slice(ITEM_CELL.length);
  }

  private async confirmDecision() {
    const confirm = this.driver.$(DECIDE_CONFIRM_BUTTON);
    await confirm.click();
    await expect(confirm).not.toBeDisplayed();
  }
}
