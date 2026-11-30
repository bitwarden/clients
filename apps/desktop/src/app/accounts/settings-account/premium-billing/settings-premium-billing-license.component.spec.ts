import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { DialogRef, DialogService } from "@bitwarden/components";

import { PremiumBillingDialogResult } from "./dialogs/cancel-premium-subscription-dialog.component";
import { PremiumLicenseUploadDialogComponent } from "./dialogs/premium-license-upload-dialog.component";
import {
  BillingEnvironment,
  DesktopPremiumBillingService,
  PremiumState,
} from "./premium-billing.service";
import {
  BillingServiceHarness,
  createBillingServiceHarness,
  createI18nStub,
  subscriptionResponse,
} from "./premium-billing.spec-helpers";
import { SettingsPremiumBillingLicenseComponent } from "./settings-premium-billing-license.component";

describe("SettingsPremiumBillingLicenseComponent", () => {
  let fixture: ComponentFixture<SettingsPremiumBillingLicenseComponent>;
  let harness: BillingServiceHarness;
  let dialogService: MockProxy<DialogService>;
  let logService: MockProxy<LogService>;

  async function setup(
    options: {
      state?: Partial<PremiumState>;
      storeBuild?: boolean;
      selfHost?: boolean;
      subscription?: Record<string, unknown> | Error;
    } = {},
  ) {
    harness = createBillingServiceHarness(options.state ?? {}, {
      selfHost: options.selfHost ?? true,
      storeBuild: options.storeBuild,
    });
    if (options.subscription instanceof Error) {
      harness.service.getSubscription.mockRejectedValue(options.subscription);
    } else {
      harness.service.getSubscription.mockResolvedValue(
        subscriptionResponse(options.subscription ?? {}),
      );
    }
    harness.service.getCloudSubscriptionUrl.mockResolvedValue("https://cloud/subscription");
    dialogService = mock<DialogService>();
    logService = mock<LogService>();

    await TestBed.configureTestingModule({
      imports: [SettingsPremiumBillingLicenseComponent],
      providers: [
        { provide: DesktopPremiumBillingService, useValue: harness.service },
        { provide: DialogService, useValue: dialogService },
        { provide: LogService, useValue: logService },
        { provide: I18nService, useValue: createI18nStub() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsPremiumBillingLicenseComponent);
    await settle();
  }

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const query = (selector: string) => fixture.debugElement.query(By.css(selector));
  const text = (selector: string) => query(selector)?.nativeElement.textContent.trim();

  afterEach(() => jest.restoreAllMocks());

  it("is hidden on cloud servers", async () => {
    await setup({ selfHost: false });

    expect(fixture.componentInstance.available()).toBe(false);
    expect(query("[role=group]")).toBeNull();
  });

  it("is hidden and makes no billing request for an unknown environment", async () => {
    await setup({ selfHost: false });
    harness.billingEnvironment$.next(BillingEnvironment.Unknown);
    await settle();

    expect(fixture.componentInstance.available()).toBe(false);
    expect(harness.service.getSubscription).not.toHaveBeenCalled();
  });

  it("prompts a free self-hosted user to upload a license", async () => {
    await setup();

    expect(query("[role=group]").attributes["aria-labelledby"]).toBe(
      "settings-premium-billing-license-header",
    );
    expect(query("#settings-row-licenseFile")).toBeTruthy();
    expect(text("[data-testid=license-detail]")).toBe("premiumLicenseUploadDescVfo1");
    expect(text("#settings-premium-billing-license_button_upload")).toBe("uploadLicense");
    expect(harness.service.getSubscription).not.toHaveBeenCalled();
  });

  it("shows the license expiration for self-hosted premium", async () => {
    await setup({
      state: { personal: true },
      subscription: { Expiration: "2099-06-01T12:00:00Z" },
    });

    expect(text("[data-testid=license-status-badge]")).toBe("active");
    expect(text("[data-testid=license-detail]")).toMatch(/^premiumExpiresOnVfo1 Jun 1, 2099$/);
    expect(text("#settings-premium-billing-license_button_upload")).toBe("updateLicense");
  });

  it("flags an expired license", async () => {
    await setup({
      state: { personal: true },
      subscription: { Expiration: "2001-01-01T12:00:00Z" },
    });

    expect(text("[data-testid=license-status-badge]")).toBe("expired");
  });

  it("shows an error state when the license status cannot be loaded", async () => {
    await setup({ state: { personal: true }, subscription: new Error("boom") });

    expect(text("[data-testid=license-detail]")).toBe("premiumDetailsUnavailableVfo1");
    expect(logService.error).toHaveBeenCalled();
  });

  it("opens the in-app upload dialog", async () => {
    await setup();
    const openSpy = jest.spyOn(PremiumLicenseUploadDialogComponent, "open").mockReturnValue({
      closed: of(PremiumBillingDialogResult.Closed),
    } as unknown as DialogRef<PremiumBillingDialogResult>);

    query("#settings-premium-billing-license_button_upload").nativeElement.click();
    await settle();

    expect(openSpy).toHaveBeenCalledWith(dialogService);
  });

  it("opens bitwarden.com in the browser to get a license", async () => {
    await setup();

    query("#settings-premium-billing-license_button_get-license").nativeElement.click();
    await settle();

    expect(harness.service.launchUri).toHaveBeenCalledWith("https://cloud/subscription");
  });

  it("hides the purchase link in store builds but keeps upload", async () => {
    await setup({ storeBuild: true });

    expect(query("#settings-premium-billing-license_button_get-license")).toBeNull();
    expect(query("#settings-premium-billing-license_button_upload")).toBeTruthy();
  });
});
