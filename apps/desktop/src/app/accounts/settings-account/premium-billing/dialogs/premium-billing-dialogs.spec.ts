import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { mock, MockProxy } from "jest-mock-extended";

import { BillingInvoiceResponse } from "@bitwarden/common/billing/models/response/billing.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { DIALOG_DATA, DialogRef, ToastService } from "@bitwarden/components";

import { BillingHistoryPage, DesktopPremiumBillingService } from "../premium-billing.service";
import { createI18nStub } from "../premium-billing.spec-helpers";

import {
  AdjustPremiumStorageDialogComponent,
  AdjustPremiumStorageDialogParams,
  StorageAdjustment,
} from "./adjust-premium-storage-dialog.component";
import {
  CancelPremiumSubscriptionDialogComponent,
  PremiumBillingDialogResult,
} from "./cancel-premium-subscription-dialog.component";
import { PremiumBillingHistoryDialogComponent } from "./premium-billing-history-dialog.component";
import { PremiumLicenseUploadDialogComponent } from "./premium-license-upload-dialog.component";

/** Test access to the protected members the templates use. */
type Exposed = {
  submit: () => Promise<void>;
  formGroup: { controls: Record<string, { setValue: (v: unknown) => void }>; invalid: boolean };
  load: () => Promise<void>;
  openInvoice: (invoice: BillingInvoiceResponse, pdf: boolean) => void;
  history: () => BillingHistoryPage | null;
  error: () => boolean;
};

describe("premium billing dialogs", () => {
  let billingService: MockProxy<DesktopPremiumBillingService>;
  let dialogRef: MockProxy<DialogRef<PremiumBillingDialogResult>>;
  let toastService: MockProxy<ToastService>;
  let logService: MockProxy<LogService>;

  async function create<T>(component: new (...args: never[]) => T, data?: unknown) {
    billingService = mock<DesktopPremiumBillingService>();
    dialogRef = mock<DialogRef<PremiumBillingDialogResult>>();
    toastService = mock<ToastService>();
    logService = mock<LogService>();

    await TestBed.configureTestingModule({
      imports: [component, NoopAnimationsModule],
      providers: [
        { provide: DesktopPremiumBillingService, useValue: billingService },
        { provide: DialogRef, useValue: dialogRef },
        { provide: DIALOG_DATA, useValue: data },
        { provide: ToastService, useValue: toastService },
        { provide: LogService, useValue: logService },
        { provide: I18nService, useValue: createI18nStub() },
      ],
    }).compileComponents();
  }

  function render<T>(component: new (...args: never[]) => T): ComponentFixture<T> {
    const fixture = TestBed.createComponent(component);
    fixture.detectChanges();
    return fixture;
  }

  const exposed = (fixture: ComponentFixture<unknown>) =>
    fixture.componentInstance as unknown as Exposed;

  describe("CancelPremiumSubscriptionDialogComponent", () => {
    let fixture: ComponentFixture<CancelPremiumSubscriptionDialogComponent>;

    beforeEach(async () => {
      await create(CancelPremiumSubscriptionDialogComponent);
      fixture = render(CancelPremiumSubscriptionDialogComponent);
    });

    it("keeps the destructive confirm disabled until a reason is chosen", () => {
      const confirm = fixture.debugElement.query(
        By.css("#cancel-premium-subscription_button_confirm"),
      );
      expect(confirm.attributes["aria-disabled"]).toBe("true");

      exposed(fixture).formGroup.controls.reason.setValue("unused");
      fixture.detectChanges();

      expect(confirm.attributes["aria-disabled"]).not.toBe("true");
    });

    it("does not cancel without a reason", async () => {
      await exposed(fixture).submit();

      expect(billingService.cancelSubscription).not.toHaveBeenCalled();
      expect(dialogRef.close).not.toHaveBeenCalled();
    });

    it("cancels with the reason and combined feedback, then closes", async () => {
      const form = exposed(fixture).formGroup;
      form.controls.reason.setValue("other");
      form.controls.otherFeedback.setValue("Switching jobs");
      form.controls.feedback.setValue("Thanks");

      await exposed(fixture).submit();

      expect(billingService.cancelSubscription).toHaveBeenCalledWith({
        reason: "other",
        feedback: "Switching jobs\nThanks",
      });
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "canceledSubscription" }),
      );
      expect(dialogRef.close).toHaveBeenCalledWith(PremiumBillingDialogResult.Submitted);
    });

    it("stays open and shows an error toast when the request fails", async () => {
      billingService.cancelSubscription.mockRejectedValue(new Error("boom"));
      exposed(fixture).formGroup.controls.reason.setValue("unused");

      await exposed(fixture).submit();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error" }),
      );
      expect(logService.error).toHaveBeenCalled();
      expect(dialogRef.close).not.toHaveBeenCalled();
    });
  });

  describe("AdjustPremiumStorageDialogComponent", () => {
    async function open(data: AdjustPremiumStorageDialogParams) {
      await create(AdjustPremiumStorageDialogComponent, data);
      return render(AdjustPremiumStorageDialogComponent);
    }

    it("adds to the purchased storage and shows the annual total", async () => {
      const fixture = await open({
        type: StorageAdjustment.Add,
        purchased: 2,
        maxAddable: 97,
        pricePerGb: 4,
      });
      exposed(fixture).formGroup.controls.amount.setValue(3);
      fixture.detectChanges();

      expect(
        fixture.debugElement
          .query(By.css("[data-testid=adjust-premium-storage-total]"))
          .nativeElement.textContent.replace(/\s+/g, " "),
      ).toContain("$12.00");

      await exposed(fixture).submit();

      expect(billingService.updateAdditionalStorage).toHaveBeenCalledWith(5);
      expect(dialogRef.close).toHaveBeenCalledWith(PremiumBillingDialogResult.Submitted);
    });

    it("removes from the purchased storage", async () => {
      const fixture = await open({ type: StorageAdjustment.Remove, purchased: 4, maxRemovable: 2 });
      exposed(fixture).formGroup.controls.amount.setValue(2);

      await exposed(fixture).submit();

      expect(billingService.updateAdditionalStorage).toHaveBeenCalledWith(2);
    });

    it("rejects removing more than is free", async () => {
      const fixture = await open({ type: StorageAdjustment.Remove, purchased: 4, maxRemovable: 2 });
      exposed(fixture).formGroup.controls.amount.setValue(3);

      await exposed(fixture).submit();

      expect(exposed(fixture).formGroup.invalid).toBe(true);
      expect(billingService.updateAdditionalStorage).not.toHaveBeenCalled();
    });

    it("stays open and shows an error toast when the request fails", async () => {
      const fixture = await open({ type: StorageAdjustment.Remove, purchased: 4, maxRemovable: 2 });
      billingService.updateAdditionalStorage.mockRejectedValue(new Error("boom"));

      await exposed(fixture).submit();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error" }),
      );
      expect(dialogRef.close).not.toHaveBeenCalled();
    });
  });

  describe("PremiumLicenseUploadDialogComponent", () => {
    let fixture: ComponentFixture<PremiumLicenseUploadDialogComponent>;

    beforeEach(async () => {
      await create(PremiumLicenseUploadDialogComponent);
      fixture = render(PremiumLicenseUploadDialogComponent);
    });

    it("requires a file", async () => {
      await exposed(fixture).submit();

      expect(billingService.uploadLicense).not.toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error", message: "selectFile" }),
      );
    });

    it("uploads the selected file and closes", async () => {
      const file = new File(["{}"], "bitwarden_premium_license.json");
      exposed(fixture).formGroup.controls.file.setValue(file);

      await exposed(fixture).submit();

      expect(billingService.uploadLicense).toHaveBeenCalledWith(file);
      expect(dialogRef.close).toHaveBeenCalledWith(PremiumBillingDialogResult.Submitted);
    });

    it("stays open and shows an error toast when the upload fails", async () => {
      billingService.uploadLicense.mockRejectedValue(new Error("boom"));
      exposed(fixture).formGroup.controls.file.setValue(new File(["{}"], "license.json"));

      await exposed(fixture).submit();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error", message: "licenseUploadFailedVfo1" }),
      );
      expect(dialogRef.close).not.toHaveBeenCalled();
    });
  });

  describe("PremiumBillingHistoryDialogComponent", () => {
    const invoice = (id: string, pdfUrl: string) =>
      new BillingInvoiceResponse({ Id: id, Number: id, PdfUrl: pdfUrl, Url: pdfUrl, Paid: true });

    let originalIntersectionObserver: unknown;

    beforeAll(() => {
      // JSDOM has no IntersectionObserver; the dialog's scroll detection needs one once content renders.
      originalIntersectionObserver = (window as any).IntersectionObserver;
      (window as any).IntersectionObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    });

    afterAll(() => {
      (window as any).IntersectionObserver = originalIntersectionObserver;
    });

    beforeEach(async () => {
      await create(PremiumBillingHistoryDialogComponent);
    });

    it("loads history on open and renders invoices", async () => {
      billingService.getBillingHistory.mockResolvedValue({
        openInvoices: [],
        paidInvoices: [invoice("inv-1", "https://pay.stripe.com/inv-1.pdf")],
        transactions: [],
        hasMore: false,
      });
      const fixture = render(PremiumBillingHistoryDialogComponent);
      await fixture.whenStable();
      fixture.detectChanges();

      expect(billingService.getBillingHistory).toHaveBeenCalledWith(null);
      expect(
        fixture.debugElement.query(By.css("#premium-billing-history_button_view-invoice-inv-1")),
      ).toBeTruthy();
    });

    it("opens only https invoice links", async () => {
      billingService.getBillingHistory.mockResolvedValue({
        openInvoices: [],
        paidInvoices: [],
        transactions: [],
        hasMore: false,
      });
      const fixture = render(PremiumBillingHistoryDialogComponent);

      exposed(fixture).openInvoice(invoice("a", "https://pay.stripe.com/a.pdf"), true);
      exposed(fixture).openInvoice(invoice("b", "javascript:alert(1)"), true);

      expect(billingService.launchUri).toHaveBeenCalledTimes(1);
      expect(billingService.launchUri).toHaveBeenCalledWith("https://pay.stripe.com/a.pdf");
    });

    it("shows an error state and can retry", async () => {
      billingService.getBillingHistory.mockRejectedValueOnce(new Error("boom"));
      const fixture = render(PremiumBillingHistoryDialogComponent);
      await fixture.whenStable();
      fixture.detectChanges();

      expect(exposed(fixture).error()).toBe(true);
      expect(
        fixture.debugElement.query(By.css("[data-testid=billing-history-error]")),
      ).toBeTruthy();

      billingService.getBillingHistory.mockResolvedValue({
        openInvoices: [],
        paidInvoices: [],
        transactions: [],
        hasMore: false,
      });
      await exposed(fixture).load();

      expect(exposed(fixture).error()).toBe(false);
      expect(exposed(fixture).history()).not.toBeNull();
    });
  });
});
