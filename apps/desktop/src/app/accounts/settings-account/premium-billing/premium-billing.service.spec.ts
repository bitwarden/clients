import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, of } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { AccountBillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/account/account-billing-api.service.abstraction";
import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/billing-api.service.abstraction";
import { BillingInvoiceResponse } from "@bitwarden/common/billing/models/response/billing.response";
import { SubscriptionResponse } from "@bitwarden/common/billing/models/response/subscription.response";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { UserId } from "@bitwarden/common/types/guid";

import {
  BillingEnvironment,
  DesktopPremiumBillingService,
  PaymentMethodKind,
  toPaymentMethodSummary,
} from "./premium-billing.service";

const userId = "user-1" as UserId;

let isCloud = true;
let apiUrl = "https://api.example.com";

describe("DesktopPremiumBillingService", () => {
  let service: DesktopPremiumBillingService;
  let apiService: MockProxy<ApiService>;
  let accountBillingApiService: MockProxy<AccountBillingApiServiceAbstraction>;
  let billingApiService: MockProxy<BillingApiServiceAbstraction>;
  let billingProfile: MockProxy<BillingAccountProfileStateService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let activeAccount$: BehaviorSubject<{ id: UserId } | null>;
  let originalIpc: unknown;

  beforeEach(() => {
    originalIpc = (global as any).ipc;
    (global as any).ipc = { platform: { isMacAppStore: false, isWindowsStore: false } };

    apiService = mock<ApiService>();
    accountBillingApiService = mock<AccountBillingApiServiceAbstraction>();
    billingApiService = mock<BillingApiServiceAbstraction>();
    billingProfile = mock<BillingAccountProfileStateService>();
    platformUtilsService = mock<PlatformUtilsService>();
    activeAccount$ = new BehaviorSubject<{ id: UserId } | null>({ id: userId });

    isCloud = true;
    apiUrl = "https://api.example.com";
    const environmentService = mock<EnvironmentService>();
    (environmentService as any).environment$ = of({
      getWebVaultUrl: () => "https://vault.example.com",
      isCloud: () => isCloud,
      getApiUrl: () => apiUrl,
    });
    (environmentService as any).cloudWebVaultUrl$ = of("https://vault.bitwarden.com");

    TestBed.configureTestingModule({
      providers: [
        { provide: AccountService, useValue: { activeAccount$ } },
        { provide: ApiService, useValue: apiService },
        { provide: AccountBillingApiServiceAbstraction, useValue: accountBillingApiService },
        { provide: BillingAccountProfileStateService, useValue: billingProfile },
        { provide: BillingApiServiceAbstraction, useValue: billingApiService },
        { provide: EnvironmentService, useValue: environmentService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
      ],
    });
    service = TestBed.inject(DesktopPremiumBillingService);
  });

  afterEach(() => {
    (global as any).ipc = originalIpc;
  });

  describe("isStoreBuild", () => {
    it.each([
      [false, false, false],
      [true, false, true],
      [false, true, true],
    ])("mac=%s windows=%s -> %s", (mac, windows, expected) => {
      (global as any).ipc = { platform: { isMacAppStore: mac, isWindowsStore: windows } };
      expect(service.isStoreBuild()).toBe(expected);
    });
  });

  describe("premiumState$", () => {
    it("combines personal and organization premium for the active account", async () => {
      billingProfile.hasPremiumPersonally$.mockReturnValue(of(false));
      billingProfile.hasPremiumFromAnyOrganization$.mockReturnValue(of(true));

      await expect(firstValueFrom(service.premiumState$)).resolves.toEqual({
        userId,
        personal: false,
        fromOrganization: true,
      });
    });

    it("reports no premium when there is no active account", async () => {
      activeAccount$.next(null);
      await expect(firstValueFrom(service.premiumState$)).resolves.toEqual({
        userId: null,
        personal: false,
        fromOrganization: false,
      });
    });
  });

  describe("billingEnvironment$", () => {
    it("is cloud for a cloud environment", async () => {
      await expect(firstValueFrom(service.billingEnvironment$)).resolves.toBe(
        BillingEnvironment.Cloud,
      );
      await expect(firstValueFrom(service.selfHost$)).resolves.toBe(false);
    });

    it("is self-hosted for a self-hosted environment, whatever the platform build flag says", async () => {
      isCloud = false;
      await expect(firstValueFrom(service.billingEnvironment$)).resolves.toBe(
        BillingEnvironment.SelfHosted,
      );
      await expect(firstValueFrom(service.selfHost$)).resolves.toBe(true);
    });

    it("is unknown when there is no usable server url", async () => {
      isCloud = false;
      apiUrl = "";
      await expect(firstValueFrom(service.billingEnvironment$)).resolves.toBe(
        BillingEnvironment.Unknown,
      );
      await expect(firstValueFrom(service.selfHost$)).resolves.toBe(false);
    });
  });

  describe("getSubscription", () => {
    describe("self-hosted", () => {
      beforeEach(() => {
        isCloud = false;
      });

      it("reads the license status only, and shares one request until invalidated", async () => {
        apiService.getUserSubscription.mockResolvedValue(new SubscriptionResponse({}));

        await service.getSubscription(userId);
        await service.getSubscription(userId);
        expect(apiService.getUserSubscription).toHaveBeenCalledTimes(1);
        expect(apiService.send).not.toHaveBeenCalled();

        service.invalidateSubscription();
        await service.getSubscription(userId);
        expect(apiService.getUserSubscription).toHaveBeenCalledTimes(2);
      });

      it("returns null on 404", async () => {
        apiService.getUserSubscription.mockRejectedValue(new ErrorResponse({}, 404));
        await expect(service.getSubscription(userId)).resolves.toBeNull();
      });

      it("treats the self-hosted-only rejection as not applicable instead of an error", async () => {
        apiService.getUserSubscription.mockRejectedValue(
          new ErrorResponse({ Message: "Only allowed when self hosted." }, 400),
        );
        await expect(service.getSubscription(userId)).resolves.toBeNull();
      });

      it("rethrows other errors and does not cache the failure", async () => {
        apiService.getUserSubscription.mockRejectedValueOnce(new ErrorResponse({}, 500));
        await expect(service.getSubscription(userId)).rejects.toBeInstanceOf(ErrorResponse);

        apiService.getUserSubscription.mockResolvedValue(new SubscriptionResponse({}));
        await expect(service.getSubscription(userId)).resolves.toBeInstanceOf(SubscriptionResponse);
      });
    });

    describe("cloud", () => {
      it("reads the cloud subscription preview and never the self-hosted endpoint", async () => {
        apiService.send.mockResolvedValue({
          Status: "active",
          InvoicePreview: {
            PasswordManager: {},
            Cadence: "annually",
            PlanTier: "premium",
            EstimatedTax: 0,
            Total: 10,
            AmountDue: 10,
            NextPaymentAttempt: "2030-01-02T00:00:00Z",
          },
          Storage: { Available: 5, Used: 1, ReadableUsed: "1 GB" },
        });

        const result = await service.getSubscription(userId);

        expect(apiService.send).toHaveBeenCalledWith(
          "GET",
          "/account/billing/subscription/preview",
          null,
          true,
          true,
        );
        expect(apiService.getUserSubscription).not.toHaveBeenCalled();
        expect(result?.subscription.status).toBe("active");
        expect(result?.upcomingInvoice.amount).toBe(10);
        expect(result?.maxStorageGb).toBe(5);
        expect(result?.storageName).toBe("1 GB");
      });

      it("returns null on 404", async () => {
        apiService.send.mockRejectedValue(new ErrorResponse({}, 404));
        await expect(service.getSubscription(userId)).resolves.toBeNull();
      });

      it("rethrows other errors", async () => {
        apiService.send.mockRejectedValue(new ErrorResponse({}, 500));
        await expect(service.getSubscription(userId)).rejects.toBeInstanceOf(ErrorResponse);
      });
    });

    describe("unknown environment", () => {
      it("makes no billing request and resolves to null", async () => {
        isCloud = false;
        apiUrl = "";

        await expect(service.getSubscription(userId)).resolves.toBeNull();

        expect(apiService.send).not.toHaveBeenCalled();
        expect(apiService.getUserSubscription).not.toHaveBeenCalled();
      });
    });
  });

  it("bumps the subscription version after a change", async () => {
    const versions: number[] = [];
    const sub = service.subscriptionVersion$.subscribe((v) => versions.push(v));

    await service.reinstateSubscription();
    await service.cancelSubscription({ reason: "other", feedback: "" });
    await service.updateAdditionalStorage(3);
    sub.unsubscribe();

    expect(versions).toEqual([0, 1, 2, 3]);
    expect(apiService.send).toHaveBeenCalledWith(
      "POST",
      "/account/billing/vnext/subscription/reinstate",
      null,
      true,
      false,
    );
    expect(billingApiService.cancelPremiumUserSubscription).toHaveBeenCalledWith({
      reason: "other",
      feedback: "",
    });
    expect(apiService.send).toHaveBeenCalledWith(
      "PUT",
      "/account/billing/vnext/subscription/storage",
      { additionalStorageGb: 3 },
      true,
      false,
    );
  });

  it("uploads a license and refreshes the identity token", async () => {
    const file = new File(["{}"], "bitwarden_premium_license.json");
    await service.uploadLicense(file);

    const formData = apiService.postAccountLicense.mock.calls[0][0];
    expect(formData.get("license")).toBeInstanceOf(File);
    expect(apiService.refreshIdentityToken).toHaveBeenCalled();
  });

  it("pages billing history from the last item of each list", async () => {
    const invoice = (id: string) => new BillingInvoiceResponse({ Id: id });
    accountBillingApiService.getBillingInvoices.mockImplementation(async (status) =>
      status === "open" ? [invoice("o1")] : [1, 2, 3, 4, 5].map((n) => invoice(`p${n}`)),
    );
    accountBillingApiService.getBillingTransactions.mockResolvedValue([]);

    const first = await service.getBillingHistory(null);
    expect(first.hasMore).toBe(true);

    await service.getBillingHistory(first);
    expect(accountBillingApiService.getBillingInvoices).toHaveBeenLastCalledWith("paid", "p5");
    expect(accountBillingApiService.getBillingInvoices).toHaveBeenCalledWith("open", "o1");
  });

  it("builds the payment details and cloud subscription urls", async () => {
    await expect(service.getPaymentDetailsUrl()).resolves.toBe(
      "https://vault.example.com/#/settings/subscription/payment-details",
    );
    await expect(service.getCloudSubscriptionUrl()).resolves.toBe(
      "https://vault.bitwarden.com/#/settings/subscription",
    );
  });

  describe("toPaymentMethodSummary", () => {
    it("maps each payment method type", () => {
      expect(toPaymentMethodSummary({ Type: "card", Brand: "visa", Last4: "4242" })).toEqual({
        kind: PaymentMethodKind.Card,
        brand: "visa",
        last4: "4242",
      });
      expect(
        toPaymentMethodSummary({ type: "bankAccount", bankName: "Bank", last4: "6789" }),
      ).toEqual({ kind: PaymentMethodKind.BankAccount, bankName: "Bank", last4: "6789" });
      expect(toPaymentMethodSummary({ Type: "payPal", Email: "a@example.com" })).toEqual({
        kind: PaymentMethodKind.PayPal,
        email: "a@example.com",
      });
    });

    it("returns null for missing or unknown data", () => {
      expect(toPaymentMethodSummary(null)).toBeNull();
      expect(toPaymentMethodSummary({ Type: "accountCredit" })).toBeNull();
    });
  });
});
