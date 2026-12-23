import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { Observable, of, throwError } from "rxjs";

import { ClientType } from "@bitwarden/client-type";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import {
  PersonalSubscriptionPricingTier,
  PersonalSubscriptionPricingTierIds,
} from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { injectKeepPremiumLabel, injectPremiumMonthlyPrice } from "./premium-trial-upgrade-label";

describe("injectPremiumMonthlyPrice", () => {
  function monthlyPriceFor(tier$: Observable<PersonalSubscriptionPricingTier>) {
    const pricing = mock<SubscriptionPricingServiceAbstraction>();
    pricing.getPremiumSubscriptionPricingTier$.mockReturnValue(tier$);
    TestBed.configureTestingModule({
      providers: [{ provide: SubscriptionPricingServiceAbstraction, useValue: pricing }],
    });
    return TestBed.runInInjectionContext(() => injectPremiumMonthlyPrice())();
  }

  function premiumTier(annualPrice: number | undefined) {
    return {
      id: PersonalSubscriptionPricingTierIds.Premium,
      passwordManager: { annualPrice },
    } as PersonalSubscriptionPricingTier;
  }

  it("quotes the yearly price of $19.80 as $1.65 a month", () => {
    expect(monthlyPriceFor(of(premiumTier(19.8)))).toBe("$1.65");
  });

  it("is null when the tier has no yearly price", () => {
    expect(monthlyPriceFor(of(premiumTier(undefined)))).toBeNull();
  });

  it("is null when the price cannot be loaded", () => {
    expect(monthlyPriceFor(throwError(() => new Error("offline")))).toBeNull();
  });
});

describe("injectKeepPremiumLabel", () => {
  function labelOn(clientType: ClientType, isSafari: boolean) {
    const pricing = mock<SubscriptionPricingServiceAbstraction>();
    pricing.getPremiumSubscriptionPricingTier$.mockReturnValue(
      of({
        id: PersonalSubscriptionPricingTierIds.Premium,
        passwordManager: { annualPrice: 19.8 },
      } as PersonalSubscriptionPricingTier),
    );
    TestBed.configureTestingModule({
      providers: [
        {
          provide: I18nService,
          useValue: { t: (key: string, price?: string) => `${key} ${price}` },
        },
        {
          provide: PlatformUtilsService,
          useValue: { getClientType: () => clientType, isSafari: () => isSafari },
        },
        { provide: SubscriptionPricingServiceAbstraction, useValue: pricing },
      ],
    });
    return TestBed.runInInjectionContext(() => injectKeepPremiumLabel())();
  }

  it("escapes the price's $ in the Safari extension", () => {
    expect(labelOn(ClientType.Browser, true)).toBe("premiumTrialKeepPremiumPerMonth $$1.65");
  });

  it("leaves the price as it is in the web vault on Safari", () => {
    expect(labelOn(ClientType.Web, true)).toBe("premiumTrialKeepPremiumPerMonth $1.65");
  });
});
