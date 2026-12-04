import { ɵɵInjectorDef, Provider } from "@angular/core";

import {
  PremiumTrialChipBerry,
  PremiumTrialHubFeatures,
} from "@bitwarden/angular/billing/components/premium-trial";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";

import { BrowserPremiumTrialHubFeatures } from "../../billing/popup/premium-trial/browser-premium-trial-hub-features";
import { BrowserPremiumTrialChipBerry } from "../../billing/popup/premium-trial/premium-trial-berry.service";
import { BrowserPremiumUpgradePromptService } from "../../billing/popup/services/browser-premium-upgrade-prompt.service";

import { ServicesModule } from "./services.module";

describe("ServicesModule", () => {
  const providers = (
    (ServicesModule as unknown as { ɵinj: ɵɵInjectorDef<unknown> }).ɵinj.providers as Provider[]
  ).flat(Infinity) as { provide?: unknown; useClass?: unknown }[];

  const classProvidedFor = (token: unknown) =>
    providers.find((p) => p?.provide === token)?.useClass;

  // The trial chip sits in page headers, and the trial hub it opens is created outside any page.
  // Neither can rely on a page-level provider, so the popup must provide these app-wide. Without
  // them the chip throws when it is constructed and its page does not render.
  it("provides the upgrade prompt service app-wide for the trial chip and hub", () => {
    expect(classProvidedFor(PremiumUpgradePromptService)).toBe(BrowserPremiumUpgradePromptService);
  });

  it("provides the trial hub's features app-wide", () => {
    expect(classProvidedFor(PremiumTrialHubFeatures)).toBe(BrowserPremiumTrialHubFeatures);
  });

  it("provides the trial chip's teal dot app-wide", () => {
    // Optional for the chip, so leaving this out would not throw: the dot would just never show.
    expect(classProvidedFor(PremiumTrialChipBerry)).toBe(BrowserPremiumTrialChipBerry);
  });
});
