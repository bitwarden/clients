import { ɵɵInjectorDef, Provider } from "@angular/core";

import { PremiumTrialHubFeatures } from "@bitwarden/angular/billing/components/premium-trial";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { WebPremiumTrialHubFeatures } from "@bitwarden/web-vault/app/billing/services/web-premium-trial-hub-features";
import { WebVaultPremiumUpgradePromptService } from "@bitwarden/web-vault/app/billing/services/web-premium-upgrade-prompt.service";

import { CoreModule } from "./core.module";

describe("CoreModule", () => {
  const providers = (
    (CoreModule as unknown as { ɵinj: ɵɵInjectorDef<unknown> }).ɵinj.providers as Provider[]
  ).flat(Infinity) as { provide?: unknown; useClass?: unknown }[];

  const classProvidedFor = (token: unknown) =>
    providers.find((p) => p?.provide === token)?.useClass;

  // The trial chip sits in the side navigation, and the trial hub it opens is created outside any
  // page. Neither can rely on a page-level provider. Without these the chip throws when it is
  // constructed and the navigation does not render.
  it("provides the upgrade prompt service app-wide for the trial chip and hub", () => {
    expect(classProvidedFor(PremiumUpgradePromptService)).toBe(WebVaultPremiumUpgradePromptService);
  });

  it("provides the trial hub's features app-wide", () => {
    expect(classProvidedFor(PremiumTrialHubFeatures)).toBe(WebPremiumTrialHubFeatures);
  });
});
