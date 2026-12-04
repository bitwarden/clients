import { TestBed } from "@angular/core/testing";
import { provideRouter, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";

import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ToastService } from "@bitwarden/components";
import { ARCHIVE_NUDGE_OPTIONS } from "@bitwarden/vault";

import { ArchiveUpgradeNudgeNavigationService } from "./archive-upgrade-nudge-navigation.service";

describe("ArchiveUpgradeNudgeNavigationService", () => {
  let service: ArchiveUpgradeNudgeNavigationService;
  let router: Router;
  let premiumUpgradeNudgeService: MockProxy<PremiumUpgradeNudgeService>;
  let logService: MockProxy<LogService>;
  let toastService: MockProxy<ToastService>;

  const captureOnDismissed = async (): Promise<() => void> => {
    premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);
    await service.openArchiveWithUpgradeNudge();
    const onDismissed = premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mock.calls[0][1];
    return onDismissed!;
  };

  const flushPromises = () => new Promise((resolve) => setTimeout(resolve));

  beforeEach(() => {
    premiumUpgradeNudgeService = mock<PremiumUpgradeNudgeService>();
    logService = mock<LogService>();
    toastService = mock<ToastService>();

    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: "archive", children: [] },
          { path: "tabs/vault", children: [] },
          { path: "other", children: [] },
        ]),
        { provide: PremiumUpgradeNudgeService, useValue: premiumUpgradeNudgeService },
        { provide: LogService, useValue: logService },
        { provide: ToastService, useValue: toastService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    });

    service = TestBed.inject(ArchiveUpgradeNudgeNavigationService);
    router = TestBed.inject(Router);
    jest.spyOn(router, "navigate");
  });

  it("navigates to the archive before opening the nudge", async () => {
    let urlWhenNudgeOpened: string | undefined;
    premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockImplementation(async () => {
      urlWhenNudgeOpened = router.url;
      return false;
    });

    await service.openArchiveWithUpgradeNudge();

    expect(router.navigate).toHaveBeenCalledWith(["/archive"]);
    expect(urlWhenNudgeOpened).toBe("/archive");
  });

  it("opens the nudge once with the archive options and a dismissal callback", async () => {
    premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);

    await service.openArchiveWithUpgradeNudge();

    expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledTimes(1);
    expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
      ARCHIVE_NUDGE_OPTIONS,
      expect.any(Function),
    );
  });

  it.each([true, false])("resolves with the nudge result (%s)", async (result) => {
    premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(result);

    await expect(service.openArchiveWithUpgradeNudge()).resolves.toBe(result);
  });

  it("does not open the nudge when navigation to the archive does not complete", async () => {
    (router.navigate as jest.Mock).mockResolvedValueOnce(false);

    await expect(service.openArchiveWithUpgradeNudge()).resolves.toBe(false);

    expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
  });

  it("does not open the nudge when the navigation is redirected away from the archive", async () => {
    router.resetConfig([
      { path: "archive", canActivate: [() => router.parseUrl("/other")], children: [] },
      { path: "other", children: [] },
    ]);

    await expect(service.openArchiveWithUpgradeNudge()).resolves.toBe(false);

    expect(router.url).toBe("/other");
    expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
  });

  it("returns to the vault list when the nudge fails after reaching the archive", async () => {
    premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockRejectedValue(
      new Error("nudge failed"),
    );

    await service.openArchiveWithUpgradeNudge();

    expect(router.url).toBe("/tabs/vault");
  });

  it("returns to the vault list when dismissed while on the archive", async () => {
    const onDismissed = await captureOnDismissed();
    expect(router.url).toBe("/archive");

    onDismissed();
    await flushPromises();

    expect(router.navigate).toHaveBeenLastCalledWith(["/tabs/vault"]);
    expect(router.url).toBe("/tabs/vault");
  });

  it("does not navigate when dismissed after the router has left the archive", async () => {
    const onDismissed = await captureOnDismissed();
    await router.navigate(["/other"]);
    (router.navigate as jest.Mock).mockClear();

    onDismissed();
    await flushPromises();

    expect(router.navigate).not.toHaveBeenCalled();
    expect(router.url).toBe("/other");
  });

  it("logs without a toast when returning to the vault list fails", async () => {
    const onDismissed = await captureOnDismissed();
    const error = new Error("navigation failed");
    (router.navigate as jest.Mock).mockRejectedValueOnce(error);

    onDismissed();
    await flushPromises();

    expect(logService.error).toHaveBeenCalledWith(
      "Failed to return to the vault from the archive upgrade nudge",
      error,
    );
    expect(toastService.showToast).not.toHaveBeenCalled();
  });

  it("logs, shows an error toast and resolves false when the nudge fails", async () => {
    const error = new Error("nudge failed");
    premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockRejectedValue(error);

    await expect(service.openArchiveWithUpgradeNudge()).resolves.toBe(false);

    expect(logService.error).toHaveBeenCalledWith(
      "Failed to show the archive upgrade nudge",
      error,
    );
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      message: "unexpectedError",
    });
  });
});
