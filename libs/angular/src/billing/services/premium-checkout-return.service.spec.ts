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

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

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

  const closeSurface = async (): Promise<void> => {
    closed$.next(undefined);
    closed$.complete();
    await flush();
  };

  beforeEach(() => {
    pendingState = null;
    premium$ = new BehaviorSubject(false);
    closed$ = new Subject();

    premiumCheckoutPendingService = mock<PremiumCheckoutPendingService>();
    premiumCheckoutPendingService.getCheckoutPending.mockImplementation(async () => pendingState);
    premiumCheckoutPendingService.clearCheckoutPending.mockImplementation(async () => {
      pendingState = null;
    });
    premiumCheckoutPendingService.acknowledgeCheckoutPending.mockImplementation(async () => {
      pendingState = pendingState && { ...pendingState, acknowledged: true };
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

    it("syncs once, then opens the processing surface without clearing when Premium is still not reflected", async () => {
      await service.handleReturn(userId);

      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
      expect(syncService.fullSync).toHaveBeenCalledWith(true);
      expect(dialogService.open).toHaveBeenCalledTimes(1);
      expect(dialogService.open).toHaveBeenCalledWith(
        PremiumCheckoutProcessingComponent,
        expect.objectContaining({ data: { featureNameKey } }),
      );
      expect(premiumCheckoutPendingService.clearCheckoutPending).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("still opens the processing surface when the sync fails", async () => {
      syncService.fullSync.mockResolvedValue(false);

      await service.handleReturn(userId);

      expect(dialogService.open).toHaveBeenCalledTimes(1);
      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    describe("while the processing surface is open", () => {
      beforeEach(async () => {
        await service.handleReturn(userId);
      });

      it("keeps the pending checkout", () => {
        expect(pendingState).toEqual({ featureNameKey });
      });

      it("shows the toast, closes the surface and clears when Premium arrives for the handled user", async () => {
        premium$.next(true);
        await flush();

        expect(billingAccountProfileStateService.hasPremiumFromAnySource$).toHaveBeenLastCalledWith(
          userId,
        );
        expect(toastService.showToast).toHaveBeenCalledTimes(1);
        expect(toastService.showToast).toHaveBeenCalledWith(upgradedToast);
        expect(dialogRef.close).toHaveBeenCalledTimes(1);
        expect(premiumCheckoutPendingService.clearCheckoutPending).toHaveBeenCalledWith(userId);
        expect(dialogRef.close.mock.invocationCallOrder[0]).toBeLessThan(
          premiumCheckoutPendingService.clearCheckoutPending.mock.invocationCallOrder[0],
        );
      });

      it("acknowledges the checkout when the user dismisses it before Premium arrives", async () => {
        await closeSurface();

        expect(premiumCheckoutPendingService.acknowledgeCheckoutPending).toHaveBeenCalledWith(
          userId,
        );
        expect(pendingState).toEqual({ featureNameKey, acknowledged: true });
      });
    });
  });

  describe("an acknowledged checkout", () => {
    beforeEach(() => {
      pendingState = { featureNameKey, acknowledged: true };
    });

    it("clears and shows the toast when the sync brings Premium", async () => {
      syncService.fullSync.mockImplementation(async () => {
        premium$.next(true);
        return true;
      });

      await service.handleReturn(userId);
      await flush();

      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
      expect(syncService.fullSync).toHaveBeenCalledWith(false);
      expect(pendingState).toBeNull();
      expect(toastService.showToast).toHaveBeenCalledTimes(1);
      expect(toastService.showToast).toHaveBeenCalledWith(upgradedToast);
    });

    it("checks again on each return, without reopening the surface, until Premium arrives", async () => {
      await service.handleReturn(userId);
      await flush();
      await service.handleReturn(userId);
      await flush();

      expect(syncService.fullSync).toHaveBeenCalledTimes(2);
      expect(pendingState).toEqual({ featureNameKey, acknowledged: true });
      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("resolves before the sync finishes", async () => {
      const sync = deferred<boolean>();
      syncService.fullSync.mockReturnValue(sync.promise);

      await expect(service.handleReturn(userId)).resolves.toBeUndefined();

      sync.resolve(true);
      await flush();
    });

    it("shows the toast once when returns overlap", async () => {
      const sync = deferred<boolean>();
      syncService.fullSync.mockReturnValue(sync.promise);

      await service.handleReturn(userId);
      await service.handleReturn(userId);
      premium$.next(true);
      sync.resolve(true);
      await flush();

      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
      expect(toastService.showToast).toHaveBeenCalledTimes(1);
    });

    it("logs a failed check and lets the next return run", async () => {
      const error = new Error("sync failed");
      syncService.fullSync.mockRejectedValueOnce(error);

      await service.handleReturn(userId);
      await flush();

      expect(logService.error).toHaveBeenCalledWith(
        "Failed to recheck the acknowledged premium checkout",
        error,
      );

      await service.handleReturn(userId);
      expect(syncService.fullSync).toHaveBeenCalledTimes(2);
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

    it("does nothing on a later return while the surface is open", async () => {
      pendingState = { featureNameKey };

      await service.handleReturn(userId);
      await service.handleReturn(userId);

      expect(syncService.fullSync).toHaveBeenCalledTimes(1);
      expect(dialogService.open).toHaveBeenCalledTimes(1);
    });

    it("handles a later checkout once the surface has closed", async () => {
      pendingState = { featureNameKey };
      await service.handleReturn(userId);
      await closeSurface();

      pendingState = { featureNameKey };
      await service.handleReturn(userId);

      expect(syncService.fullSync).toHaveBeenCalledTimes(2);
      expect(dialogService.open).toHaveBeenCalledTimes(2);
    });

    it("syncs again and reopens the surface when the popup reopens before the surface was closed", async () => {
      pendingState = { featureNameKey };
      await service.handleReturn(userId);

      const reopened = TestBed.runInInjectionContext(() => new PremiumCheckoutReturnService());
      await reopened.handleReturn(userId);

      expect(syncService.fullSync).toHaveBeenCalledTimes(2);
      expect(dialogService.open).toHaveBeenCalledTimes(2);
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

    it("rejects without the toast when clearing fails, so the next return syncs again and shows it", async () => {
      const error = new Error("state write failed");
      pendingState = { featureNameKey };
      premium$.next(true);
      premiumCheckoutPendingService.clearCheckoutPending.mockRejectedValueOnce(error);

      await expect(service.handleReturn(userId)).rejects.toBe(error);

      expect(toastService.showToast).not.toHaveBeenCalled();

      await service.handleReturn(userId);

      expect(syncService.fullSync).toHaveBeenCalledTimes(2);
      expect(toastService.showToast).toHaveBeenCalledTimes(1);
    });

    it("logs when acknowledging fails as the surface closes, so the next return syncs again and reopens it", async () => {
      const error = new Error("state write failed");
      pendingState = { featureNameKey };
      premiumCheckoutPendingService.acknowledgeCheckoutPending.mockRejectedValueOnce(error);
      await service.handleReturn(userId);

      await closeSurface();

      expect(logService.error).toHaveBeenCalledTimes(1);
      expect(logService.error).toHaveBeenCalledWith(
        "Failed to update the pending premium checkout",
        error,
      );

      await service.handleReturn(userId);

      expect(syncService.fullSync).toHaveBeenCalledTimes(2);
      expect(dialogService.open).toHaveBeenCalledTimes(2);
    });
  });
});
