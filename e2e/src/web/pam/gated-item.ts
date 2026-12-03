import { expect } from "@wdio/globals";
import { Key } from "webdriverio";

import { byTestId, DIALOG } from "../../selectors";

import { confirmSimpleDialog } from "./simple-dialog";

const REQUEST_CARD = "cipher-view-banner-request";
const UNLICENSED_CARD = "cipher-view-banner-unlicensed";
const PENDING_CARD = "cipher-view-banner-pending";
const APPROVED_CARD = "cipher-view-banner-approved";
const ACTIVE_LEASE_CARD = "cipher-view-banner-active";
const REQUEST_TOGGLE_BUTTON = "#pam-cipher-view-banner_button_request-toggle";
const AUTOMATIC_REASON_INPUT = "#pam-cipher-view-banner_textarea_automatic-reason";
const HUMAN_REASON_INPUT = "#pam-cipher-view-banner_textarea_human-reason";
const REQUEST_SUBMIT_BUTTON = "#pam-cipher-view-banner_button_request-submit";
const CANCEL_REQUEST_BUTTON = "#pam-cipher-view-banner_button_cancel";
const START_ACCESS_BUTTON = "#pam-cipher-view-banner_button_start";
const END_LEASE_BUTTON = "#pam-cipher-view-banner_button_end";

const PASSWORD_FIELD = "login-password";
const PASSWORD_TOGGLE = "toggle-password";
const REVEALED_PASSWORD = "login-password-color";

/**
 * An item in a shared folder an access rule governs, opened from the web vault. The PAM banner
 * above its fields shows the member's access, and offers to request it.
 */
export class GatedItem {
  constructor(
    private readonly driver: WebdriverIO.Browser,
    private readonly cipherId: string,
  ) {}

  get requestCard() {
    return byTestId(this.driver, REQUEST_CARD);
  }

  get unlicensedCard() {
    return byTestId(this.driver, UNLICENSED_CARD);
  }

  get pendingCard() {
    return byTestId(this.driver, PENDING_CARD);
  }

  get approvedCard() {
    return byTestId(this.driver, APPROVED_CARD);
  }

  get activeLeaseCard() {
    return byTestId(this.driver, ACTIVE_LEASE_CARD);
  }

  get requestAccessButton() {
    return this.driver.$(REQUEST_TOGGLE_BUTTON);
  }

  /** Absent until the member holds a lease, since the server withholds the password. */
  get passwordField() {
    return byTestId(this.driver, PASSWORD_FIELD);
  }

  /** Holds the password twice: once a character at a time, and once for screen readers. */
  get revealedPassword() {
    return byTestId(this.driver, REVEALED_PASSWORD);
  }

  /**
   * Opens the item through the vault's deep link, which works in both vault layouts. Neither
   * layout's row carries a test id.
   */
  async open() {
    await this.driver.url(`/#/vault?itemId=${this.cipherId}`);
  }

  /**
   * Closes and opens the item again, which re-reads the member's access. Another user's decision
   * reaches an open item only through push notifications, which a local server may not run.
   */
  async reopen() {
    await this.driver.keys(Key.Escape);
    await expect(this.driver.$$(DIALOG)).toBeElementsArrayOfSize(0);
    await this.open();
  }

  /**
   * Requests access with the rule's default duration, or its default window when an approver
   * decides. The form asks for one or the other once it has read the rule.
   */
  async requestAccess(reason: string) {
    await this.requestAccessButton.click();
    await this.driver.$(`${AUTOMATIC_REASON_INPUT}, ${HUMAN_REASON_INPUT}`).setValue(reason);
    await this.driver.$(REQUEST_SUBMIT_BUTTON).click();
    await expect(this.driver.$(REQUEST_SUBMIT_BUTTON)).not.toBeDisplayed();
  }

  /** Withdraws the pending request, once confirmed. */
  async cancelRequest() {
    await confirmSimpleDialog(this.driver, () => this.driver.$(CANCEL_REQUEST_BUTTON).click());
  }

  /** Starts the lease of an approved request, whose countdown runs from then. */
  async startAccess() {
    await this.driver.$(START_ACCESS_BUTTON).click();
  }

  /** Ends the member's lease early, once confirmed. */
  async endAccess() {
    await confirmSimpleDialog(this.driver, () => this.driver.$(END_LEASE_BUTTON).click());
  }

  async revealPassword() {
    await byTestId(this.driver, PASSWORD_TOGGLE).click();
  }
}
