import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { SubscriptionResponse } from "@bitwarden/common/billing/models/response/subscription.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";

import {
  BillingEnvironment,
  DesktopPremiumBillingService,
  PremiumState,
} from "./premium-billing.service";

export const TEST_USER_ID = "user-1" as UserId;

export type BillingServiceHarness = {
  service: MockProxy<DesktopPremiumBillingService>;
  premiumState$: BehaviorSubject<PremiumState | undefined>;
  subscriptionVersion$: BehaviorSubject<number>;
  selfHost$: BehaviorSubject<boolean>;
  billingEnvironment$: BehaviorSubject<BillingEnvironment>;
};

/** A mocked billing service whose observables can be driven by the spec. */
export function createBillingServiceHarness(
  state: Partial<PremiumState> = {},
  options: { storeBuild?: boolean; selfHost?: boolean; environment?: BillingEnvironment } = {},
): BillingServiceHarness {
  const premiumState$ = new BehaviorSubject<PremiumState | undefined>({
    userId: TEST_USER_ID,
    personal: false,
    fromOrganization: false,
    ...state,
  });
  const subscriptionVersion$ = new BehaviorSubject(0);
  const environment =
    options.environment ??
    (options.selfHost ? BillingEnvironment.SelfHosted : BillingEnvironment.Cloud);
  const billingEnvironment$ = new BehaviorSubject<BillingEnvironment>(environment);
  const selfHost$ = new BehaviorSubject(environment === BillingEnvironment.SelfHosted);
  const service = mock<DesktopPremiumBillingService>();
  Object.assign(service, {
    selfHost$: selfHost$.asObservable(),
    billingEnvironment$: billingEnvironment$.asObservable(),
    premiumState$: premiumState$.asObservable(),
    subscriptionVersion$: subscriptionVersion$.asObservable(),
  });
  service.isStoreBuild.mockReturnValue(options.storeBuild ?? false);
  service.getPaymentMethod.mockResolvedValue(null);
  return { service, premiumState$, subscriptionVersion$, selfHost$, billingEnvironment$ };
}

/** I18nService stub that renders "key arg1 arg2" so specs can assert on keys. */
export function createI18nStub(): MockProxy<I18nService> {
  const i18n = mock<I18nService>();
  i18n.t.mockImplementation((key: string, ...args: unknown[]) =>
    [key, ...args.filter((a) => a != null)].join(" "),
  );
  return i18n;
}

export function subscriptionResponse(data: Record<string, unknown>): SubscriptionResponse {
  return new SubscriptionResponse(data);
}
