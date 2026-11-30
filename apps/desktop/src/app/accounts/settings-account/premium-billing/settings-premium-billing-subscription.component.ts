import { CurrencyPipe, DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, resource } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { firstValueFrom, map } from "rxjs";

import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import { PersonalSubscriptionPricingTierIds } from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  BadgeComponent,
  BadgeVariant,
  ButtonModule,
  DialogService,
  SegmentedCardComponent,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import {
  AdjustPremiumStorageDialogComponent,
  StorageAdjustment,
} from "./dialogs/adjust-premium-storage-dialog.component";
import { CancelPremiumSubscriptionDialogComponent } from "./dialogs/cancel-premium-subscription-dialog.component";
import { PremiumBillingHistoryDialogComponent } from "./dialogs/premium-billing-history-dialog.component";
import { isPendingCancellation, isTerminal } from "./premium-billing-dates";
import {
  BillingEnvironment,
  DesktopPremiumBillingService,
  PaymentMethodKind,
  PaymentMethodSummary,
} from "./premium-billing.service";

/** Server-side cap on total storage for an individual account, in GB (matches the web vault). */
export const MAX_STORAGE_GB = 100;

/**
 * Cloud-only management of the user's own Premium subscription. Hidden in Mac App Store and
 * Microsoft Store builds (no purchase surfaces), on self-hosted servers, and when Premium comes only
 * from an organization.
 */
@Component({
  selector: "app-settings-premium-billing-subscription",
  templateUrl: "settings-premium-billing-subscription.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BadgeComponent,
    ButtonModule,
    CurrencyPipe,
    DatePipe,
    I18nPipe,
    SegmentedCardComponent,
    TypographyModule,
  ],
})
export class SettingsPremiumBillingSubscriptionComponent {
  private readonly billingService = inject(DesktopPremiumBillingService);
  private readonly dialogService = inject(DialogService);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly pricingService = inject(SubscriptionPricingServiceAbstraction);
  private readonly toastService = inject(ToastService);

  protected readonly PaymentMethodKind = PaymentMethodKind;

  private readonly premiumState = toSignal(this.billingService.premiumState$);
  private readonly subscriptionVersion = toSignal(this.billingService.subscriptionVersion$, {
    initialValue: 0,
  });

  private readonly environment = toSignal(this.billingService.billingEnvironment$);

  /** Cloud only: a self-hosted server answers with a license instead (see the License card). */
  private readonly eligible = computed(() => {
    const state = this.premiumState();
    return (
      state?.personal === true &&
      state.userId != null &&
      !this.billingService.isStoreBuild() &&
      this.environment() === BillingEnvironment.Cloud
    );
  });

  protected readonly subscription = resource({
    params: () => {
      const userId = this.premiumState()?.userId;
      const version = this.subscriptionVersion();
      return this.eligible() && userId != null ? { userId, version } : undefined;
    },
    loader: async ({ params: { userId } }) => {
      try {
        return await this.billingService.getSubscription(userId);
      } catch (error: unknown) {
        this.logService.error(
          "[SettingsPremiumBillingSubscription] Failed to load subscription",
          error,
        );
        throw error;
      }
    },
  });

  protected readonly paymentMethod = resource({
    params: () => (this.eligible() ? { eligible: true } : undefined),
    loader: async (): Promise<PaymentMethodSummary | null> => {
      try {
        return await this.billingService.getPaymentMethod();
      } catch (error: unknown) {
        this.logService.error(
          "[SettingsPremiumBillingSubscription] Failed to load payment method",
          error,
        );
        throw error;
      }
    },
  });

  private readonly premiumTier = toSignal(
    this.pricingService
      .getPersonalSubscriptionPricingTiers$()
      .pipe(map((tiers) => tiers.find((t) => t.id === PersonalSubscriptionPricingTierIds.Premium))),
  );

  protected readonly loading = computed(
    () => this.subscription.isLoading() && !this.subscription.hasValue(),
  );
  protected readonly loadError = computed(() => this.subscription.error() != null);
  protected readonly value = computed(() =>
    this.subscription.error() != null ? null : (this.subscription.value() ?? null),
  );

  /** Visible while eligible, except once the server confirms the account has no own subscription. */
  readonly available = computed(
    () =>
      this.eligible() &&
      !(
        !this.subscription.isLoading() &&
        this.subscription.error() == null &&
        this.subscription.value() === null
      ),
  );

  protected readonly pendingCancellation = computed(() => isPendingCancellation(this.value()));
  protected readonly terminal = computed(() => isTerminal(this.value()));

  protected readonly statusKey = computed(() => {
    if (this.terminal()) {
      return "canceled";
    }
    return this.pendingCancellation() ? "pendingCancellation" : "active";
  });

  protected readonly statusVariant = computed<BadgeVariant>(() => {
    if (this.terminal()) {
      return "danger";
    }
    return this.pendingCancellation() ? "warning" : "success";
  });

  protected readonly nextCharge = computed(() => {
    const invoice = this.value()?.upcomingInvoice;
    if (invoice?.date == null || this.pendingCancellation() || this.terminal()) {
      return null;
    }
    return { date: invoice.date, amount: invoice.amount ?? null };
  });

  private readonly providedGb = computed(
    () => this.premiumTier()?.passwordManager.providedStorageGB,
  );
  private readonly pricePerGb = computed(
    () => this.premiumTier()?.passwordManager.annualPricePerAdditionalStorageGB,
  );

  protected readonly storage = computed(() => {
    const response = this.value();
    if (response == null || response.maxStorageGb == null) {
      return null;
    }
    return { used: response.storageName ?? "0 MB", total: response.maxStorageGb };
  });

  private readonly purchasedGb = computed(() => {
    const total = this.value()?.maxStorageGb;
    const provided = this.providedGb();
    return total != null && provided != null ? Math.max(total - provided, 0) : null;
  });

  protected readonly canAddStorage = computed(() => {
    const total = this.value()?.maxStorageGb;
    return !this.terminal() && this.pricePerGb() != null && total != null && total < MAX_STORAGE_GB;
  });

  protected readonly canRemoveStorage = computed(() => {
    const purchased = this.purchasedGb();
    return !this.terminal() && purchased != null && purchased > 0;
  });

  protected readonly paymentMethodText = computed(() => {
    if (this.paymentMethod.error() != null) {
      return this.i18nService.t("paymentMethodUnavailableVfo1");
    }
    const method = this.paymentMethod.value();
    if (method == null) {
      return this.paymentMethod.isLoading()
        ? this.i18nService.t("loading")
        : this.i18nService.t("noPaymentMethodVfo1");
    }
    switch (method.kind) {
      case PaymentMethodKind.Card:
        return this.i18nService.t("cardEndingInVfo1", capitalize(method.brand), method.last4);
      case PaymentMethodKind.BankAccount:
        return this.i18nService.t("bankAccountEndingInVfo1", method.bankName, method.last4);
      case PaymentMethodKind.PayPal:
        return this.i18nService.t("payPalAccountVfo1", method.email);
    }
  });

  protected retry(): void {
    this.billingService.invalidateSubscription();
  }

  protected async cancelSubscription(): Promise<void> {
    await firstValueFrom(CancelPremiumSubscriptionDialogComponent.open(this.dialogService).closed);
  }

  protected async reinstateSubscription(): Promise<void> {
    const confirmed = await this.dialogService.openSimpleDialog({
      title: { key: "reinstateSubscription" },
      content: { key: "reinstateConfirmation" },
      type: "warning",
    });
    if (!confirmed) {
      return;
    }
    try {
      await this.billingService.reinstateSubscription();
    } catch (error: unknown) {
      this.logService.error("[SettingsPremiumBillingSubscription] Reinstate failed", error);
      this.toastService.showToast({
        variant: "error",
        title: this.i18nService.t("errorOccurred"),
        message: this.i18nService.t("unexpectedError"),
      });
      return;
    }
    this.toastService.showToast({
      variant: "success",
      title: "",
      message: this.i18nService.t("reinstated"),
    });
  }

  protected async addStorage(): Promise<void> {
    const total = this.value()?.maxStorageGb;
    const purchased = this.purchasedGb();
    const pricePerGb = this.pricePerGb();
    if (total == null || purchased == null || pricePerGb == null) {
      return;
    }
    await firstValueFrom(
      AdjustPremiumStorageDialogComponent.open(this.dialogService, {
        type: StorageAdjustment.Add,
        purchased,
        maxAddable: MAX_STORAGE_GB - total,
        pricePerGb,
      }).closed,
    );
  }

  protected async removeStorage(): Promise<void> {
    const purchased = this.purchasedGb();
    const total = this.value()?.maxStorageGb;
    if (purchased == null || total == null) {
      return;
    }
    const usedGb = Math.ceil(this.value()?.storageGb ?? 0);
    await firstValueFrom(
      AdjustPremiumStorageDialogComponent.open(this.dialogService, {
        type: StorageAdjustment.Remove,
        purchased,
        maxRemovable: Math.max(Math.min(purchased, total - usedGb), 0),
      }).closed,
    );
  }

  protected openBillingHistory(): void {
    PremiumBillingHistoryDialogComponent.open(this.dialogService);
  }

  /**
   * The only web hand-off in this card: entering or replacing a payment method needs Stripe.js or
   * the Braintree drop-in, which the desktop renderer CSP does not allow.
   */
  protected async updatePaymentMethod(): Promise<void> {
    this.billingService.launchUri(await this.billingService.getPaymentDetailsUrl());
  }
}

function capitalize(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}
