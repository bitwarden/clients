import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, Subject } from "rxjs";

import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import {
  PremiumCheckoutPending,
  PremiumCheckoutPendingService,
} from "@bitwarden/common/billing/abstractions/account/premium-checkout-pending.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, DialogService, ToastService } from "@bitwarden/components";

import { PremiumCheckoutProcessingComponent } from "../components/premium-checkout-processing/premium-checkout-processing.component";

import { PremiumCheckoutReturnService } from "./premium-checkout-return.service";

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
};

describe("PremiumCheckoutReturnService", () => {
  const userId = "user-1" as UserId;
  const featureNameKey = "totpFeatureName";
  const upgradedToast = { variant: "success", message: "upgradedToPremium" };

  let service: PremiumCheckoutReturnService;
  let premiumCheckoutPendingService: MockProxy<PremiumCheckoutPendingService>;
  let syncService: MockProxy<SyncService>;
  let billingAccountProfileStateService: MockProxy<BillingAccountProfileStateService>;
  let dialogService: MockProxy<DialogService>;
  let toastService: MockProxy<ToastService>;
  let logService: MockProxy<LogService>;
  let dialogRef: MockProxy<DialogRef>;
  let premium$: BehaviorSubject<boolean>;
  let closed$: Subject<unknown>;
  let pendingState: PremiumCheckoutPending | null;

  beforeEach(() => {
    pendingState = null;
    premium$ = new BehaviorSubject(false);
    closed$ = new Subject();

    premiumCheckoutPendingService = mock<PremiumCheckoutPendingService>();
    premiumCheckoutPendingService.getCheckoutPending.mockImplementation(async () => pendingState);
    premiumCheckoutPendingService.clearCheckoutPending.mockImplementation(async () => {
      pendingState = null;
    });

    syncService = mock<SyncService>();
    syncService.fullSync.mockResolvedValue(true);

    billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(premium$);

    dialogRef = mock<DialogRef>();
    Object.defineProperty(dialogRef, "closed", { value: closed$ });
    dialogRef.close.mockImplementation(async () => {
      closed$.next(undefined);
      closed$.complete();
      return { closed: true };
    });
    dialogService = mock<DialogService>();
    dialogService.open.mockReturnValue(dialogRef);

    toastService = mock<ToastService>();
    logService = mock<LogService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    TestBed.configureTestingModule({
      providers: [
        PremiumCheckoutReturnService,
        {
          provide: BillingAccountProfileStateService,
          useValue: billingAccountProfileStateService,
        },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
        { provide: PremiumCheckoutPendingService, useValue: premiumCheckoutPendingService },
        { provide: SyncService, useValue: syncService },
        { provide: ToastService, useValue: toastService },
      ],
    });
    service = TestBed.inject(PremiumCheckoutReturnService);
  });

  it("does nothing when no checkout is pending", async () => {
    await service.handleReturn(userId);

    expect(syncService.fullSync).not.toHaveBeenCalled();
    expect(premiumCheckoutPendingService.clearCheckoutPending).not.toHaveBeenCalled();
    expect(toastService.showToast).not.toHaveBeenCalled();
    expect(dialogService.open).not.toHaveBeenCalled();
  });

  describe("a pending checkout without a feature name", () => {
    beforeEach(() => {
      pendingState = {};
    });

    it("syncs once, clears the pending checkout and shows nothing when Premium is not reflected", async () => {
      await service.handleReturn(userId);

      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
      expect(syncService.fullSync).toHaveBeenCalledWith(true);
      expect(premiumCheckoutPendingService.clearCheckoutPending).toHaveBeenCalledWith(userId);
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("still syncs once and clears when Premium is already reflected", async () => {
      premium$.next(true);

      await service.handleReturn(userId);

      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
      expect(syncService.fullSync).toHaveBeenCalledWith(true);
      expect(premiumCheckoutPendingService.clearCheckoutPending).toHaveBeenCalledWith(userId);
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(dialogService.open).not.toHaveBeenCalled();
    });
  });

  describe("a pending checkout with a feature name", () => {
    beforeEach(() => {
      pendingState = { featureNameKey };
    });

    it("syncs once, clears, then shows the toast with no surface when Premium is already reflected", async () => {
      premium$.next(true);

      await service.handleReturn(userId);

      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
      expect(syncService.fullSync).toHaveBeenCalledWith(true);
      expect(syncService.fullSync.mock.invocationCallOrder[0]).toBeLessThan(
        toastService.showToast.mock.invocationCallOrder[0],
      );
      expect(toastService.showToast).toHaveBeenCalledTimes(1);
      expect(toastService.showToast).toHaveBeenCalledWith(upgradedToast);
      expect(
        premiumCheckoutPendingService.clearCheckoutPending.mock.invocationCallOrder[0],
      ).toBeLessThan(toastService.showToast.mock.invocationCallOrder[0]);
      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("syncs once, then shows the toast with no surface when the sync brings Premium", async () => {
      syncService.fullSync.mockImplementation(async () => {
        premium$.next(true);
        return true;
      });

      await service.handleReturn(userId);

      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
      expect(syncService.fullSync).toHaveBeenCalledWith(true);
      expect(toastService.showToast).toHaveBeenCalledTimes(1);
      expect(toastService.showToast).toHaveBeenCalledWith(upgradedToast);
      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("syncs once, clears, then opens the processing surface when Premium is still not reflected", async () => {
      await service.handleReturn(userId);

      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
      expect(syncService.fullSync).toHaveBeenCalledWith(true);
      expect(dialogService.open).toHaveBeenCalledTimes(1);
      expect(dialogService.open).toHaveBeenCalledWith(
        PremiumCheckoutProcessingComponent,
        expect.objectContaining({ data: { featureNameKey } }),
      );
      expect(
        premiumCheckoutPendingService.clearCheckoutPending.mock.invocationCallOrder[0],
      ).toBeLessThan(dialogService.open.mock.invocationCallOrder[0]);
      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("still clears and opens the processing surface when the sync fails", async () => {
      syncService.fullSync.mockResolvedValue(false);

      await service.handleReturn(userId);

      expect(premiumCheckoutPendingService.clearCheckoutPending).toHaveBeenCalledWith(userId);
      expect(dialogService.open).toHaveBeenCalledTimes(1);
      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    describe("while the processing surface is open", () => {
      beforeEach(async () => {
        await service.handleReturn(userId);
      });

      it("shows the toast and closes the surface when Premium arrives for the handled user", () => {
        premium$.next(true);

        expect(billingAccountProfileStateService.hasPremiumFromAnySource$).toHaveBeenLastCalledWith(
          userId,
        );
        expect(toastService.showToast).toHaveBeenCalledTimes(1);
        expect(toastService.showToast).toHaveBeenCalledWith(upgradedToast);
        expect(dialogRef.close).toHaveBeenCalledTimes(1);
      });

      it("shows no toast when the user dismisses it before Premium arrives", () => {
        closed$.next(undefined);
        closed$.complete();
        premium$.next(true);

        expect(toastService.showToast).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
      });
    });
  });

  describe("overlapping returns", () => {
    it("ignores a return that starts while another is in progress", async () => {
      const read = deferred<PremiumCheckoutPending | null>();
      premiumCheckoutPendingService.getCheckoutPending.mockReturnValueOnce(read.promise);

      const first = service.handleReturn(userId);
      await service.handleReturn(userId);
      read.resolve({ featureNameKey });
      await first;

      expect(premiumCheckoutPendingService.getCheckoutPending).toHaveBeenCalledTimes(1);
      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
      expect(dialogService.open).toHaveBeenCalledTimes(1);
    });

    it("does nothing on a later return once the surface has opened", async () => {
      pendingState = { featureNameKey };

      await service.handleReturn(userId);
      await service.handleReturn(userId);

      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
      expect(dialogService.open).toHaveBeenCalledTimes(1);
    });
  });

  describe("when a step throws", () => {
    it("rejects and lets the next return run when reading the pending checkout fails", async () => {
      const error = new Error("state read failed");
      premiumCheckoutPendingService.getCheckoutPending.mockRejectedValueOnce(error);

      await expect(service.handleReturn(userId)).rejects.toBe(error);

      pendingState = { featureNameKey };
      premium$.next(true);
      await service.handleReturn(userId);

      expect(toastService.showToast).toHaveBeenCalledTimes(1);
    });

    it("keeps the pending checkout when clearing fails, so the next return syncs again and opens the surface", async () => {
      const error = new Error("state write failed");
      pendingState = { featureNameKey };
      premiumCheckoutPendingService.clearCheckoutPending.mockRejectedValueOnce(error);

      await expect(service.handleReturn(userId)).rejects.toBe(error);

      expect(dialogService.open).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();

      await service.handleReturn(userId);

      expect(syncService.fullSync).toHaveBeenCalledTimes(2);
      expect(dialogService.open).toHaveBeenCalledTimes(1);
    });
  });

  describe("resolvePendingReturn", () => {
    it("resolves false and does nothing when no checkout is pending and no return is running", async () => {
      await expect(service.resolvePendingReturn(userId)).resolves.toBe(false);

      expect(syncService.fullSync).not.toHaveBeenCalled();
      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("handles the pending return and resolves true when the user is still free", async () => {
      pendingState = { featureNameKey };

      await expect(service.resolvePendingReturn(userId)).resolves.toBe(true);

      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
      expect(syncService.fullSync).toHaveBeenCalledWith(true);
      expect(premiumCheckoutPendingService.clearCheckoutPending).toHaveBeenCalledWith(userId);
      expect(dialogService.open).toHaveBeenCalledTimes(1);
      expect(dialogService.open).toHaveBeenCalledWith(
        PremiumCheckoutProcessingComponent,
        expect.objectContaining({ data: { featureNameKey } }),
      );
    });

    it("resolves true without syncing again while a return is reconciling", async () => {
      pendingState = { featureNameKey };
      const sync = deferred<boolean>();
      syncService.fullSync.mockReturnValueOnce(sync.promise);

      const first = service.handleReturn(userId);
      await new Promise((resolve) => setTimeout(resolve, 0));

      await expect(service.resolvePendingReturn(userId)).resolves.toBe(true);

      sync.resolve(true);
      await first;

      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
      expect(dialogService.open).toHaveBeenCalledTimes(1);
    });

    it("resolves false while a return that found nothing pending is running", async () => {
      const read = deferred<PremiumCheckoutPending | null>();
      premiumCheckoutPendingService.getCheckoutPending.mockReturnValueOnce(read.promise);

      const first = service.handleReturn(userId);

      await expect(service.resolvePendingReturn(userId)).resolves.toBe(false);

      read.resolve(null);
      await first;

      expect(syncService.fullSync).not.toHaveBeenCalled();
      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("resolves true while the processing surface is open and false once it closes", async () => {
      pendingState = { featureNameKey };
      await service.handleReturn(userId);

      expect(pendingState).toBeNull();
      await expect(service.resolvePendingReturn(userId)).resolves.toBe(true);

      closed$.next(undefined);
      closed$.complete();

      await expect(service.resolvePendingReturn(userId)).resolves.toBe(false);
      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
    });

    it("resolves false once the processing surface closes itself because Premium arrived", async () => {
      pendingState = { featureNameKey };
      await service.handleReturn(userId);

      premium$.next(true);

      expect(dialogRef.close).toHaveBeenCalledTimes(1);
      await expect(service.resolvePendingReturn(userId)).resolves.toBe(false);
    });

    it("resolves true when a running return has not read the pending checkout yet", async () => {
      pendingState = { featureNameKey };
      const read = deferred<PremiumCheckoutPending | null>();
      premiumCheckoutPendingService.getCheckoutPending.mockReturnValueOnce(read.promise);

      const first = service.handleReturn(userId);

      await expect(service.resolvePendingReturn(userId)).resolves.toBe(true);
      expect(dialogService.open).not.toHaveBeenCalled();

      read.resolve(pendingState);
      await first;

      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
      expect(dialogService.open).toHaveBeenCalledTimes(1);
    });

    describe("a pending checkout without a feature name", () => {
      beforeEach(() => {
        pendingState = {};
      });

      it("resolves false and leaves the pending checkout for the next return", async () => {
        await expect(service.resolvePendingReturn(userId)).resolves.toBe(false);

        expect(syncService.fullSync).not.toHaveBeenCalled();
        expect(premiumCheckoutPendingService.clearCheckoutPending).not.toHaveBeenCalled();
        expect(dialogService.open).not.toHaveBeenCalled();
      });

      it("resolves false while a return is reconciling it", async () => {
        const sync = deferred<boolean>();
        syncService.fullSync.mockReturnValueOnce(sync.promise);

        const first = service.handleReturn(userId);
        await new Promise((resolve) => setTimeout(resolve, 0));

        await expect(service.resolvePendingReturn(userId)).resolves.toBe(false);

        sync.resolve(true);
        await first;

        expect(syncService.fullSync).toHaveBeenCalledTimes(1);
        expect(dialogService.open).not.toHaveBeenCalled();
      });
    });

    describe("when a step throws", () => {
      const expectLogged = (error: Error) => {
        expect(logService.error).toHaveBeenCalledTimes(1);
        expect(logService.error).toHaveBeenCalledWith(
          "Failed to resolve the pending premium checkout return",
          error,
        );
      };

      it("logs and resolves false when reading the pending checkout fails", async () => {
        const error = new Error("state read failed");
        premiumCheckoutPendingService.getCheckoutPending.mockRejectedValueOnce(error);

        await expect(service.resolvePendingReturn(userId)).resolves.toBe(false);

        expectLogged(error);
        expect(syncService.fullSync).not.toHaveBeenCalled();
        expect(dialogService.open).not.toHaveBeenCalled();
      });

      it("logs and resolves false when the sync throws, then handles the return on the next call", async () => {
        const error = new Error("sync failed");
        pendingState = { featureNameKey };
        syncService.fullSync.mockRejectedValueOnce(error);

        await expect(service.resolvePendingReturn(userId)).resolves.toBe(false);

        expectLogged(error);
        expect(dialogService.open).not.toHaveBeenCalled();

        await expect(service.resolvePendingReturn(userId)).resolves.toBe(true);

        expect(syncService.fullSync).toHaveBeenCalledTimes(2);
        expect(dialogService.open).toHaveBeenCalledTimes(1);
      });

      it("logs and resolves false when clearing fails, then handles the return on the next call", async () => {
        const error = new Error("state write failed");
        pendingState = { featureNameKey };
        premiumCheckoutPendingService.clearCheckoutPending.mockRejectedValueOnce(error);

        await expect(service.resolvePendingReturn(userId)).resolves.toBe(false);

        expectLogged(error);
        expect(dialogService.open).not.toHaveBeenCalled();

        await expect(service.resolvePendingReturn(userId)).resolves.toBe(true);

        expect(syncService.fullSync).toHaveBeenCalledTimes(2);
        expect(dialogService.open).toHaveBeenCalledTimes(1);
      });
    });
  });
});
