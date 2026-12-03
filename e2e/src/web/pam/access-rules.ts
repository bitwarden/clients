import { expect } from "@wdio/globals";
import { Key } from "webdriverio";

import { byTestId, xpathLiteral } from "../../selectors";
import { skipOnboardingDialogs } from "../onboarding";

import { confirmSimpleDialog } from "./simple-dialog";

const EMPTY_STATE = "access-rules-empty-state";
const EMPTY_STATE_CREATE_BUTTON = "#access-rules-empty-state_button_create";
const NAME_LINK = "access-rules-name-link";
const SHARED_FOLDERS_BADGE = "access-rule-collection-badges-badge";
const ACTIVE_BADGE = "access-rules-active-badge";
const INACTIVE_BADGE = "access-rules-inactive-badge";
const ROW_OPTIONS_BUTTON = "access-rules-row-options-button";
const DEACTIVATE_MENU_ITEM = "access-rules-deactivate-menu-item";
const DELETE_MENU_ITEM = "access-rules-delete-menu-item";

const EDIT_NAME_INPUT = "#access-rule-edit_input_name";
const EDIT_DESCRIPTION_INPUT = "#access-rule-edit_textarea_description";
const EDIT_SHARED_FOLDERS_SELECT = "access-rule-edit-shared-folders-select";
const EDIT_SAVE_BUTTON = "#access-rule-edit_button_save";

/** The Admin Console's PAM access rules list, `/organizations/{id}/pam/access-rules`. */
export class AccessRulesPage {
  constructor(private readonly driver: WebdriverIO.Browser) {}

  get emptyState() {
    return byTestId(this.driver, EMPTY_STATE);
  }

  async goto(organizationId: string) {
    await this.driver.url(`/#/organizations/${organizationId}/pam/access-rules`);
    await skipOnboardingDialogs(this.driver);
  }

  /** Opens the create page from the empty state, which is all an organization without rules shows. */
  async createFromEmptyState(): Promise<AccessRuleEditPage> {
    await this.driver.$(EMPTY_STATE_CREATE_BUTTON).click();
    return new AccessRuleEditPage(this.driver);
  }

  /**
   * The rule's table row. The table renders its rows itself and takes no attributes for them, so
   * the row is the one holding the rule's name link.
   */
  row(name: string) {
    return this.driver.$(this.rowSelector(name));
  }

  /**
   * An element of the rule's row, found from the page rather than through `row`: the list
   * re-renders its rows, and one chained from a row resolved earlier stays stale.
   */
  private inRow(name: string, testId: string) {
    return this.driver.$(`${this.rowSelector(name)}//*[@data-testid="${testId}"]`);
  }

  private rowSelector(name: string): string {
    return `//*[self::tr or @role="row"][.//*[@data-testid="${NAME_LINK}"][normalize-space(.)=${xpathLiteral(name)}]]`;
  }

  activeBadge(name: string) {
    return this.inRow(name, ACTIVE_BADGE);
  }

  inactiveBadge(name: string) {
    return this.inRow(name, INACTIVE_BADGE);
  }

  /** The count of shared folders the rule governs. Hovering it names them. */
  sharedFoldersBadge(name: string) {
    return this.inRow(name, SHARED_FOLDERS_BADGE);
  }

  /** What the badge's tooltip says, which the badge references through `aria-describedby`. */
  async sharedFoldersDescription(name: string): Promise<string> {
    const badge = await this.sharedFoldersBadge(name);

    return this.driver.execute(
      (element) =>
        (element.getAttribute("aria-describedby") ?? "")
          .split(" ")
          .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
          .join(" ")
          .trim(),
      badge,
    );
  }

  async openRule(name: string): Promise<AccessRuleEditPage> {
    await byTestId(this.row(name), NAME_LINK).click();
    return new AccessRuleEditPage(this.driver);
  }

  async deactivate(name: string) {
    await byTestId(this.row(name), ROW_OPTIONS_BUTTON).click();
    await confirmSimpleDialog(this.driver, () =>
      byTestId(this.driver, DEACTIVATE_MENU_ITEM).click(),
    );
  }

  async delete(name: string) {
    await byTestId(this.row(name), ROW_OPTIONS_BUTTON).click();
    await confirmSimpleDialog(this.driver, () => byTestId(this.driver, DELETE_MENU_ITEM).click());
  }
}

/** The create and edit page of one access rule. */
export class AccessRuleEditPage {
  constructor(private readonly driver: WebdriverIO.Browser) {}

  get name() {
    return this.driver.$(EDIT_NAME_INPUT);
  }

  get description() {
    return this.driver.$(EDIT_DESCRIPTION_INPUT);
  }

  /** Picks a shared folder for the rule to govern. */
  async addSharedFolder(name: string) {
    await byTestId(this.driver, EDIT_SHARED_FOLDERS_SELECT).click();
    await this.driver.keys(name);
    // The component library's multi-select carries no test ids on its options, which it lists in
    // an overlay once the folders load.
    await this.driver.$(`//*[@role="option"][normalize-space(.)=${xpathLiteral(name)}]`).click();
    // Escape would discard the pick; leaving the field closes the dropdown and keeps it.
    await this.driver.keys(Key.Tab);
  }

  /** Saves, which returns to the list. */
  async save() {
    await this.driver.$(EDIT_SAVE_BUTTON).click();
    await expect(this.driver.$(EDIT_SAVE_BUTTON)).not.toBeDisplayed();
  }
}
