import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { ActivatedRoute } from "@angular/router";
import { merge } from "rxjs";

import { UserVerificationDialogComponent } from "@bitwarden/auth/angular";
import {
  AccessPolicyService,
  AccessService,
  AccessTokenView,
  ApiKeyKind,
  ServiceAccountEventLogApiService,
  ServiceAccountService,
  ServiceAccountView,
  TrustPolicyService,
  TrustPolicyView,
} from "@bitwarden/bit-sm";
import { EventType } from "@bitwarden/common/dirt/event-logs";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  BadgeModule,
  BitCellComponent,
  BitCellDefDirective,
  BitColumnComponent,
  BitHeaderCellComponent,
  BitTableV2Component,
  ButtonModule,
  CalloutModule,
  DialogService,
  IconButtonModule,
  ToastService,
  TypographyModule,
  defineTable,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { AccessTokenCreateDialogComponent } from "../access/dialogs/access-token-create-dialog.component";

import { TrustPolicyDialogComponent } from "./trust-policy-dialog.component";

const EXCHANGE_LOOKBACK_DAYS = 30;

const EXCHANGE_EVENT_TYPES: ReadonlySet<EventType> = new Set([
  EventType.ServiceAccount_WorkloadExchange_Succeeded,
  EventType.ServiceAccount_WorkloadExchange_Failed_InvalidToken,
  EventType.ServiceAccount_WorkloadExchange_Failed_NoMatchingPolicy,
  EventType.ServiceAccount_WorkloadExchange_Failed_PolicyDenied,
]);

export type LastExchange =
  | { state: "none" }
  | { state: "ok"; date: Date }
  | { state: "failed"; date: Date; type: EventType };

/**
 * Picks the most recent workload exchange event. Events carry only the outcome, so this reports
 * the account as a whole and performs no live check against the issuer.
 */
export function getLastExchange(events: { type: EventType; date: string }[]): LastExchange {
  const latest = events
    .filter((e) => EXCHANGE_EVENT_TYPES.has(e.type))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
  if (latest == null) {
    return { state: "none" };
  }
  const date = new Date(latest.date);
  return latest.type === EventType.ServiceAccount_WorkloadExchange_Succeeded
    ? { state: "ok", date }
    : { state: "failed", date, type: latest.type };
}

export function isNoAccessError(e: unknown): boolean {
  return e instanceof ErrorResponse && (e.statusCode === 404 || e.statusCode === 403);
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: "sm-service-account-oidc",
  templateUrl: "./oidc.component.html",
  imports: [
    BadgeModule,
    BitCellComponent,
    BitCellDefDirective,
    BitColumnComponent,
    BitHeaderCellComponent,
    BitTableV2Component,
    ButtonModule,
    CalloutModule,
    IconButtonModule,
    TypographyModule,
    I18nPipe,
    DatePipe,
  ],
})
export class ServiceAccountOidcComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly trustPolicyService = inject(TrustPolicyService);
  private readonly accessService = inject(AccessService);
  private readonly accessPolicyService = inject(AccessPolicyService);
  private readonly serviceAccountService = inject(ServiceAccountService);
  private readonly eventLogApiService = inject(ServiceAccountEventLogApiService);
  private readonly dialogService = inject(DialogService);
  private readonly toastService = inject(ToastService);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);

  private readonly organizationId = this.route.snapshot.params.organizationId as string;
  private readonly serviceAccountId = this.route.snapshot.params.serviceAccountId as string;
  private readonly serviceAccountView = signal<ServiceAccountView | undefined>(undefined);

  protected readonly policies = signal<TrustPolicyView[]>([]);
  protected readonly keys = signal<AccessTokenView[]>([]);
  protected readonly loading = signal(true);
  /** True when the server hides the trust policy routes (404/403), i.e. no write access. */
  protected readonly noAccess = signal(false);
  protected readonly hasWriteAccess = signal(false);
  protected readonly lastExchange = signal<LastExchange | undefined>(undefined);

  protected readonly policyTable = defineTable<TrustPolicyView, "actions">(this.policies);
  protected readonly keyTable = defineTable<AccessTokenView, "actions">(this.keys);
  protected readonly policyColumns = [
    "name",
    "issuerUrl",
    "namespace",
    "serviceAccount",
    "actions",
  ] as const;
  protected readonly keyColumns = ["name", "expireAt", "creationDate", "actions"] as const;

  protected readonly lastExchangeFailed = computed(() => this.lastExchange()?.state === "failed");

  constructor() {
    this.load().catch((e) => this.logService.error(e));
    merge(this.trustPolicyService.trustPolicy$, this.accessService.accessToken$)
      .pipe(takeUntilDestroyed())
      .subscribe(() => void this.load());
  }

  protected failureReasonKey(type: EventType): string {
    switch (type) {
      case EventType.ServiceAccount_WorkloadExchange_Failed_InvalidToken:
        return "workloadExchangeFailedInvalidToken";
      case EventType.ServiceAccount_WorkloadExchange_Failed_NoMatchingPolicy:
        return "workloadExchangeFailedNoMatchingPolicy";
      default:
        return "workloadExchangeFailedPolicyDenied";
    }
  }

  protected async load() {
    try {
      const [policies, keys, serviceAccount] = await Promise.all([
        this.trustPolicyService.getTrustPolicies(this.organizationId, this.serviceAccountId),
        this.accessService.getAccessTokens(this.organizationId, this.serviceAccountId),
        this.serviceAccountService.getByServiceAccountId(
          this.serviceAccountId,
          this.organizationId,
        ),
      ]);
      this.noAccess.set(false);
      this.serviceAccountView.set(serviceAccount);
      this.policies.set(policies);
      this.keys.set(keys.filter((k) => k.kind === ApiKeyKind.DecryptOnly));
    } catch (e) {
      if (isNoAccessError(e)) {
        // Trust policy routes answer 404 (or 403) without write access: show a read-only state.
        this.noAccess.set(true);
        this.policies.set([]);
        this.keys.set([]);
        return;
      }
      throw e;
    } finally {
      this.loading.set(false);
    }
    await Promise.all([this.loadWriteAccess(), this.loadLastExchange()]);
  }

  private async loadWriteAccess() {
    try {
      const granted = await this.accessPolicyService.getServiceAccountGrantedPolicies(
        this.organizationId,
        this.serviceAccountId,
      );
      this.hasWriteAccess.set(
        (granted?.grantedProjectPolicies ?? []).some((p) => p.accessPolicy?.write),
      );
    } catch (e) {
      this.logService.error(e);
    }
  }

  private async loadLastExchange() {
    try {
      const end = new Date();
      const start = new Date(end.getTime() - EXCHANGE_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
      const response = await this.eventLogApiService.getEvents(
        this.serviceAccountId,
        start.toISOString(),
        end.toISOString(),
      );
      this.lastExchange.set(getLastExchange(response.data));
    } catch (e) {
      // Events are not recorded for every plan, so the status is simply not shown.
      this.logService.error(e);
      this.lastExchange.set(undefined);
    }
  }

  protected openCreatePolicy() {
    const view = this.serviceAccountView();
    if (view != null) {
      TrustPolicyDialogComponent.open(this.dialogService, view);
    }
  }

  protected openCreateKey() {
    const view = this.serviceAccountView();
    if (view != null) {
      AccessTokenCreateDialogComponent.openNewAccessTokenDialog(
        this.dialogService,
        view,
        "decryptOnly",
      );
    }
  }

  protected async deletePolicy(policy: TrustPolicyView) {
    if (!(await this.verifyUser("deleteTrustPolicy", "deleteTrustPolicyDesc"))) {
      return;
    }
    await this.trustPolicyService.deleteTrustPolicy(this.serviceAccountId, policy.id);
    this.toastService.showToast({
      variant: "success",
      title: "",
      message: this.i18nService.t("trustPolicyDeleted"),
    });
  }

  protected async revokeKey(key: AccessTokenView) {
    if (!(await this.verifyUser("revokeDecryptOnlyKey", "revokeDecryptOnlyKeyDesc"))) {
      return;
    }
    await this.accessService.revokeAccessTokens(this.serviceAccountId, [key.id]);
    this.toastService.showToast({
      variant: "success",
      title: "",
      message: this.i18nService.t("decryptOnlyKeyRevoked"),
    });
  }

  private async verifyUser(title: string, bodyText: string): Promise<boolean> {
    const result = await UserVerificationDialogComponent.open(this.dialogService, {
      title,
      bodyText,
      confirmButtonOptions: { text: title, type: "danger" },
    });
    return result.userAction !== "cancel" && result.verificationSuccess;
  }
}
