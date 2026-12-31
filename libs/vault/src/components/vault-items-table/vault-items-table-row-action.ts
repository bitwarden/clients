import { PremiumUpgradeNudgeOptions } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { BitwardenIcon } from "@bitwarden/components";

/**
 * A client-supplied action for a row's overflow menu.
 *
 * @example
 * ```ts
 * protected readonly rowActions = computed<VaultItemsTableRowAction<CipherView>[]>(() => [
 *   {
 *     id: "edit",
 *     label: this.i18nService.t("edit"),
 *     icon: "bwi-pencil-square",
 *     run: (item) => this.onEvent.emit({ type: "editCipher", item }),
 *   },
 * ]);
 * ```
 */
export type VaultItemsTableRowAction<C extends CipherViewLike> = {
  /** Stable identifier. Drives the menu item's QA id and the `@for` track expression. */
  id: string;

  /** Already-translated label. */
  label: string;

  icon: BitwardenIcon;

  /** Executes the action for `item` when the menu item is chosen. */
  run: (item: C) => void | Promise<void>;

  /** Whether the action shows for `item`. Omit for always-shown. */
  show?: (item: C) => boolean;

  /** Whether the shown action is disabled for `item`. Omit for always-enabled. */
  disabled?: (item: C) => boolean;

  /** Config that must be present when the action can be gated behind a premium upgrade. */
  premiumConfig?: VaultItemsTableRowActionPremiumConfig<C>;

  /** Menu item styling, passed straight to `bitMenuItem`. Defaults to `"primary"`. */
  variant?: "primary" | "danger";
};

/** Config that must be present when the action can be gated behind a premium upgrade. */
export type VaultItemsTableRowActionPremiumConfig<C extends CipherViewLike> = {
  /** When this function returns true the menu item carries an Upgrade badge and clicking it opens the upgrade flow */
  isGated: (item: C) => boolean;
  /** When the feature-based upgrades feature flag is enabled this config is used to show the feature-based upgrade nudge */
  nudgeConfig: PremiumUpgradeNudgeOptions;
};
