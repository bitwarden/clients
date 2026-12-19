import { mock } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { SubscriptionPreviewService } from "../services/subscription-preview.service";

import { SubscriptionComponent } from "./subscription.component";

describe("SubscriptionComponent", () => {
  const showSubscriptionPageLink = (hasSubscription: boolean, premiumTrialShown: boolean) => {
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: "user-1" } as Account);
    const subscriptionPreviewService = mock<SubscriptionPreviewService>();
    subscriptionPreviewService.hasAccountSubscription.mockResolvedValue(hasSubscription);
    const premiumTrialEndPromptService = mock<PremiumTrialEndPromptService>();
    premiumTrialEndPromptService.chipVisible$.mockReturnValue(of(premiumTrialShown));

    const component = new SubscriptionComponent(
      mock<PlatformUtilsService>(),
      accountService,
      subscriptionPreviewService,
      mock<LogService>(),
      premiumTrialEndPromptService,
    );

    return firstValueFrom(component.showSubscriptionPageLink$);
  };

  it("links to the subscription page when the account has a subscription", async () => {
    expect(await showSubscriptionPageLink(true, false)).toBe(true);
  });

  it("links to the purchase page when the account has no subscription", async () => {
    expect(await showSubscriptionPageLink(false, false)).toBe(false);
  });

  it("links to the subscription page while the premium trial is shown, though there is no subscription", async () => {
    expect(await showSubscriptionPageLink(false, true)).toBe(true);
  });
});
