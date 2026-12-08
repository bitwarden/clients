import { createEnvironmentInjector, DestroyRef, EnvironmentInjector } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import {
  PremiumUpgradeNudgeOptions,
  PremiumUpgradeNudgeService,
} from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ToastService } from "@bitwarden/components";

import { UpgradeNudgeOnEntryService } from "./upgrade-nudge-on-entry.service";

describe("UpgradeNudgeOnEntryService", () => {
  let service: UpgradeNudgeOnEntryService;
  let configService: MockProxy<ConfigService>;
  let premiumUpgradeNudgeService: MockProxy<PremiumUpgradeNudgeService>;
  let logService: MockProxy<LogService>;
  let toastService: MockProxy<ToastService>;
  let pageInjector: EnvironmentInjector;
  let destroyRef: DestroyRef;
  let onDismissed: jest.Mock<Promise<void>, []>;

  const options: PremiumUpgradeNudgeOptions = {
    titleKey: "fileSendUpgradeTitle",
    descriptionKey: "fileSendUpgradeDescription",
    checkoutFeatureNameKey: "fileSendFeatureName",
  };

  const settle = () => new Promise<void>((resolve) => setTimeout(resolve));

  const show = () => service.showUpgradeNudgeOnEntry(options, onDismissed, destroyRef);

  const dismissNudge = async () => {
    const [, callback] = premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mock.calls[0];
    if (callback == null) {
      throw new Error("The nudge was opened without an onDismissed callback");
    }
    callback();
    await settle();
  };

  beforeEach(() => {
    configService = mock<ConfigService>();
    configService.getFeatureFlag.mockResolvedValue(false);
    premiumUpgradeNudgeService = mock<PremiumUpgradeNudgeService>();
    premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);
    logService = mock<LogService>();
    toastService = mock<ToastService>();
    onDismissed = jest.fn<Promise<void>, []>().mockResolvedValue(undefined);

    TestBed.configureTestingModule({
      providers: [
        { provide: ConfigService, useValue: configService },
        { provide: PremiumUpgradeNudgeService, useValue: premiumUpgradeNudgeService },
        { provide: LogService, useValue: logService },
        { provide: ToastService, useValue: toastService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    });

    service = TestBed.inject(UpgradeNudgeOnEntryService);
    pageInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    destroyRef = pageInjector.get(DestroyRef);
  });

  it("logs without a toast and does not ask the nudge service when the flag read fails", async () => {
    const error = new Error("config read failed");
    configService.getFeatureFlag.mockRejectedValue(error);

    await show();

    expect(logService.error).toHaveBeenCalledWith(
      "Failed to read the upgrade paths flag for the upgrade nudge",
      error,
    );
    expect(toastService.showToast).toHaveBeenCalledTimes(0);
    expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledTimes(0);
  });

  describe("with the upgrade paths flag off", () => {
    it("does not ask the nudge service", async () => {
      await show();

      expect(configService.getFeatureFlag).toHaveBeenCalledWith(
        FeatureFlag.PM42214_FeatureBasedUpgradePaths,
      );
      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
    });
  });

  describe("with the upgrade paths flag on", () => {
    beforeEach(() => {
      configService.getFeatureFlag.mockResolvedValue(true);
    });

    it("reads the feature-based upgrade paths flag", async () => {
      await show();

      expect(configService.getFeatureFlag).toHaveBeenCalledWith(
        FeatureFlag.PM42214_FeatureBasedUpgradePaths,
      );
    });

    it("asks the nudge service once with the caller's options", async () => {
      await show();

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledTimes(1);
      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
        options,
        expect.any(Function),
      );
    });

    it.each([true, false])(
      "leaves the user on the page when the nudge service resolves %s",
      async (hasPremium) => {
        premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(hasPremium);

        await show();

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledTimes(1);
        expect(onDismissed).not.toHaveBeenCalled();
      },
    );

    it("runs the caller's dismissal handler when the nudge is dismissed", async () => {
      await show();

      await dismissNudge();

      expect(onDismissed).toHaveBeenCalledTimes(1);
    });

    it("does not run the dismissal handler when the page is gone", async () => {
      await show();
      pageInjector.destroy();

      await dismissNudge();

      expect(onDismissed).not.toHaveBeenCalled();
    });

    it("does not ask the nudge service when the page is gone before the flag is read", async () => {
      let resolveFlag: (enabled: boolean) => void = () => {};
      configService.getFeatureFlag.mockReturnValue(
        new Promise<boolean>((resolve) => (resolveFlag = resolve)),
      );
      const shown = show();
      pageInjector.destroy();

      resolveFlag(true);
      await shown;

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledTimes(0);
      expect(toastService.showToast).toHaveBeenCalledTimes(0);
      expect(logService.error).toHaveBeenCalledTimes(0);
    });

    it("logs without a toast when the dismissal handler fails", async () => {
      const error = new Error("navigation failed");
      onDismissed.mockRejectedValue(error);
      await show();

      await dismissNudge();

      expect(logService.error).toHaveBeenCalledWith(
        "Failed to leave the page after the upgrade nudge was dismissed",
        error,
      );
      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("logs and shows an error toast when the nudge check fails", async () => {
      const error = new Error("premium read failed");
      premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockRejectedValue(error);

      await show();

      expect(logService.error).toHaveBeenCalledWith("Failed to show the upgrade nudge", error);
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        message: "unexpectedError",
      });
      expect(onDismissed).not.toHaveBeenCalled();
    });
  });
});
