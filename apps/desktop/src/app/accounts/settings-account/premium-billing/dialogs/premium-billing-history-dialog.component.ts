import { CurrencyPipe, DatePipe, NgTemplateOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from "@angular/core";

import { TransactionType } from "@bitwarden/common/billing/enums";
import { BillingInvoiceResponse } from "@bitwarden/common/billing/models/response/billing.response";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  ButtonModule,
  CalloutModule,
  DialogModule,
  DialogService,
  LinkModule,
  TableModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { BillingHistoryPage, DesktopPremiumBillingService } from "../premium-billing.service";

/**
 * Invoices and transactions for the individual Premium subscription. Invoice documents are
 * Stripe-hosted and open in the system browser; nothing here links to the web vault.
 */
@Component({
  selector: "app-premium-billing-history-dialog",
  templateUrl: "premium-billing-history-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    CalloutModule,
    CurrencyPipe,
    DatePipe,
    DialogModule,
    I18nPipe,
    LinkModule,
    NgTemplateOutlet,
    TableModule,
    TypographyModule,
  ],
})
export class PremiumBillingHistoryDialogComponent implements OnInit {
  private readonly billingService = inject(DesktopPremiumBillingService);
  private readonly logService = inject(LogService);

  protected readonly TransactionType = TransactionType;
  protected readonly history = signal<BillingHistoryPage | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal(false);

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected async load(): Promise<void> {
    if (this.loading()) {
      return;
    }
    this.loading.set(true);
    this.error.set(false);
    try {
      this.history.set(await this.billingService.getBillingHistory(this.history()));
    } catch (error: unknown) {
      this.logService.error("[PremiumBillingHistoryDialog] Failed to load billing history", error);
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  protected openInvoice(invoice: BillingInvoiceResponse, pdf: boolean): void {
    const url = pdf ? invoice.pdfUrl : invoice.url;
    if (isHttpsUrl(url)) {
      this.billingService.launchUri(url);
    }
  }

  static open(dialogService: DialogService) {
    return dialogService.open(PremiumBillingHistoryDialogComponent);
  }
}

function isHttpsUrl(value: string | null | undefined): value is string {
  if (!value) {
    return false;
  }
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}
