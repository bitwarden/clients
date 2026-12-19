import { ɵɵInjectorDef, Provider } from "@angular/core";

import { PremiumTrialHubFeatures } from "@bitwarden/angular/billing/components/premium-trial";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";

import { DesktopPremiumTrialHubFeatures } from "../billing/services/desktop-premium-trial-hub-features";
import { DesktopPremiumUpgradePromptService } from "../billing/services/desktop-premium-upgrade-prompt.service";

describe("OssModule", () => {
  let providers: { provide?: unknown; useClass?: unknown }[];
  let originalIpc: unknown;

  beforeAll(async () => {
    // The module's providers read the Electron preload API while the file is evaluated, so it is
    // stubbed first and the module is imported afterwards.
    originalIpc = (global as any).ipc;
    (global as any).ipc = { platform: {} };
    const { OssModule } = await import("./oss.module");
    providers = (
      (OssModule as unknown as { ɵinj: ɵɵInjectorDef<unknown> }).ɵinj.providers as Provider[]
    ).flat(Infinity) as { provide?: unknown; useClass?: unknown }[];
  });

  afterAll(() => {
    (global as any).ipc = originalIpc;
  });

  const classProvidedFor = (token: unknown) =>
    providers.find((p) => p?.provide === token)?.useClass;

  // The trial card sits in the side navigation, and the trial-ended dialog is created outside any
  // page. Neither can rely on a page-level provider. Without these the card or dialog throws when
  // it is constructed.
  it("provides the upgrade prompt service app-wide for the trial card", () => {
    expect(classProvidedFor(PremiumUpgradePromptService)).toBe(DesktopPremiumUpgradePromptService);
  });

  it("provides the trial-ended dialog's features app-wide", () => {
    expect(classProvidedFor(PremiumTrialHubFeatures)).toBe(DesktopPremiumTrialHubFeatures);
  });
});
