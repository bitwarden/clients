import { ChangeDetectionStrategy, Component } from "@angular/core";

import { I18nPipe } from "@bitwarden/ui-common";

/**
 * What the empty vault says to a user in a running reverse Premium trial, in place of its usual
 * description. The page decides when to show it.
 *
 * @example
 * ```html
 * <app-premium-trial-empty-vault-description slot="description" />
 * ```
 */
@Component({
  selector: "app-premium-trial-empty-vault-description",
  template: `{{ "premiumTrialEmptyVaultBody" | i18n }}`,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe],
  host: {
    class: "tw-block tw-mx-6",
    "data-testid": "premium-trial-empty-vault-body",
  },
})
export class PremiumTrialEmptyVaultDescriptionComponent {}
