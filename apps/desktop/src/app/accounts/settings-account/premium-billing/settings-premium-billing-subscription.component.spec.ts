import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import {
  PersonalSubscriptionPricingTier,
  PersonalSubscriptionPricingTierIds,
} from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { DialogRef, DialogService, ToastService } from "@bitwarden/components";

import {
  AdjustPremiumStorageDialogComponent,
  StorageAdjustment,
} from "./dialogs/adjust-premium-storage-dialog.component";
import {
  CancelPremiumSubscriptionDialogComponent,
  PremiumBillingDialogResult,
} from "./dialogs/cancel-premium-subscription-dialog.component";
import { PremiumBillingHistoryDialogComponent } from "./dialogs/premium-billing-history-dialog.component";
import {
  BillingEnvironment,
  DesktopPremiumBillingService,
  PaymentMethodKind,
  PremiumState,
} from "./premium-billing.service";
import {
  BillingServiceHarness,
  createBillingServiceHarness,
  createI18nStub,
  subscriptionResponse,
} from "./premium-billing.spec-helpers";
import { SettingsPremiumBillingSubscriptionComponent } from "./settings-premium-billing-subscription.component";

const activeSubscription = {
  StorageName: "200 MB",
  StorageGb: 0.2,
  MaxStorageGb: 3,
  UpcomingInvoice: { Date: "2027-01-15T12:00:00Z", Amount: 14 },
  Subscription: { Status: "active", Cancelled: false, CancelAtEndDate: false },
};

const premiumTier = {
  id: PersonalSubscriptionPricingTierIds.Premium,
  passwordManager: { providedStorageGB: 1, annualPricePerAdditionalStorageGB: 4 },
} as unknown as PersonalSubscriptionPricingTier;

function closedWith<T>(value: T) {
  return { closed: of(value) } as unknown as DialogRef<T>;
}

describe("SettingsPremiumBillingSubscriptionComponent", () => {
  let fixture: ComponentFixture<SettingsPremiumBillingSubscriptionComponent>;
  let harness: BillingServiceHarness;
  let dialogService: MockProxy<DialogService>;
  let toastService: MockProxy<ToastService>;
  let logService: MockProxy<LogService>;

  async function setup(
    options: {
      state?: Partial<PremiumState>;
      storeBuild?: boolean;
      selfHost?: boolean;
      environment?: BillingEnvironment;
      subscription?: Record<string, unknown> | null | Error;
      paymentMethod?: "error" | "none";
    } = {},
  ) {
    harness = createBillingServiceHarness(options.state ?? { personal: true }, options);
    const sub = options.subscription === undefined ? activeSubscription : options.subscription;
    if (sub instanceof Error) {
      harness.service.getSubscription.mockRejectedValue(sub);
    } else {
      harness.service.getSubscription.mockResolvedValue(sub ? subscriptionResponse(sub) : null);
    }
    if (options.paymentMethod === "error") {
      harness.service.getPaymentMethod.mockRejectedValue(new Error("boom"));
    } else if (options.paymentMethod === "none") {
      harness.service.getPaymentMethod.mockResolvedValue(null);
    } else {
      harness.service.getPaymentMethod.mockResolvedValue({
        kind: PaymentMethodKind.Card,
        brand: "visa",
        last4: "4242",
      });
    }
    harness.service.getPaymentDetailsUrl.mockResolvedValue("https://vault/payment-details");

    dialogService = mock<DialogService>();
    toastService = mock<ToastService>();
    logService = mock<LogService>();
    const pricing = mock<SubscriptionPricingServiceAbstraction>();
    pricing.getPersonalSubscriptionPricingTiers$.mockReturnValue(of([premiumTier]));

    await TestBed.configureTestingModule({
      imports: [SettingsPremiumBillingSubscriptionComponent],
      providers: [
        { provide: DesktopPremiumBillingService, useValue: harness.service },
        { provide: DialogService, useValue: dialogService },
        { provide: ToastService, useValue: toastService },
        { provide: LogService, useValue: logService },
        { provide: SubscriptionPricingServiceAbstraction, useValue: pricing },
        { provide: I18nService, useValue: createI18nStub() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsPremiumBillingSubscriptionComponent);
    await settle();
  }

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const query = (selector: string) => fixture.debugElement.query(By.css(selector));
  const text = (selector: string) => query(selector)?.nativeElement.textContent.trim();
  const click = (selector: string) => query(selector).nativeElement.click();

  afterEach(() => jest.restoreAllMocks());

  it("renders all rows for an active cloud subscription", async () => {
    await setup();

    expect(fixture.componentInstance.available()).toBe(true);
    expect(query("[role=group]").attributes["aria-labelledby"]).toBe(
      "settings-premium-billing-subscription-header",
    );
    for (const id of ["subscription", "storage", "paymentMethod", "billingHistory"]) {
      expect(query(`#settings-row-${id}`)).toBeTruthy();
    }
    expect(text("[data-testid=subscription-status-badge]")).toBe("active");
    expect(text("[data-testid=subscription-detail]")).toMatch(
      /^nextChargeOnVfo1 \$14\.00 Jan 1[45], 2027$/,
    );
    expect(text("[data-testid=storage-detail]")).toBe("storageUsedOfVfo1 200 MB 3");
    expect(text("[data-testid=payment-method-detail]")).toBe("cardEndingInVfo1 Visa 4242");
  });

  it.each([
    ["a Mac App Store or Microsoft Store build", { storeBuild: true }],
    ["a self-hosted server", { selfHost: true }],
    ["an unknown environment", { environment: BillingEnvironment.Unknown }],
    ["premium only from an organization", { state: { personal: false, fromOrganization: true } }],
    ["a free account", { state: { personal: false } }],
  ])("is hidden for %s", async (_label, options) => {
    await setup(options);

    expect(fixture.componentInstance.available()).toBe(false);
    expect(query("[role=group]")).toBeNull();
    expect(harness.service.getSubscription).not.toHaveBeenCalled();
    expect(harness.service.getPaymentMethod).not.toHaveBeenCalled();
  });

  it("is hidden when the account has no subscription of its own", async () => {
    await setup({ subscription: null });

    expect(fixture.componentInstance.available()).toBe(false);
  });

  it("shows an error and retries when the subscription fails to load", async () => {
    await setup({ subscription: new Error("boom") });

    expect(text("[data-testid=subscription-detail]")).toBe("premiumDetailsUnavailableVfo1");
    expect(logService.error).toHaveBeenCalled();

    click("#settings-premium-billing-subscription_button_retry");
    expect(harness.service.invalidateSubscription).toHaveBeenCalled();
  });

  it("opens the cancellation dialog (destructive confirmation) from the cancel button", async () => {
    await setup();
    const openSpy = jest
      .spyOn(CancelPremiumSubscriptionDialogComponent, "open")
      .mockReturnValue(closedWith(PremiumBillingDialogResult.Closed));

    click("#settings-premium-billing-subscription_button_cancel");
    await settle();

    expect(openSpy).toHaveBeenCalledWith(dialogService);
    expect(harness.service.cancelSubscription).not.toHaveBeenCalled();
  });

  describe("pending cancellation", () => {
    const pending = {
      ...activeSubscription,
      Subscription: {
        Status: "active",
        CancelAtEndDate: true,
        PeriodEndDate: "2027-01-15T12:00:00Z",
      },
    };

    it("offers reinstate and does nothing when the confirmation is declined", async () => {
      await setup({ subscription: pending });
      dialogService.openSimpleDialog.mockResolvedValue(false);

      expect(text("[data-testid=subscription-status-badge]")).toBe("pendingCancellation");
      expect(query("#settings-premium-billing-subscription_button_cancel")).toBeNull();

      click("#settings-premium-billing-subscription_button_reinstate");
      await settle();

      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
        expect.objectContaining({ title: { key: "reinstateSubscription" }, type: "warning" }),
      );
      expect(harness.service.reinstateSubscription).not.toHaveBeenCalled();
    });

    it("reinstates after confirmation", async () => {
      await setup({ subscription: pending });
      dialogService.openSimpleDialog.mockResolvedValue(true);

      click("#settings-premium-billing-subscription_button_reinstate");
      await settle();

      expect(harness.service.reinstateSubscription).toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "reinstated" }),
      );
    });

    it("shows an error toast when reinstating fails", async () => {
      await setup({ subscription: pending });
      dialogService.openSimpleDialog.mockResolvedValue(true);
      harness.service.reinstateSubscription.mockRejectedValue(new Error("boom"));

      click("#settings-premium-billing-subscription_button_reinstate");
      await settle();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error" }),
      );
    });
  });

  it("disables storage changes and cancel once the subscription is terminal", async () => {
    await setup({
      subscription: { ...activeSubscription, Subscription: { Status: "canceled" } },
    });

    expect(text("[data-testid=subscription-status-badge]")).toBe("canceled");
    expect(query("#settings-premium-billing-subscription_button_cancel")).toBeNull();
    expect(
      query("#settings-premium-billing-subscription_button_add-storage").attributes[
        "aria-disabled"
      ],
    ).toBe("true");
    expect(
      query("#settings-premium-billing-subscription_button_remove-storage").attributes[
        "aria-disabled"
      ],
    ).toBe("true");
  });

  it("opens the add storage dialog with the purchasable range and price", async () => {
    await setup();
    const openSpy = jest
      .spyOn(AdjustPremiumStorageDialogComponent, "open")
      .mockReturnValue(closedWith(PremiumBillingDialogResult.Closed));

    click("#settings-premium-billing-subscription_button_add-storage");
    await settle();

    expect(openSpy).toHaveBeenCalledWith(dialogService, {
      type: StorageAdjustment.Add,
      purchased: 2,
      maxAddable: 97,
      pricePerGb: 4,
    });
  });

  it("limits storage removal to what is not in use", async () => {
    await setup({ subscription: { ...activeSubscription, StorageGb: 1.5 } });
    const openSpy = jest
      .spyOn(AdjustPremiumStorageDialogComponent, "open")
      .mockReturnValue(closedWith(PremiumBillingDialogResult.Closed));

    click("#settings-premium-billing-subscription_button_remove-storage");
    await settle();

    expect(openSpy).toHaveBeenCalledWith(dialogService, {
      type: StorageAdjustment.Remove,
      purchased: 2,
      maxRemovable: 1,
    });
  });

  it("disables remove storage when nothing extra was purchased", async () => {
    await setup({ subscription: { ...activeSubscription, MaxStorageGb: 1 } });

    expect(
      query("#settings-premium-billing-subscription_button_remove-storage").attributes[
        "aria-disabled"
      ],
    ).toBe("true");
  });

  it("opens the in-app billing history dialog", async () => {
    await setup();
    const openSpy = jest
      .spyOn(PremiumBillingHistoryDialogComponent, "open")
      .mockReturnValue(closedWith(undefined));

    click("#settings-premium-billing-subscription_button_billing-history");

    expect(openSpy).toHaveBeenCalledWith(dialogService);
  });

  it("hands payment method changes to the browser", async () => {
    await setup();

    click("#settings-premium-billing-subscription_button_update-payment-method");
    await settle();

    expect(harness.service.launchUri).toHaveBeenCalledWith("https://vault/payment-details");
  });

  it("shows a payment method error state", async () => {
    await setup({ paymentMethod: "error" });

    expect(text("[data-testid=payment-method-detail]")).toBe("paymentMethodUnavailableVfo1");
    expect(logService.error).toHaveBeenCalled();
  });

  it("shows when no payment method is on file", async () => {
    await setup({ paymentMethod: "none" });

    expect(text("[data-testid=payment-method-detail]")).toBe("noPaymentMethodVfo1");
  });
});
