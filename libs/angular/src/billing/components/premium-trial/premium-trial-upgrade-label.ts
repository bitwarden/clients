import { formatCurrency } from "@angular/common";
import { computed, inject, LOCALE_ID, Signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { catchError, map, of } from "rxjs";

import { ClientType } from "@bitwarden/client-type";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import { PersonalSubscriptionPricingTierIds } from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { BitwardenIcon } from "@bitwarden/components";

/**
 * The monthly price of Premium, such as "$1.65", or null until it has loaded or when it cannot be
 * loaded. Call from an injection context.
 */
export function injectPremiumMonthlyPrice(): Signal<string | null> {
  const subscriptionPricingService = inject(SubscriptionPricingServiceAbstraction);
  const locale = inject(LOCALE_ID);

  // The premium plan is billed yearly; the design quotes it per month.
  return toSignal(
    subscriptionPricingService.getPersonalSubscriptionPricingTiers$().pipe(
      map((tiers) => tiers.find((tier) => tier.id === PersonalSubscriptionPricingTierIds.Premium)),
      map((tier) => tier?.passwordManager.annualPrice),
      map((annualPrice) =>
        annualPrice == null ? null : formatCurrency(annualPrice / 12, locale, "$", "USD", "1.2-2"),
      ),
      // The upgrade is still worth offering without the price, so a failed lookup only drops it.
      catchError(() => of(null)),
    ),
    { initialValue: null },
  );
}

/**
 * The label for a trial's upgrade button: "Keep Premium – $1.65 / month", or "Keep Premium" until
 * the price has loaded or when it cannot be loaded. Call from an injection context.
 */
export function injectKeepPremiumLabel(): Signal<string> {
  const i18nService = inject(I18nService);
  const platformUtilsService = inject(PlatformUtilsService);
  const monthlyPrice = injectPremiumMonthlyPrice();

  return computed(() => {
    const price = monthlyPrice();
    if (price == null) {
      return i18nService.t("premiumTrialKeepPremium");
    }
    // A "$1" in a substitution crashes the Safari extension, as in `premium-v2.component.ts`.
    const safePrice = platformUtilsService.isSafari() ? price.replace("$", "$$$") : price;
    return i18nService.t("premiumTrialKeepPremiumPerMonth", safePrice);
  });
}

/**
 * The icon for a trial's upgrade button: the external-link icon on the clients whose checkout
 * opens outside the app. Call from an injection context.
 */
export function injectKeepPremiumIcon(): BitwardenIcon | undefined {
  const clientType = inject(PlatformUtilsService).getClientType();
  return clientType === ClientType.Browser || clientType === ClientType.Desktop
    ? "bwi-external-link"
    : undefined;
}
