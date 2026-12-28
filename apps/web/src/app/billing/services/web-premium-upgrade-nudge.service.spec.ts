import { Dialog as CdkDialog } from "@angular/cdk/dialog";
import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { of, Subject, throwError } from "rxjs";

import {
  PremiumUpgradeNudgeComponent,
  PremiumUpgradeNudgeDialogData,
} from "@bitwarden/angular/billing/components/premium-upgrade-nudge/premium-upgrade-nudge.component";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { PremiumUpgradeNudgeOptions } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { PersonalSubscriptionPricingTierIds } from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { UserId } from "@bitwarden/common/types/guid";
import { DIALOG_DATA, DialogConfig, DialogService } from "@bitwarden/components";

import {
  UnifiedUpgradeDialogComponent,
  UnifiedUpgradeDialogStatus,
  UnifiedUpgradeDialogStep,
} from "../individual/upgrade/unified-upgrade-dialog/unified-upgrade-dialog.component";

import { WebPremiumUpgradeNudgeService } from "./web-premium-upgrade-nudge.service";

@Component({
  selector: "app-stub-nudge",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubNudgeComponent {
  readonly data = inject<PremiumUpgradeNudgeDialogData>(DIALOG_DATA);
}

@Component({
  selector: "app-stub-other-dialog",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubOtherDialogComponent {}

describe("WebPremiumUpgradeNudgeService", () => {
  let service: WebPremiumUpgradeNudgeService;
  let accountService: MockProxy<AccountService>;
  let billingAccountProfileStateService: MockProxy<BillingAccountProfileStateService>;
  let dialogService: MockProxy<DialogService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let router: MockProxy<Router>;
  let syncService: MockProxy<SyncService>;
  let logService: MockProxy<LogService>;

  let nudgeOpen: jest.SpyInstance;
  let unifiedOpen: jest.SpyInstance;
  let unifiedClosed: Subject<{ status: string } | undefined>;

  const account = { id: "user-id" as UserId } as Account;
  const options: PremiumUpgradeNudgeOptions = {
    titleKey: "title",
    descriptionKey: "description",
  };

  beforeEach(() => {
    accountService = mock<AccountService>();
    billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    dialogService = mock<DialogService>();
    platformUtilsService = mock<PlatformUtilsService>();
    router = mock<Router>();
    syncService = mock<SyncService>();
    logService = mock<LogService>();

    accountService.activeAccount$ = of(account);
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(false));
    platformUtilsService.isSelfHost.mockReturnValue(false);
    syncService.fullSync.mockResolvedValue(true);

    nudgeOpen = jest.spyOn(PremiumUpgradeNudgeComponent, "open").mockReturnValue({} as any);
    unifiedClosed = new Subject();
    unifiedOpen = jest
      .spyOn(UnifiedUpgradeDialogComponent, "open")
      .mockReturnValue({ closed: unifiedClosed.asObservable() } as any);

    TestBed.configureTestingModule({
      providers: [
        WebPremiumUpgradeNudgeService,
        { provide: AccountService, useValue: accountService },
        {
          provide: BillingAccountProfileStateService,
          useValue: billingAccountProfileStateService,
        },
        { provide: DialogService, useValue: dialogService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: Router, useValue: router },
        { provide: SyncService, useValue: syncService },
        { provide: LogService, useValue: logService },
      ],
    });

    service = TestBed.inject(WebPremiumUpgradeNudgeService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("returns true and opens no nudge for a Premium user", async () => {
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(true));

    const result = await service.hasPremiumOrShowUpgradeNudge(options);

    expect(result).toBe(true);
    expect(nudgeOpen).not.toHaveBeenCalled();
  });

  it("opens the nudge and returns false for a free user", async () => {
    const result = await service.hasPremiumOrShowUpgradeNudge(options);

    expect(result).toBe(false);
    expect(nudgeOpen).toHaveBeenCalledWith(dialogService, {
      data: { options, upgrade: expect.any(Function) },
    });
  });

  it("rejects without returning true when the Premium read errors", async () => {
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(
      throwError(() => new Error("read failed")),
    );

    await expect(service.hasPremiumOrShowUpgradeNudge(options)).rejects.toThrow("read failed");
    expect(nudgeOpen).not.toHaveBeenCalled();
  });

  it("rejects when there is no active account", async () => {
    accountService.activeAccount$ = of(null);

    await expect(service.hasPremiumOrShowUpgradeNudge(options)).rejects.toThrow(
      "Null or undefined account",
    );
    expect(nudgeOpen).not.toHaveBeenCalled();
  });

  describe("with a nudge already open", () => {
    let cdkDialog: CdkDialog;

    const latestOptions: PremiumUpgradeNudgeOptions = {
      titleKey: "latestTitle",
      descriptionKey: "latestDescription",
    };

    const openNudgeOptions = () =>
      cdkDialog.openDialogs.map(
        (ref) => (ref.componentInstance as StubNudgeComponent).data.options,
      );

    beforeEach(() => {
      nudgeOpen.mockImplementation(
        (dialogs: DialogService, config: DialogConfig<PremiumUpgradeNudgeDialogData>) =>
          dialogs.open(StubNudgeComponent, config),
      );

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          WebPremiumUpgradeNudgeService,
          DialogService,
          provideRouter([]),
          { provide: AccountService, useValue: accountService },
          {
            provide: BillingAccountProfileStateService,
            useValue: billingAccountProfileStateService,
          },
          { provide: PlatformUtilsService, useValue: platformUtilsService },
          { provide: SyncService, useValue: syncService },
          { provide: LogService, useValue: logService },
        ],
      });

      service = TestBed.inject(WebPremiumUpgradeNudgeService);
      cdkDialog = TestBed.inject(CdkDialog);
    });

    afterEach(() => {
      cdkDialog.closeAll();
    });

    it("leaves one nudge open when it is requested again", async () => {
      const first = await service.hasPremiumOrShowUpgradeNudge(options);
      const second = await service.hasPremiumOrShowUpgradeNudge(options);

      expect(first).toBe(false);
      expect(second).toBe(false);
      expect(openNudgeOptions()).toEqual([options]);
    });

    it("shows the most recently requested nudge", async () => {
      await service.hasPremiumOrShowUpgradeNudge(options);
      await service.hasPremiumOrShowUpgradeNudge(latestOptions);

      expect(openNudgeOptions()).toEqual([latestOptions]);
    });

    it("leaves only the latest nudge open after a third request", async () => {
      await service.hasPremiumOrShowUpgradeNudge(options);
      await service.hasPremiumOrShowUpgradeNudge(options);
      await service.hasPremiumOrShowUpgradeNudge(latestOptions);

      expect(openNudgeOptions()).toEqual([latestOptions]);
    });

    it("keeps another open dialog open when the nudge is replaced", async () => {
      TestBed.inject(DialogService).open(StubOtherDialogComponent);

      await service.hasPremiumOrShowUpgradeNudge(options);
      await service.hasPremiumOrShowUpgradeNudge(options);

      expect(cdkDialog.openDialogs.map((ref) => ref.componentInstance?.constructor)).toEqual([
        StubOtherDialogComponent,
        StubNudgeComponent,
      ]);
    });

    it("leaves one nudge open when two requests overlap", async () => {
      await Promise.all([
        service.hasPremiumOrShowUpgradeNudge(options),
        service.hasPremiumOrShowUpgradeNudge(options),
      ]);

      expect(openNudgeOptions()).toEqual([options]);
    });

    it("opens a nudge again after the previous one was dismissed", async () => {
      await service.hasPremiumOrShowUpgradeNudge(options);
      await nudgeOpen.mock.results[0].value.close();
      expect(openNudgeOptions()).toEqual([]);

      await service.hasPremiumOrShowUpgradeNudge(options);

      expect(openNudgeOptions()).toEqual([options]);
    });
  });

  describe("upgrade handler", () => {
    const runUpgrade = async () => {
      await service.hasPremiumOrShowUpgradeNudge(options);
      const upgrade = nudgeOpen.mock.calls[0][1].data.upgrade as () => Promise<void>;
      await upgrade();
    };

    it("opens the in-app unified dialog on the Premium payment step for a cloud user", async () => {
      await runUpgrade();

      expect(unifiedOpen).toHaveBeenCalledWith(dialogService, {
        data: {
          account,
          initialStep: UnifiedUpgradeDialogStep.Payment,
          selectedPlan: PersonalSubscriptionPricingTierIds.Premium,
        },
      });
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("routes to the subscription page for a self-hosted deployment", async () => {
      platformUtilsService.isSelfHost.mockReturnValue(true);

      await runUpgrade();

      expect(router.navigate).toHaveBeenCalledWith(["settings/subscription/premium"]);
      expect(unifiedOpen).not.toHaveBeenCalled();
    });

    it("resolves without waiting for the unified dialog to close", async () => {
      await runUpgrade();

      // unifiedClosed never emitted, yet the handler above already resolved.
      expect(unifiedOpen).toHaveBeenCalled();
      expect(syncService.fullSync).not.toHaveBeenCalled();
    });

    it("runs a full sync after an upgrade to Premium", async () => {
      await runUpgrade();

      unifiedClosed.next({ status: UnifiedUpgradeDialogStatus.UpgradedToPremium });

      expect(syncService.fullSync).toHaveBeenCalledWith(true);
    });

    it("runs a full sync after an upgrade to Families", async () => {
      await runUpgrade();

      unifiedClosed.next({ status: UnifiedUpgradeDialogStatus.UpgradedToFamilies });

      expect(syncService.fullSync).toHaveBeenCalledWith(true);
    });

    it("does not sync when the unified dialog closes without an upgrade", async () => {
      await runUpgrade();

      unifiedClosed.next(undefined);

      expect(syncService.fullSync).not.toHaveBeenCalled();
    });

    it("logs when the post-upgrade sync fails", async () => {
      const error = new Error("sync failed");
      syncService.fullSync.mockRejectedValue(error);

      await runUpgrade();
      unifiedClosed.next({ status: UnifiedUpgradeDialogStatus.UpgradedToPremium });
      await Promise.resolve();

      expect(logService.error).toHaveBeenCalledWith("Post-upgrade sync failed", error);
    });
  });

  describe("openPremiumCheckout", () => {
    it("opens the in-app unified dialog on the Premium payment step without the nudge", async () => {
      await service.openPremiumCheckout();

      expect(unifiedOpen).toHaveBeenCalledWith(dialogService, {
        data: {
          account,
          initialStep: UnifiedUpgradeDialogStep.Payment,
          selectedPlan: PersonalSubscriptionPricingTierIds.Premium,
        },
      });
      expect(nudgeOpen).not.toHaveBeenCalled();
    });

    it("routes to the subscription page for a self-hosted deployment", async () => {
      platformUtilsService.isSelfHost.mockReturnValue(true);

      await service.openPremiumCheckout();

      expect(router.navigate).toHaveBeenCalledWith(["settings/subscription/premium"]);
      expect(unifiedOpen).not.toHaveBeenCalled();
    });

    it("rejects when there is no active account", async () => {
      accountService.activeAccount$ = of(null);

      await expect(service.openPremiumCheckout()).rejects.toThrow("Null or undefined account");
      expect(unifiedOpen).not.toHaveBeenCalled();
    });
  });
});
