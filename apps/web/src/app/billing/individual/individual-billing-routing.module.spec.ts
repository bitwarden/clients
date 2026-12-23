import { TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideRouter } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";

import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { premiumTrialSubscriptionGuard } from "@bitwarden/web-vault/app/billing/guards/premium-trial-subscription.guard";
import { CloudHostedAccountSubscriptionComponent } from "@bitwarden/web-vault/app/billing/individual/subscription/cloud-hosted-account-subscription.component";
import { PremiumTrialSubscriptionComponent } from "@bitwarden/web-vault/app/billing/individual/subscription/premium-trial-subscription.component";
import { SelfHostedAccountSubscriptionComponent } from "@bitwarden/web-vault/app/billing/individual/subscription/self-hosted-account-subscription.component";

import { IndividualBillingRoutingModule } from "./individual-billing-routing.module";

// The routes' own pages and guards are stand-ins: these tests are about which page a route picks.
jest.mock("./subscription.component", () => {
  const { ChangeDetectionStrategy, Component } = jest.requireActual("@angular/core");
  const { RouterOutlet } = jest.requireActual("@angular/router");
  @Component({
    template: "<router-outlet />",
    standalone: true,
    imports: [RouterOutlet],
    changeDetection: ChangeDetectionStrategy.OnPush,
  })
  class SubscriptionComponent {}
  return { SubscriptionComponent };
});
jest.mock(
  "@bitwarden/web-vault/app/billing/individual/subscription/self-hosted-account-subscription.component",
  () => {
    const { ChangeDetectionStrategy, Component } = jest.requireActual("@angular/core");
    @Component({
      template: "",
      standalone: true,
      changeDetection: ChangeDetectionStrategy.OnPush,
    })
    class SelfHostedAccountSubscriptionComponent {}
    return { SelfHostedAccountSubscriptionComponent };
  },
);
jest.mock(
  "@bitwarden/web-vault/app/billing/individual/subscription/premium-trial-subscription.component",
  () => {
    const { ChangeDetectionStrategy, Component } = jest.requireActual("@angular/core");
    @Component({
      template: "",
      standalone: true,
      changeDetection: ChangeDetectionStrategy.OnPush,
    })
    class PremiumTrialSubscriptionComponent {}
    return { PremiumTrialSubscriptionComponent };
  },
);
jest.mock(
  "@bitwarden/web-vault/app/billing/individual/subscription/cloud-hosted-account-subscription.component",
  () => {
    const { ChangeDetectionStrategy, Component } = jest.requireActual("@angular/core");
    @Component({
      template: "",
      standalone: true,
      changeDetection: ChangeDetectionStrategy.OnPush,
    })
    class CloudHostedAccountSubscriptionComponent {}
    return { CloudHostedAccountSubscriptionComponent };
  },
);
jest.mock("@bitwarden/web-vault/app/billing/guards/premium-trial-subscription.guard", () => ({
  premiumTrialSubscriptionGuard: jest.fn(),
}));
jest.mock("@bitwarden/web-vault/app/billing/guards/has-premium-personally.guard", () => ({
  hasPremiumPersonallyGuard: () => true,
}));

describe("IndividualBillingRoutingModule", () => {
  async function pageFor(options: { selfHosted: boolean; showsTrial: boolean }) {
    (premiumTrialSubscriptionGuard as jest.Mock).mockReturnValue(options.showsTrial);
    TestBed.configureTestingModule({
      imports: [IndividualBillingRoutingModule],
      providers: [
        provideRouter([]),
        { provide: PlatformUtilsService, useValue: { isSelfHost: () => options.selfHosted } },
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl("/user-subscription");
    const pages = [
      SelfHostedAccountSubscriptionComponent,
      PremiumTrialSubscriptionComponent,
      CloudHostedAccountSubscriptionComponent,
    ];
    return pages.filter((page) => harness.fixture.debugElement.query(By.directive(page)) != null);
  }

  it("shows the premium trial page while the trial pill is shown", async () => {
    expect(await pageFor({ selfHosted: false, showsTrial: true })).toEqual([
      PremiumTrialSubscriptionComponent,
    ]);
  });

  it("shows the cloud-hosted page when the trial pill is not shown", async () => {
    expect(await pageFor({ selfHosted: false, showsTrial: false })).toEqual([
      CloudHostedAccountSubscriptionComponent,
    ]);
  });

  it("shows the self-hosted page on a self-hosted server, ahead of the trial", async () => {
    expect(await pageFor({ selfHosted: true, showsTrial: true })).toEqual([
      SelfHostedAccountSubscriptionComponent,
    ]);
  });
});
