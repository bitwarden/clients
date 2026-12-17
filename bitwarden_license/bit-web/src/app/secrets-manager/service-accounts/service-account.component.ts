// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Component, computed, inject, OnDestroy, OnInit } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute } from "@angular/router";
import {
  Observable,
  Subject,
  combineLatest,
  filter,
  map,
  startWith,
  switchMap,
  takeUntil,
} from "rxjs";

import {
  AccessPolicyService,
  AccessService,
  ApiKeyKind,
  CountService,
  ServiceAccountCounts,
  ServiceAccountService,
  ServiceAccountView,
} from "@bitwarden/bit-sm";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { getById } from "@bitwarden/common/platform/misc";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";

import { AccessTokenCreateDialogComponent } from "./access/dialogs/access-token-create-dialog.component";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "sm-service-account",
  templateUrl: "./service-account.component.html",
  standalone: false,
})
export class ServiceAccountComponent implements OnInit, OnDestroy {
  private destroy$ = new Subject<void>();
  private serviceAccountId: string;

  private onChange$ = this.serviceAccountService.serviceAccount$.pipe(
    filter((sa) => sa?.id === this.serviceAccountId),
    startWith(null),
  );

  private serviceAccountView: ServiceAccountView;
  protected serviceAccount$ = combineLatest([this.route.params, this.onChange$]).pipe(
    switchMap(([params, _]) =>
      this.serviceAccountService.getByServiceAccountId(
        params.serviceAccountId,
        params.organizationId,
      ),
    ),
  );
  protected serviceAccountCounts: ServiceAccountCounts;

  constructor(
    private route: ActivatedRoute,
    private serviceAccountService: ServiceAccountService,
    private accessPolicyService: AccessPolicyService,
    private accessService: AccessService,
    private dialogService: DialogService,
    private countService: CountService,
  ) {}

  private readonly organizationService = inject(OrganizationService);
  private readonly accountService = inject(AccountService);
  protected readonly oidcWorkloadIdentityEnabled = toSignal(
    inject(ConfigService).getFeatureFlag$(FeatureFlag.SmOidcWorkloadIdentity),
    { initialValue: false },
  );

  // Cloud only: the trust policy routes do not exist on self-hosted servers.
  protected readonly oidcTabVisible = computed(
    () => this.oidcWorkloadIdentityEnabled() && !this.isSelfHosted,
  );
  private readonly isSelfHosted = inject(PlatformUtilsService).isSelfHost();

  private readonly organizationId$: Observable<OrganizationId> = this.route.params.pipe(
    map((params) => params.organizationId as OrganizationId),
  );

  private readonly userId$: Observable<UserId> = this.accountService.activeAccount$.pipe(getUserId);

  // Events are only recorded for organizations with events enabled (e.g. not Free)
  protected readonly useEvents = toSignal(
    combineLatest([this.organizationId$, this.userId$]).pipe(
      switchMap(([orgId, userId]) =>
        this.organizationService.organizations$(userId).pipe(getById(orgId)),
      ),
      map((org) => org?.useEvents ?? false),
    ),
    { initialValue: false },
  );

  ngOnInit(): void {
    const serviceAccountCounts$ = combineLatest([
      this.route.params,
      this.accessPolicyService.accessPolicy$.pipe(startWith(null)),
      this.accessService.accessToken$.pipe(startWith(null)),
      this.onChange$,
    ]).pipe(
      switchMap(([params, _]) => this.getCounts(params.organizationId, params.serviceAccountId)),
    );

    combineLatest([this.serviceAccount$, serviceAccountCounts$])
      .pipe(takeUntil(this.destroy$))
      .subscribe(([serviceAccountView, serviceAccountCounts]) => {
        this.serviceAccountView = serviceAccountView;
        this.serviceAccountCounts = {
          projects: serviceAccountCounts.projects,
          people: serviceAccountCounts.people,
          accessTokens: serviceAccountCounts.accessTokens,
        };
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** The server count includes decrypt-only keys; the Access tokens tab does not show them. */
  protected async getCounts(
    organizationId: string,
    serviceAccountId: string,
  ): Promise<ServiceAccountCounts> {
    const counts = await this.countService.getServiceAccountCounts(serviceAccountId);
    if (!this.oidcWorkloadIdentityEnabled()) {
      return counts;
    }
    try {
      const tokens = await this.accessService.getAccessTokens(organizationId, serviceAccountId);
      return {
        ...counts,
        accessTokens: tokens.filter((t) => t.kind !== ApiKeyKind.DecryptOnly).length,
      };
    } catch {
      return counts;
    }
  }

  protected openNewAccessTokenDialog() {
    AccessTokenCreateDialogComponent.openNewAccessTokenDialog(
      this.dialogService,
      this.serviceAccountView,
    );
  }

  protected openNewDecryptOnlyKeyDialog() {
    AccessTokenCreateDialogComponent.openNewAccessTokenDialog(
      this.dialogService,
      this.serviceAccountView,
      "decryptOnly",
    );
  }
}
