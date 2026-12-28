import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { FormControl } from "@angular/forms";
import { ActivatedRoute } from "@angular/router";
import { combineLatest, firstValueFrom, lastValueFrom, map, Observable, switchMap } from "rxjs";
import { debounceTime, first } from "rxjs/operators";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions";
import { PlanResponse } from "@bitwarden/common/billing/models/response/plan.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import {
  ProviderApiServiceAbstraction,
  ProviderOrganizationOrganizationDetailsResponse,
  ProviderService,
  ProviderUserType,
} from "@bitwarden/common/provider";
import {
  AvatarModule,
  DialogService,
  IconModule,
  TableDataSource,
  TableModule,
  ToastService,
} from "@bitwarden/components";
import { ProviderType } from "@bitwarden/sdk-internal";
import { SharedOrganizationModule } from "@bitwarden/web-vault/app/admin-console/organizations/shared";
import { BillingNotificationService } from "@bitwarden/web-vault/app/billing/services/billing-notification.service";
import { HeaderModule } from "@bitwarden/web-vault/app/layouts/header/header.module";

import { WebProviderService } from "../services/web-provider.service";

import {
  AddExistingOrganizationDialogComponent,
  AddExistingOrganizationDialogResultType,
} from "./add-existing-organization-dialog.component";
import {
  CreateClientDialogResultType,
  openCreateClientDialog,
} from "./create-client-dialog.component";
import {
  ManageClientNameDialogResultType,
  openManageClientNameDialog,
} from "./manage-client-name-dialog.component";
import {
  ManageClientSubscriptionDialogResultType,
  openManageClientSubscriptionDialog,
} from "./manage-client-subscription-dialog.component";
import { NoClientsComponent } from "./no-clients.component";
import { ReplacePipe } from "./replace.pipe";

function clientFilter(searchText: string | undefined) {
  const normalizedText = searchText?.toLowerCase();
  return (client: ProviderOrganizationOrganizationDetailsResponse) =>
    !normalizedText ||
    client.organizationName.toLowerCase().includes(normalizedText) ||
    client.id.toLowerCase().includes(normalizedText);
}

@Component({
  templateUrl: "manage-clients.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AvatarModule,
    TableModule,
    HeaderModule,
    SharedOrganizationModule,
    NoClientsComponent,
    ReplacePipe,
    IconModule,
  ],
})
export class ManageClientsComponent implements OnInit {
  private readonly billingApiService = inject(BillingApiServiceAbstraction);
  private readonly providerService = inject(ProviderService);
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly dialogService = inject(DialogService);
  private readonly i18nService = inject(I18nService);
  private readonly toastService = inject(ToastService);
  private readonly validationService = inject(ValidationService);
  private readonly webProviderService = inject(WebProviderService);
  private readonly billingNotificationService = inject(BillingNotificationService);
  private readonly accountService = inject(AccountService);
  private readonly providerApiService = inject(ProviderApiServiceAbstraction);
  private readonly destroyRef = inject(DestroyRef);

  private readonly providerId$: Observable<string> = this.activatedRoute.params.pipe(
    map((params): string => params.providerId),
  );

  private readonly provider$ = combineLatest([
    this.providerId$,
    this.accountService.activeAccount$.pipe(getUserId),
  ]).pipe(switchMap(([providerId, userId]) => this.providerService.get$(providerId, userId)));

  protected readonly provider = toSignal(this.provider$);
  protected readonly isProviderAdmin = computed(
    () => this.provider()?.type === ProviderUserType.ProviderAdmin,
  );
  protected readonly suspensionActive = computed(() => {
    const provider = this.provider();
    const isAdminOrServiceUser =
      provider?.type === ProviderUserType.ProviderAdmin ||
      provider?.type === ProviderUserType.ServiceUser;
    return isAdminOrServiceUser && !(provider?.enabled ?? false);
  });

  protected readonly loading = signal(true);
  protected readonly dataSource =
    new TableDataSource<ProviderOrganizationOrganizationDetailsResponse>();
  protected readonly hasClients = signal(false);
  protected readonly plans = signal<PlanResponse[]>([]);
  protected readonly searchControl = new FormControl("", { nonNullable: true });

  protected readonly pageTitle = signal(this.i18nService.t("clients"));
  protected readonly clientColumnHeader = signal(this.i18nService.t("client"));
  protected readonly newClientButtonLabel = signal(this.i18nService.t("newClient"));

  async ngOnInit() {
    this.activatedRoute.queryParams
      .pipe(first(), takeUntilDestroyed(this.destroyRef))
      .subscribe((queryParams) => {
        this.searchControl.setValue(queryParams.search);
        this.dataSource.filter = clientFilter(queryParams.search);
      });

    await this.load();

    this.searchControl.valueChanges
      .pipe(debounceTime(200), takeUntilDestroyed(this.destroyRef))
      .subscribe((searchText) => {
        this.dataSource.filter = clientFilter(searchText);
      });
  }

  async load() {
    try {
      const providerId = await firstValueFrom(this.providerId$);
      const userId = await firstValueFrom(getUserId(this.accountService.activeAccount$));
      const provider = await firstValueFrom(this.providerService.get$(providerId, userId));
      if (provider?.providerType === ProviderType.BusinessUnit) {
        this.pageTitle.set(this.i18nService.t("businessUnits"));
        this.clientColumnHeader.set(this.i18nService.t("businessUnit"));
        this.newClientButtonLabel.set(this.i18nService.t("newBusinessUnit"));
      }
      this.dataSource.data = (
        await this.providerApiService.getProviderOrganizations(providerId)
      ).data;
      this.hasClients.set(this.dataSource.data.length > 0);
      this.plans.set((await this.billingApiService.getPlans()).data);
      this.loading.set(false);
    } catch (error) {
      this.billingNotificationService.handleError(error);
    }
  }

  async addExistingOrganization() {
    const provider = await firstValueFrom(this.provider$);
    if (!provider) {
      return;
    }

    const reference = AddExistingOrganizationDialogComponent.open(this.dialogService, {
      data: {
        provider: provider,
      },
    });

    const result = await lastValueFrom(reference.closed);

    if (result === AddExistingOrganizationDialogResultType.Submitted) {
      await this.load();
    }
  }

  async createClient() {
    const providerId = await firstValueFrom(this.providerId$);
    const reference = openCreateClientDialog(this.dialogService, {
      data: {
        providerId: providerId,
        plans: this.plans(),
      },
    });

    const result = await lastValueFrom(reference.closed);

    if (result === CreateClientDialogResultType.Submitted) {
      await this.load();
    }
  }

  async manageClientName(organization: ProviderOrganizationOrganizationDetailsResponse) {
    const providerId = await firstValueFrom(this.providerId$);
    const dialogRef = openManageClientNameDialog(this.dialogService, {
      data: {
        providerId: providerId,
        organization: {
          id: organization.id,
          name: organization.organizationName,
          seats: organization.seats ?? 0,
        },
      },
    });

    const result = await firstValueFrom(dialogRef.closed);

    if (result === ManageClientNameDialogResultType.Submitted) {
      await this.load();
    }
  }

  async manageClientSubscription(organization: ProviderOrganizationOrganizationDetailsResponse) {
    const provider = await firstValueFrom(this.provider$);
    if (!provider) {
      return;
    }

    const dialogRef = openManageClientSubscriptionDialog(this.dialogService, {
      data: {
        organization,
        provider: provider,
      },
    });

    const result = await firstValueFrom(dialogRef.closed);

    if (result === ManageClientSubscriptionDialogResultType.Submitted) {
      await this.load();
    }
  }

  async remove(organization: ProviderOrganizationOrganizationDetailsResponse) {
    const confirmed = await this.dialogService.openSimpleDialog({
      title: organization.organizationName,
      content: { key: "detachOrganizationConfirmation" },
      type: "warning",
    });

    if (!confirmed) {
      return;
    }

    try {
      const providerId = await firstValueFrom(this.providerId$);
      await this.webProviderService.detachOrganization(providerId, organization.id);
      this.toastService.showToast({
        variant: "success",
        title: "",
        message: this.i18nService.t("detachedOrganization", organization.organizationName),
      });
      await this.load();
    } catch (e) {
      this.validationService.showError(e);
    }
  }
}
