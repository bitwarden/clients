import { ɵɵInjectorDef, Provider } from "@angular/core";
import { ROUTES, Route } from "@angular/router";

import { premiumTrialSubscriptionGuard } from "@bitwarden/web-vault/app/billing/guards/premium-trial-subscription.guard";
import { CloudHostedAccountSubscriptionComponent } from "@bitwarden/web-vault/app/billing/individual/subscription/cloud-hosted-account-subscription.component";
import { PremiumTrialSubscriptionComponent } from "@bitwarden/web-vault/app/billing/individual/subscription/premium-trial-subscription.component";
import { SelfHostedAccountSubscriptionComponent } from "@bitwarden/web-vault/app/billing/individual/subscription/self-hosted-account-subscription.component";

import { IndividualBillingRoutingModule } from "./individual-billing-routing.module";

describe("IndividualBillingRoutingModule", () => {
  const routesOf = (): Route[] => {
    // RouterModule.forChild(routes) is imported by the module, and carries the routes as a provider.
    const imports = (
      (IndividualBillingRoutingModule as unknown as { ɵinj: ɵɵInjectorDef<unknown> }).ɵinj
        .imports as { providers?: Provider[] }[]
    ).flat(Infinity);
    const providers = imports.flatMap((imported) => imported.providers ?? []).flat(Infinity) as {
      provide?: unknown;
      useValue?: Route[][];
    }[];
    return providers
      .filter((p) => p?.provide === ROUTES)
      .flatMap((p) => p.useValue ?? [])
      .flat();
  };

  const userSubscriptionRoutes = () =>
    routesOf()
      .flatMap((route) => route.children ?? [])
      .filter((route) => route.path === "user-subscription");

  // Angular uses the first route that matches, so the order decides which page a user sees.
  it("matches the self-hosted page, then the premium trial page, then the cloud-hosted page", () => {
    expect(userSubscriptionRoutes().map((route) => route.component)).toEqual([
      SelfHostedAccountSubscriptionComponent,
      PremiumTrialSubscriptionComponent,
      CloudHostedAccountSubscriptionComponent,
    ]);
  });

  it("shows the premium trial page only while the trial pill is shown", () => {
    const trialRoute = userSubscriptionRoutes().find(
      (route) => route.component === PremiumTrialSubscriptionComponent,
    );

    expect(trialRoute?.canMatch).toEqual([premiumTrialSubscriptionGuard]);
  });
});
