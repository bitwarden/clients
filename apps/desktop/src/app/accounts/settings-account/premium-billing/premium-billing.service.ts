import { inject, Injectable } from "@angular/core";
import {
  BehaviorSubject,
  distinctUntilChanged,
  firstValueFrom,
  map,
  Observable,
  of,
  switchMap,
} from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { AccountBillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/account/account-billing-api.service.abstraction";
import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/billing-api.service.abstraction";
import { SubscriptionCancellationRequest } from "@bitwarden/common/billing/models/request/subscription-cancellation.request";
import {
  BillingInvoiceResponse,
  BillingTransactionResponse,
} from "@bitwarden/common/billing/models/response/billing.response";
import { SubscriptionPreviewResponse } from "@bitwarden/common/billing/models/response/subscription-preview.response";
import { SubscriptionResponse } from "@bitwarden/common/billing/models/response/subscription.response";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { UserId } from "@bitwarden/common/types/guid";

/** Same endpoint family the web vault uses for the individual Premium subscription. */
const ACCOUNT_BILLING_ENDPOINT = "/account/billing/vnext";

/**
 * What kind of server the desktop talks to, as far as billing endpoints are concerned. Cloud and
 * self-hosted servers expose different subscription endpoints, and an environment that is neither
 * (no usable server URL) gets no billing request at all.
 */
export const BillingEnvironment = Object.freeze({
  Cloud: "cloud",
  SelfHosted: "selfHosted",
  Unknown: "unknown",
} as const);
export type BillingEnvironment = (typeof BillingEnvironment)[keyof typeof BillingEnvironment];

/** Cloud subscription endpoint, the one the web vault reads for the individual Premium page. */
const CLOUD_SUBSCRIPTION_ENDPOINT = "/account/billing/subscription/preview";

/** Message the server returns from the self-hosted-only license endpoint on any other server. */
const SELF_HOSTED_ONLY_MESSAGE = "Only allowed when self hosted.";

export const PaymentMethodKind = Object.freeze({
  Card: "card",
  BankAccount: "bankAccount",
  PayPal: "payPal",
} as const);
export type PaymentMethodKind = (typeof PaymentMethodKind)[keyof typeof PaymentMethodKind];

/** Read-only, already-masked payment method returned by the server. */
export type PaymentMethodSummary =
  | { kind: typeof PaymentMethodKind.Card; brand: string; last4: string }
  | { kind: typeof PaymentMethodKind.BankAccount; bankName: string; last4: string }
  | { kind: typeof PaymentMethodKind.PayPal; email: string };

export type PremiumState = {
  userId: UserId | null;
  personal: boolean;
  fromOrganization: boolean;
};

export type BillingHistoryPage = {
  openInvoices: BillingInvoiceResponse[];
  paidInvoices: BillingInvoiceResponse[];
  transactions: BillingTransactionResponse[];
  hasMore: boolean;
};

export const BILLING_HISTORY_PAGE_SIZE = 5;

/**
 * Desktop data access for the Premium and Subscription settings cards.
 *
 * Shared `libs/common` services are used wherever they exist. The reinstate, storage and
 * payment-method endpoints are only wrapped by web-local clients today (`AccountBillingClient`,
 * `SubscriberBillingClient`), which import the web payment tokenization types, so the three
 * read/write calls the desktop needs are made here directly against the same endpoints.
 */
@Injectable({ providedIn: "root" })
export class DesktopPremiumBillingService {
  private readonly accountService = inject(AccountService);
  private readonly apiService = inject(ApiService);
  private readonly accountBillingApiService = inject(AccountBillingApiServiceAbstraction);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly billingApiService = inject(BillingApiServiceAbstraction);
  private readonly environmentService = inject(EnvironmentService);
  private readonly platformUtilsService = inject(PlatformUtilsService);

  private cachedSubscription: {
    userId: UserId;
    promise: Promise<SubscriptionResponse | null>;
  } | null = null;

  private readonly subscriptionVersion = new BehaviorSubject(0);

  /** Emits whenever a change makes previously loaded subscription data stale. */
  readonly subscriptionVersion$: Observable<number> = this.subscriptionVersion.asObservable();

  readonly premiumState$: Observable<PremiumState> = this.accountService.activeAccount$.pipe(
    switchMap((account) => {
      if (account == null) {
        return of<PremiumState>({ userId: null, personal: false, fromOrganization: false });
      }
      return this.billingAccountProfileStateService
        .hasPremiumPersonally$(account.id)
        .pipe(
          switchMap((personal) =>
            this.billingAccountProfileStateService
              .hasPremiumFromAnyOrganization$(account.id)
              .pipe(
                map((fromOrganization) => ({ userId: account.id, personal, fromOrganization })),
              ),
          ),
        );
    }),
  );

  /**
   * Mac App Store and Microsoft Store builds must not surface any purchase path. This mirrors the
   * `premiumMembership` visibility rule in the desktop Account menu.
   */
  isStoreBuild(): boolean {
    return ipc.platform.isMacAppStore || ipc.platform.isWindowsStore;
  }

  /**
   * The server type that decides which billing endpoints apply. `PlatformUtilsService.isSelfHost()`
   * is a build-time flag that is always false on desktop, so the saved environment decides instead.
   * Cards make no billing request for `Unknown`.
   */
  readonly billingEnvironment$: Observable<BillingEnvironment> =
    this.environmentService.environment$.pipe(
      map((environment): BillingEnvironment => {
        if (environment.isCloud()) {
          return BillingEnvironment.Cloud;
        }
        return environment.getApiUrl() ? BillingEnvironment.SelfHosted : BillingEnvironment.Unknown;
      }),
      distinctUntilChanged(),
    );

  /** Whether the configured server is self-hosted (see `billingEnvironment$`). */
  readonly selfHost$: Observable<boolean> = this.billingEnvironment$.pipe(
    map((kind) => kind === BillingEnvironment.SelfHosted),
    distinctUntilChanged(),
  );

  /**
   * The individual subscription for the active account, or null when the account has no
   * subscription of its own. One request is shared by every card until `invalidateSubscription`.
   */
  getSubscription(userId: UserId): Promise<SubscriptionResponse | null> {
    if (this.cachedSubscription?.userId !== userId) {
      const promise = this.loadSubscription();
      this.cachedSubscription = { userId, promise };
      promise.catch(() => {
        if (this.cachedSubscription?.promise === promise) {
          this.cachedSubscription = null;
        }
      });
    }
    return this.cachedSubscription.promise;
  }

  invalidateSubscription(): void {
    this.cachedSubscription = null;
    this.subscriptionVersion.next(this.subscriptionVersion.value + 1);
  }

  async reinstateSubscription(): Promise<void> {
    await this.apiService.send(
      "POST",
      `${ACCOUNT_BILLING_ENDPOINT}/subscription/reinstate`,
      null,
      true,
      false,
    );
    this.invalidateSubscription();
  }

  async cancelSubscription(request: SubscriptionCancellationRequest): Promise<void> {
    await this.billingApiService.cancelPremiumUserSubscription(request);
    this.invalidateSubscription();
  }

  /** Sets the total purchased additional storage, in GB. The server charges or credits the difference. */
  async updateAdditionalStorage(additionalStorageGb: number): Promise<void> {
    await this.apiService.send(
      "PUT",
      `${ACCOUNT_BILLING_ENDPOINT}/subscription/storage`,
      { additionalStorageGb },
      true,
      false,
    );
    this.invalidateSubscription();
  }

  async getPaymentMethod(): Promise<PaymentMethodSummary | null> {
    const data = await this.apiService.send(
      "GET",
      `${ACCOUNT_BILLING_ENDPOINT}/payment-method`,
      null,
      true,
      true,
    );
    return toPaymentMethodSummary(data);
  }

  async getBillingHistory(previous: BillingHistoryPage | null): Promise<BillingHistoryPage> {
    const lastId = (list: BillingInvoiceResponse[]) =>
      list.length > 0 ? list[list.length - 1].id : undefined;
    const openBefore = previous?.openInvoices ?? [];
    const paidBefore = previous?.paidInvoices ?? [];
    const transactionsBefore = previous?.transactions ?? [];

    const [openInvoices, paidInvoices, transactions] = await Promise.all([
      this.accountBillingApiService.getBillingInvoices("open", lastId(openBefore)),
      this.accountBillingApiService.getBillingInvoices("paid", lastId(paidBefore)),
      this.accountBillingApiService.getBillingTransactions(
        transactionsBefore.length > 0
          ? transactionsBefore[transactionsBefore.length - 1].createdDate
          : undefined,
      ),
    ]);

    return {
      openInvoices: [...openBefore, ...openInvoices],
      paidInvoices: [...paidBefore, ...paidInvoices],
      transactions: [...transactionsBefore, ...transactions],
      hasMore:
        openInvoices.length >= BILLING_HISTORY_PAGE_SIZE ||
        paidInvoices.length >= BILLING_HISTORY_PAGE_SIZE ||
        transactions.length >= BILLING_HISTORY_PAGE_SIZE,
    };
  }

  /** Self-hosted only: uploads a Premium license file, then refreshes the token so premium applies. */
  async uploadLicense(file: File): Promise<void> {
    const formData = new FormData();
    formData.append("license", file);
    await this.apiService.postAccountLicense(formData);
    await this.apiService.refreshIdentityToken();
    this.invalidateSubscription();
  }

  /**
   * Web vault page for replacing the payment method. Card and bank entry need Stripe.js and PayPal
   * needs the Braintree drop-in; both load remote scripts the desktop renderer CSP does not allow.
   */
  async getPaymentDetailsUrl(): Promise<string> {
    const environment = await firstValueFrom(this.environmentService.environment$);
    return `${environment.getWebVaultUrl()}/#/settings/subscription/payment-details`;
  }

  /** Self-hosted only: the bitwarden.com subscription page where the license file is issued. */
  async getCloudSubscriptionUrl(): Promise<string> {
    const url = await firstValueFrom(this.environmentService.cloudWebVaultUrl$);
    return `${url}/#/settings/subscription`;
  }

  launchUri(uri: string): void {
    this.platformUtilsService.launchUri(uri);
  }

  /**
   * Cloud reads the subscription preview the web vault uses and maps it onto the shape the cards
   * render; self-hosted reads the license status. Unknown environments, and a server that reports
   * the license endpoint as not applicable, resolve to null without an error.
   */
  private async loadSubscription(): Promise<SubscriptionResponse | null> {
    const environment = await firstValueFrom(this.billingEnvironment$);
    switch (environment) {
      case BillingEnvironment.Cloud:
        return await this.loadCloudSubscription();
      case BillingEnvironment.SelfHosted:
        return await this.loadLicenseStatus();
      default:
        return null;
    }
  }

  private async loadCloudSubscription(): Promise<SubscriptionResponse | null> {
    try {
      const json = await this.apiService.send("GET", CLOUD_SUBSCRIPTION_ENDPOINT, null, true, true);
      return previewToSubscription(new SubscriptionPreviewResponse(json));
    } catch (error: unknown) {
      if (error instanceof ErrorResponse && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  private async loadLicenseStatus(): Promise<SubscriptionResponse | null> {
    try {
      return await this.apiService.getUserSubscription();
    } catch (error: unknown) {
      if (error instanceof ErrorResponse && error.statusCode === 404) {
        return null;
      }
      // A server that is not actually self-hosted (for example a local development server)
      // rejects this endpoint by design. That is "not applicable", not a failure.
      if (error instanceof ErrorResponse && error.message === SELF_HOSTED_ONLY_MESSAGE) {
        return null;
      }
      throw error;
    }
  }
}

/** Maps the cloud subscription preview onto the legacy response the Premium cards render. */
export function previewToSubscription(preview: SubscriptionPreviewResponse): SubscriptionResponse {
  const iso = (date: Date | undefined) => (date == null ? undefined : date.toISOString());
  const endDate = preview.cancelAt ?? preview.canceled;
  const nextPayment = preview.invoicePreview.nextPaymentAttempt;
  return new SubscriptionResponse({
    StorageName: preview.storage?.readableUsed,
    StorageGb: preview.storage?.used,
    MaxStorageGb: preview.storage?.available,
    Subscription: {
      Status: preview.status,
      CancelAtEndDate: preview.cancelAt != null,
      Cancelled: preview.status === "canceled",
      PeriodEndDate: iso(endDate),
      Items: [],
    },
    UpcomingInvoice:
      nextPayment == null
        ? null
        : { Date: iso(nextPayment), Amount: preview.invoicePreview.amountDue },
  });
}

export function toPaymentMethodSummary(data: unknown): PaymentMethodSummary | null {
  if (data == null || typeof data !== "object") {
    return null;
  }
  const read = (key: string): string => {
    const record = data as Record<string, unknown>;
    const camel = key.charAt(0).toLowerCase() + key.slice(1);
    const value = record[key] ?? record[camel];
    return typeof value === "string" ? value : "";
  };

  switch (read("Type")) {
    case PaymentMethodKind.Card:
      return { kind: PaymentMethodKind.Card, brand: read("Brand"), last4: read("Last4") };
    case PaymentMethodKind.BankAccount:
      return {
        kind: PaymentMethodKind.BankAccount,
        bankName: read("BankName"),
        last4: read("Last4"),
      };
    case PaymentMethodKind.PayPal:
      return { kind: PaymentMethodKind.PayPal, email: read("Email") };
    default:
      return null;
  }
}
