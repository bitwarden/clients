import { formatCurrency } from "@angular/common";
import { computed, inject, LOCALE_ID, Signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { catchError, from, map, of } from "rxjs";

import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/billing-api.service.abstraction";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

/**
 * The label for a trial's upgrade button: "Keep Premium – $1.65 / month", or "Keep Premium" until
 * the price has loaded or when it cannot be loaded. Call from an injection context.
 */
export function injectKeepPremiumLabel(): Signal<string> {
  const billingApiService = inject(BillingApiServiceAbstraction);
  const i18nService = inject(I18nService);
  const locale = inject(LOCALE_ID);

  // The premium plan is billed yearly; the design quotes it per month. Null until it loads.
  const monthlyPrice = toSignal(
    from(billingApiService.getPremiumPlan()).pipe(
      map((plan) => formatCurrency(plan.seat.price / 12, locale, "$", "USD", "1.2-2")),
      // The upgrade is still worth offering without the price, so a failed lookup only drops it.
      catchError(() => of(null)),
    ),
    { initialValue: null },
  );

  return computed(() => {
    const price = monthlyPrice();
    return price == null
      ? i18nService.t("premiumTrialKeepPremium")
      : i18nService.t("premiumTrialKeepPremiumPerMonth", price);
  });
}
