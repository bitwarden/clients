import { Provider } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of, Subject, throwError } from "rxjs";

import { ClientType } from "@bitwarden/client-type";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import {
  PremiumCheckoutPending,
  PremiumCheckoutPendingService,
} from "@bitwarden/common/billing/abstractions/account/premium-checkout-pending.service";
import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/billing-api.service.abstraction";
import { PremiumUpgradeNudgeOptions } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { PremiumCheckoutSessionResponse } from "@bitwarden/common/billing/models/response/premium-checkout-session.response";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import {
  Environment,
  EnvironmentService,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, DialogService, ToastService } from "@bitwarden/components";

import { PremiumCheckoutProcessingComponent } from "../components/premium-checkout-processing/premium-checkout-processing.component";
import {
  PremiumUpgradeNudgeComponent,
  PremiumUpgradeNudgeDialogData,
} from "../components/premium-upgrade-nudge/premium-upgrade-nudge.component";

import { ExternalCheckoutPremiumUpgradeNudgeService } from "./external-checkout-premium-upgrade-nudge.service";
import { PremiumCheckoutReturnService } from "./premium-checkout-return.service";

describe("ExternalCheckoutPremiumUpgradeNudgeService", () => {
  let service: ExternalCheckoutPremiumUpgradeNudgeService;
  let accountService: MockProxy<AccountService>;
  let billingAccountProfileStateService: MockProxy<BillingAccountProfileStateService>;
  let dialogService: MockProxy<DialogService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let environmentService: MockProxy<EnvironmentService>;
  let configService: MockProxy<ConfigService>;
  let billingApiService: MockProxy<BillingApiServiceAbstraction>;
  let premiumCheckoutPendingService: MockProxy<PremiumCheckoutPendingService>;
  let toastService: MockProxy<ToastService>;
  let i18nService: MockProxy<I18nService>;
  let logService: MockProxy<LogService>;
  let syncService: MockProxy<SyncService>;

  let activeAccount$: BehaviorSubject<Account | null>;
  let environment: MockProxy<Environment>;
  let flags: Partial<Record<FeatureFlag, boolean>>;
  let openSpy: jest.SpyInstance;
  let sharedProviders: Provider[];

  const userId = "user-id" as UserId;
  const account = { id: userId } as Account;
  const checkoutSessionUrl = "https://checkout.stripe.com/session";
  const webVaultUrl = "https://vault.bitwarden.com";
  const webVaultSubscriptionUrl =
    webVaultUrl + "/#/settings/subscription/premium?callToAction=upgradeToPremium";
  const options: PremiumUpgradeNudgeOptions = {
    titleKey: "title",
    descriptionKey: "description",
    image: "totp",
    checkoutFeatureNameKey: "authenticatorFeature",
  };

  const openedData = (): PremiumUpgradeNudgeDialogData => openSpy.mock.calls[0][1].data;

  const openNudgeAndUpgrade = async (nudgeOptions = options): Promise<void> => {
    await service.hasPremiumOrShowUpgradeNudge(nudgeOptions);
    await openedData().upgrade();
  };

  beforeEach(() => {
    accountService = mock<AccountService>();
    billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    dialogService = mock<DialogService>();
    platformUtilsService = mock<PlatformUtilsService>();
    environmentService = mock<EnvironmentService>();
    configService = mock<ConfigService>();
    billingApiService = mock<BillingApiServiceAbstraction>();
    premiumCheckoutPendingService = mock<PremiumCheckoutPendingService>();
    toastService = mock<ToastService>();
    i18nService = mock<I18nService>();
    logService = mock<LogService>();
    syncService = mock<SyncService>();
    syncService.fullSync.mockResolvedValue(true);

    activeAccount$ = new BehaviorSubject<Account | null>(account);
    accountService.activeAccount$ = activeAccount$;
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(false));
    platformUtilsService.getClientType.mockReturnValue(ClientType.Browser);

    environment = mock<Environment>();
    environment.isCloud.mockReturnValue(true);
    environment.getWebVaultUrl.mockReturnValue(webVaultUrl);
    environmentService.environment$ = new BehaviorSubject<Environment>(environment);

    flags = {};
    configService.getFeatureFlag.mockImplementation(async (flag) => flags[flag] ?? false);

    billingApiService.createPremiumCheckoutSession.mockResolvedValue(
      new PremiumCheckoutSessionResponse({ CheckoutSessionUrl: checkoutSessionUrl }),
    );
    premiumCheckoutPendingService.markCheckoutLaunched.mockResolvedValue();
    premiumCheckoutPendingService.getCheckoutPending.mockResolvedValue(null);
    i18nService.t.mockImplementation((key: string) => key);

    openSpy = jest.spyOn(PremiumUpgradeNudgeComponent, "open").mockReturnValue(mock());

    sharedProviders = [
      ExternalCheckoutPremiumUpgradeNudgeService,
      { provide: AccountService, useValue: accountService },
      {
        provide: BillingAccountProfileStateService,
        useValue: billingAccountProfileStateService,
      },
      { provide: DialogService, useValue: dialogService },
      { provide: PlatformUtilsService, useValue: platformUtilsService },
      { provide: EnvironmentService, useValue: environmentService },
      { provide: ConfigService, useValue: configService },
      { provide: BillingApiServiceAbstraction, useValue: billingApiService },
      { provide: PremiumCheckoutPendingService, useValue: premiumCheckoutPendingService },
      { provide: ToastService, useValue: toastService },
      { provide: I18nService, useValue: i18nService },
      { provide: LogService, useValue: logService },
      { provide: SyncService, useValue: syncService },
    ];

    TestBed.configureTestingModule({ providers: sharedProviders });

    service = TestBed.inject(ExternalCheckoutPremiumUpgradeNudgeService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("hasPremiumOrShowUpgradeNudge", () => {
    it("resolves true and opens nothing for a premium user", async () => {
      billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(true));

      await expect(service.hasPremiumOrShowUpgradeNudge(options)).resolves.toBe(true);

      expect(billingAccountProfileStateService.hasPremiumFromAnySource$).toHaveBeenCalledWith(
        userId,
      );
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("resolves false and opens the nudge with the given options for a free user", async () => {
      await expect(service.hasPremiumOrShowUpgradeNudge(options)).resolves.toBe(false);

      expect(premiumCheckoutPendingService.getCheckoutPending).toHaveBeenCalledWith(userId);
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(openSpy.mock.calls[0][0]).toBe(dialogService);
      expect(openedData().options).toBe(options);
    });

    describe("when a checkout with a feature name is pending", () => {
      beforeEach(() => {
        premiumCheckoutPendingService.getCheckoutPending.mockResolvedValue({
          featureNameKey: "authenticatorFeature",
        });
      });

      it.each([ClientType.Browser, ClientType.Desktop])(
        "resolves false and opens no nudge when the user is still free on %s",
        async (clientType) => {
          platformUtilsService.getClientType.mockReturnValue(clientType);

          await expect(service.hasPremiumOrShowUpgradeNudge(options)).resolves.toBe(false);

          expect(openSpy).not.toHaveBeenCalled();
          expect(dialogService.open).not.toHaveBeenCalled();
        },
      );

      it("resolves true and opens no nudge when Premium is reflected", async () => {
        billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(true));

        await expect(service.hasPremiumOrShowUpgradeNudge(options)).resolves.toBe(true);

        expect(openSpy).not.toHaveBeenCalled();
      });
    });

    it("opens the nudge when the pending checkout has no feature name", async () => {
      premiumCheckoutPendingService.getCheckoutPending.mockResolvedValue({});

      await expect(service.hasPremiumOrShowUpgradeNudge(options)).resolves.toBe(false);

      expect(openSpy).toHaveBeenCalledTimes(1);
    });

    it("reads the pending checkout before Premium", async () => {
      await service.hasPremiumOrShowUpgradeNudge(options);

      expect(
        premiumCheckoutPendingService.getCheckoutPending.mock.invocationCallOrder[0],
      ).toBeLessThan(
        billingAccountProfileStateService.hasPremiumFromAnySource$.mock.invocationCallOrder[0],
      );
    });

    it("rejects and opens nothing when the pending checkout read errors", async () => {
      const error = new Error("state read failed");
      premiumCheckoutPendingService.getCheckoutPending.mockRejectedValue(error);

      await expect(service.hasPremiumOrShowUpgradeNudge(options)).rejects.toBe(error);

      expect(openSpy).not.toHaveBeenCalled();
    });

    it("rejects and opens nothing when the premium read errors", async () => {
      const error = new Error("state read failed");
      billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(
        throwError(() => error),
      );

      await expect(service.hasPremiumOrShowUpgradeNudge(options)).rejects.toBe(error);

      expect(openSpy).not.toHaveBeenCalled();
    });

    it("rejects without reading premium when there is no active account", async () => {
      activeAccount$.next(null);

      await expect(service.hasPremiumOrShowUpgradeNudge(options)).rejects.toThrow(
        "Null or undefined account",
      );

      expect(billingAccountProfileStateService.hasPremiumFromAnySource$).not.toHaveBeenCalled();
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("opens the nudge with disableClose on the browser extension", async () => {
      await service.hasPremiumOrShowUpgradeNudge(options);

      expect(openSpy.mock.calls[0][1].disableClose).toBe(true);
    });

    it("opens the nudge without disableClose on desktop", async () => {
      platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);

      await service.hasPremiumOrShowUpgradeNudge(options);

      expect(openSpy.mock.calls[0][1].disableClose).toBe(false);
    });

    it("opens the nudge without disableClose on the browser extension when closeOnBackdropClick is set", async () => {
      await service.hasPremiumOrShowUpgradeNudge({ ...options, closeOnBackdropClick: true });

      expect(openSpy.mock.calls[0][1].disableClose).toBe(false);
    });
  });

  describe("openPremiumCheckout", () => {
    it("launches checkout and marks it launched with the feature", async () => {
      flags[FeatureFlag.PM34515_BrowserDesktopCheckout] = true;

      await service.openPremiumCheckout("authenticatorFeature");

      expect(billingApiService.createPremiumCheckoutSession).toHaveBeenCalledWith({
        platform: "browser",
      });
      expect(platformUtilsService.launchUri).toHaveBeenCalledWith(checkoutSessionUrl);
      expect(premiumCheckoutPendingService.markCheckoutLaunched).toHaveBeenCalledWith(userId, {
        featureNameKey: "authenticatorFeature",
      });
    });

    it("marks checkout launched with an undefined feature when none is given", async () => {
      flags[FeatureFlag.PM34515_BrowserDesktopCheckout] = true;

      await service.openPremiumCheckout();

      expect(premiumCheckoutPendingService.markCheckoutLaunched).toHaveBeenCalledWith(userId, {
        featureNameKey: undefined,
      });
    });

    it("launches the web vault subscription page when external checkout is disabled", async () => {
      await service.openPremiumCheckout("authenticatorFeature");

      expect(billingApiService.createPremiumCheckoutSession).not.toHaveBeenCalled();
      expect(platformUtilsService.launchUri).toHaveBeenCalledWith(webVaultSubscriptionUrl);
    });

    it("rejects without launching anything when there is no active account", async () => {
      activeAccount$.next(null);

      await expect(service.openPremiumCheckout("authenticatorFeature")).rejects.toThrow(
        "Null or undefined account",
      );

      expect(platformUtilsService.launchUri).not.toHaveBeenCalled();
    });
  });

  describe("onDismissed", () => {
    let closed$: Subject<unknown>;
    let onDismissed: jest.Mock;

    const closeNudge = async (): Promise<void> => {
      closed$.next(undefined);
      closed$.complete();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };

    beforeEach(() => {
      closed$ = new Subject<unknown>();
      onDismissed = jest.fn();
      const dialogRef = mock<DialogRef<unknown, PremiumUpgradeNudgeComponent>>();
      Object.defineProperty(dialogRef, "closed", { value: closed$ });
      openSpy.mockReturnValue(dialogRef);
    });

    it("is called when the nudge closes without an upgrade", async () => {
      await service.hasPremiumOrShowUpgradeNudge(options, onDismissed);

      await closeNudge();

      expect(onDismissed).toHaveBeenCalledTimes(1);
    });

    it("is called when the nudge closes after checkout fails to start", async () => {
      billingApiService.createPremiumCheckoutSession.mockRejectedValue(new Error("api failed"));
      flags[FeatureFlag.PM34515_BrowserDesktopCheckout] = true;
      await service.hasPremiumOrShowUpgradeNudge(options, onDismissed);

      await openedData().upgrade();
      await closeNudge();

      expect(onDismissed).toHaveBeenCalledTimes(1);
    });

    it("is not called when the nudge closes after checkout starts", async () => {
      flags[FeatureFlag.PM34515_BrowserDesktopCheckout] = true;
      await service.hasPremiumOrShowUpgradeNudge(options, onDismissed);

      await openedData().upgrade();
      await closeNudge();

      expect(platformUtilsService.launchUri).toHaveBeenCalledWith(checkoutSessionUrl);
      expect(onDismissed).not.toHaveBeenCalled();
    });

    it("is not called when the nudge closes after the web vault subscription page is launched", async () => {
      await service.hasPremiumOrShowUpgradeNudge(options, onDismissed);

      await openedData().upgrade();
      await closeNudge();

      expect(platformUtilsService.launchUri).toHaveBeenCalledWith(webVaultSubscriptionUrl);
      expect(onDismissed).not.toHaveBeenCalled();
    });

    it("does not observe the close when no onDismissed is given", async () => {
      await service.hasPremiumOrShowUpgradeNudge(options);

      expect(closed$.observed).toBe(false);
    });

    it("is not called or observed when a pending checkout holds the nudge back", async () => {
      premiumCheckoutPendingService.getCheckoutPending.mockResolvedValue({
        featureNameKey: "authenticatorFeature",
      });

      await expect(service.hasPremiumOrShowUpgradeNudge(options, onDismissed)).resolves.toBe(false);
      await closeNudge();

      expect(openSpy).not.toHaveBeenCalled();
      expect(closed$.observed).toBe(false);
      expect(onDismissed).not.toHaveBeenCalled();
    });
  });

  describe("upgrade handler", () => {
    describe("when external checkout is enabled on cloud", () => {
      beforeEach(() => {
        flags[FeatureFlag.PM34515_BrowserDesktopCheckout] = true;
      });

      it("creates a browser checkout session, launches it and marks checkout launched with the feature", async () => {
        await openNudgeAndUpgrade();

        expect(billingApiService.createPremiumCheckoutSession).toHaveBeenCalledWith({
          platform: "browser",
        });
        expect(platformUtilsService.launchUri).toHaveBeenCalledWith(checkoutSessionUrl);
        expect(premiumCheckoutPendingService.markCheckoutLaunched).toHaveBeenCalledWith(userId, {
          featureNameKey: "authenticatorFeature",
        });
        expect(toastService.showToast).not.toHaveBeenCalled();
      });

      it("marks checkout launched with an undefined feature when none is given", async () => {
        await openNudgeAndUpgrade({
          titleKey: "title",
          descriptionKey: "description",
          image: "totp",
        });

        expect(premiumCheckoutPendingService.markCheckoutLaunched).toHaveBeenCalledWith(userId, {
          featureNameKey: undefined,
        });
      });

      it("launches checkout before marking it launched", async () => {
        await openNudgeAndUpgrade();

        expect(platformUtilsService.launchUri.mock.invocationCallOrder[0]).toBeLessThan(
          premiumCheckoutPendingService.markCheckoutLaunched.mock.invocationCallOrder[0],
        );
      });

      it("creates a desktop checkout session on desktop", async () => {
        platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);

        await openNudgeAndUpgrade();

        expect(billingApiService.createPremiumCheckoutSession).toHaveBeenCalledWith({
          platform: "desktop",
        });
      });

      it("resolves and logs without a toast when marking checkout launched fails", async () => {
        const error = new Error("state write failed");
        premiumCheckoutPendingService.markCheckoutLaunched.mockRejectedValue(error);

        await expect(openNudgeAndUpgrade()).resolves.toBeUndefined();

        expect(platformUtilsService.launchUri).toHaveBeenCalledWith(checkoutSessionUrl);
        expect(logService.error).toHaveBeenCalledTimes(1);
        expect(logService.error).toHaveBeenCalledWith(
          "Failed to mark premium checkout as pending",
          error,
        );
        expect(toastService.showToast).not.toHaveBeenCalled();
      });

      it("resolves, shows an error toast and logs when creating the session fails", async () => {
        const error = new Error("api failed");
        billingApiService.createPremiumCheckoutSession.mockRejectedValue(error);

        await expect(openNudgeAndUpgrade()).resolves.toBeUndefined();

        expect(toastService.showToast).toHaveBeenCalledWith({
          variant: "error",
          title: "error",
          message: "unexpectedError",
        });
        expect(logService.error).toHaveBeenCalledTimes(1);
        expect(logService.error).toHaveBeenCalledWith("Failed to start premium upgrade", error);
        expect(platformUtilsService.launchUri).not.toHaveBeenCalled();
        expect(premiumCheckoutPendingService.markCheckoutLaunched).not.toHaveBeenCalled();
      });

      it("launches the web vault subscription page on a client without external checkout", async () => {
        platformUtilsService.getClientType.mockReturnValue(ClientType.Web);

        await openNudgeAndUpgrade();

        expect(platformUtilsService.launchUri).toHaveBeenCalledWith(webVaultSubscriptionUrl);
        expect(billingApiService.createPremiumCheckoutSession).not.toHaveBeenCalled();
        expect(premiumCheckoutPendingService.markCheckoutLaunched).not.toHaveBeenCalled();
      });

      it("stays pending until the checkout session is created", async () => {
        let resolveSession!: (response: PremiumCheckoutSessionResponse) => void;
        billingApiService.createPremiumCheckoutSession.mockReturnValue(
          new Promise((resolve) => {
            resolveSession = resolve;
          }),
        );
        await service.hasPremiumOrShowUpgradeNudge(options);

        let settled = false;
        const upgrade = openedData()
          .upgrade()
          .then(() => {
            settled = true;
          });
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(settled).toBe(false);
        expect(platformUtilsService.launchUri).not.toHaveBeenCalled();

        resolveSession(
          new PremiumCheckoutSessionResponse({ CheckoutSessionUrl: checkoutSessionUrl }),
        );
        await upgrade;

        expect(settled).toBe(true);
        expect(platformUtilsService.launchUri).toHaveBeenCalledWith(checkoutSessionUrl);
      });
    });

    it("launches the web vault subscription page when external checkout is disabled", async () => {
      await openNudgeAndUpgrade();

      expect(platformUtilsService.launchUri).toHaveBeenCalledWith(webVaultSubscriptionUrl);
      expect(billingApiService.createPremiumCheckoutSession).not.toHaveBeenCalled();
      expect(premiumCheckoutPendingService.markCheckoutLaunched).not.toHaveBeenCalled();
    });

    describe("when self-hosted", () => {
      const selfHostedVaultUrl = "https://bitwarden.example.com";

      beforeEach(() => {
        flags[FeatureFlag.PM34515_BrowserDesktopCheckout] = true;
        environment.isCloud.mockReturnValue(false);
        environment.getWebVaultUrl.mockReturnValue(selfHostedVaultUrl);
      });

      it("launches the self-hosted web vault subscription page", async () => {
        await openNudgeAndUpgrade();

        expect(platformUtilsService.launchUri).toHaveBeenCalledWith(
          selfHostedVaultUrl + "/#/settings/subscription/premium?callToAction=upgradeToPremium",
        );
        expect(billingApiService.createPremiumCheckoutSession).not.toHaveBeenCalled();
        expect(premiumCheckoutPendingService.markCheckoutLaunched).not.toHaveBeenCalled();
      });

      it("creates a checkout session when the self-host check is bypassed", async () => {
        flags[FeatureFlag.DebugDisableSelfHostPremiumCheck] = true;

        await openNudgeAndUpgrade();

        expect(billingApiService.createPremiumCheckoutSession).toHaveBeenCalledWith({
          platform: "browser",
        });
        expect(platformUtilsService.launchUri).toHaveBeenCalledWith(checkoutSessionUrl);
      });
    });

    it("resolves, shows an error toast and logs when reading the environment fails", async () => {
      const error = new Error("environment failed");
      environmentService.environment$ = throwError(() => error);

      await expect(openNudgeAndUpgrade()).resolves.toBeUndefined();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: "error",
        message: "unexpectedError",
      });
      expect(logService.error).toHaveBeenCalledTimes(1);
      expect(logService.error).toHaveBeenCalledWith("Failed to start premium upgrade", error);
      expect(platformUtilsService.launchUri).not.toHaveBeenCalled();
    });

    it("resolves, shows an error toast and logs when reading a feature flag fails", async () => {
      const error = new Error("config failed");
      configService.getFeatureFlag.mockRejectedValue(error);

      await expect(openNudgeAndUpgrade()).resolves.toBeUndefined();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: "error",
        message: "unexpectedError",
      });
      expect(logService.error).toHaveBeenCalledTimes(1);
      expect(logService.error).toHaveBeenCalledWith("Failed to start premium upgrade", error);
      expect(platformUtilsService.launchUri).not.toHaveBeenCalled();
    });
  });

  describe("with the real checkout return service", () => {
    const featureNameKey = "authenticatorFeature";
    let returnService: PremiumCheckoutReturnService;
    let pendingState: PremiumCheckoutPending | null;
    let premium$: BehaviorSubject<boolean>;
    let processingClosed$: Subject<unknown>;

    beforeEach(() => {
      pendingState = { featureNameKey };
      premium$ = new BehaviorSubject(false);
      billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(premium$);
      premiumCheckoutPendingService.getCheckoutPending.mockImplementation(async () => pendingState);
      premiumCheckoutPendingService.clearCheckoutPending.mockImplementation(async () => {
        pendingState = null;
      });
      premiumCheckoutPendingService.acknowledgeCheckoutPending.mockImplementation(async () => {
        pendingState = pendingState && { ...pendingState, acknowledged: true };
      });

      processingClosed$ = new Subject<unknown>();
      const dialogRef = mock<DialogRef>();
      Object.defineProperty(dialogRef, "closed", { value: processingClosed$ });
      dialogService.open.mockReturnValue(dialogRef);

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [...sharedProviders, PremiumCheckoutReturnService],
      });

      returnService = TestBed.inject(PremiumCheckoutReturnService);
      service = TestBed.inject(ExternalCheckoutPremiumUpgradeNudgeService);
    });

    const expectOnlyProcessingSurface = () => {
      expect(openSpy).not.toHaveBeenCalled();
      expect(dialogService.open).toHaveBeenCalledTimes(1);
      expect(dialogService.open).toHaveBeenCalledWith(
        PremiumCheckoutProcessingComponent,
        expect.objectContaining({ data: { featureNameKey } }),
      );
    };

    it("opens only the processing surface when the nudge starts before the return", async () => {
      const nudged = service.hasPremiumOrShowUpgradeNudge(options);
      await returnService.handleReturn(userId);

      await expect(nudged).resolves.toBe(false);
      expectOnlyProcessingSurface();
    });

    it("opens only the processing surface when the nudge starts while it is open", async () => {
      await returnService.handleReturn(userId);

      await expect(service.hasPremiumOrShowUpgradeNudge(options)).resolves.toBe(false);
      expectOnlyProcessingSurface();
    });

    it("opens the nudge once the processing surface has been closed", async () => {
      await returnService.handleReturn(userId);
      processingClosed$.next(undefined);
      processingClosed$.complete();
      await new Promise((resolve) => setTimeout(resolve, 0));

      await expect(service.hasPremiumOrShowUpgradeNudge(options)).resolves.toBe(false);

      expect(openSpy).toHaveBeenCalledTimes(1);
    });

    it("resolves true for a user who closed the processing surface and missed the Premium push", async () => {
      await returnService.handleReturn(userId);
      processingClosed$.next(undefined);
      processingClosed$.complete();
      await new Promise((resolve) => setTimeout(resolve, 0));
      syncService.fullSync.mockImplementation(async () => {
        premium$.next(true);
        return true;
      });

      await expect(service.hasPremiumOrShowUpgradeNudge(options)).resolves.toBe(true);

      expect(openSpy).not.toHaveBeenCalled();
    });

    it("resolves true and opens nothing once the return's sync has brought Premium", async () => {
      syncService.fullSync.mockImplementation(async () => {
        premium$.next(true);
        return true;
      });
      await returnService.handleReturn(userId);

      await expect(service.hasPremiumOrShowUpgradeNudge(options)).resolves.toBe(true);

      expect(openSpy).not.toHaveBeenCalled();
      expect(dialogService.open).not.toHaveBeenCalled();
    });
  });
});
