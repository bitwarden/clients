import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";

import { injectPremiumMonthlyPrice } from "@bitwarden/angular/billing/components/premium-trial";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

/** The trial card's body text, with the monthly price of Premium once it has loaded. */
@Component({
  selector: "app-desktop-premium-trial-card-body",
  template: `{{ body() }}`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DesktopPremiumTrialCardBodyComponent {
  private readonly i18nService = inject(I18nService);
  private readonly monthlyPrice = injectPremiumMonthlyPrice();

  protected readonly body = computed(() => {
    const price = this.monthlyPrice();
    return price == null
      ? this.i18nService.t("premiumTrialCardBodyNoPrice")
      : this.i18nService.t("premiumTrialCardBody", price);
  });
}
