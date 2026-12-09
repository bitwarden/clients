import { CommonModule } from "@angular/common";
import { EnvironmentProviders, NO_ERRORS_SCHEMA, Provider, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { ActivatedRoute, provideRouter } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { MockProxy, mock } from "jest-mock-extended";
import { of } from "rxjs";

// The component library modules SharedModule pulls in use browser observers jsdom does not implement
global.ResizeObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}));
global.IntersectionObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}));

import {
  CollectionAdminService,
  OrganizationUserApiService,
  OrganizationUserService,
} from "@bitwarden/admin-console/common";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { OrganizationManagementPreferencesService } from "@bitwarden/common/admin-console/abstractions/organization-management-preferences/organization-management-preferences.service";
import { OrganizationUserType, RevocationReasonType } from "@bitwarden/common/admin-console/enums";
import { PermissionsApi } from "@bitwarden/common/admin-console/models/api/permissions.api";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions";
import { OrganizationMetadataServiceAbstraction } from "@bitwarden/common/billing/abstractions/organization-metadata.service.abstraction";
import { OrganizationBillingMetadataResponse } from "@bitwarden/common/billing/models/response/organization-billing-metadata.response";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { FileDownloadService } from "@bitwarden/common/platform/abstractions/file-download/file-download.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { StateProvider } from "@bitwarden/common/platform/state";
import { Guid, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import {
  BreadcrumbsModule,
  CdkDialogRef,
  DialogService,
  IconModule,
  ToastService,
} from "@bitwarden/components";
import { KeyService } from "@bitwarden/key-management";
// Imported only as DI tokens to mock out — MemberActionsService injects them. No crypto runs here.
// eslint-disable-next-line no-restricted-imports
import { EncryptService, LegacyCompatKeyService } from "@bitwarden/legacy-crypto";
import { OrganizationUserStatusType } from "@bitwarden/sdk-internal";
import { I18nPipe } from "@bitwarden/ui-common";
import { Vfo1I18nPipe, Vfo1TerminologyService } from "@bitwarden/vault";
import {
  GroupApiService,
  OrganizationUserView,
} from "@bitwarden/web-vault/app/admin-console/organizations/core";
import { EditMemberDialogComponent } from "@bitwarden/web-vault/app/admin-console/organizations/members/components/edit-member-dialog";
import { MemberDialogResult } from "@bitwarden/web-vault/app/admin-console/organizations/members/components/member-dialog/member-dialog.types";
import { DeleteManagedMemberWarningService } from "@bitwarden/web-vault/app/admin-console/organizations/members/services";

import { MemberAccessReportComponent } from "./member-access-report.component";
import { MemberAccessReportService } from "./services/member-access-report.service";
import { MemberAccessReportViewV2 } from "./view/member-access-report.view";

const ORGANIZATION_ID = "org-id" as OrganizationId;
const ORGANIZATION_USER_ID = "org-user-id" as Guid;
const USER_ID = "user-id" as UserId;

function buildRow(): MemberAccessReportViewV2 {
  return {
    name: "Test User",
    email: "test@example.com",
    avatarColor: "#000000",
    collectionsCount: 0,
    groupsCount: 0,
    itemsCount: 0,
    userGuid: ORGANIZATION_USER_ID,
    usesKeyConnector: false,
    userIdFromOrgUser: USER_ID,
    member: new OrganizationUserView({
      id: ORGANIZATION_USER_ID,
      userId: USER_ID,
      email: "test@example.com",
      type: OrganizationUserType.User,
      revocationReason: RevocationReasonType.Unknown,
      status: OrganizationUserStatusType.Confirmed,
      permissions: new PermissionsApi(),
      avatarColor: "#000000",
      name: "Test User",
    }),
  };
}

/**
 * Everything EditMemberDialogComponent — and the services it injects — needs from an environment
 * injector, i.e. everything the running app gets from `providedIn: "root"` or from a module
 * imported at bootstrap.
 *
 * MemberActionsService, MemberDialogManagerService and BillingConstraintService are deliberately
 * absent: they are the subject of this test. All three are `providedIn: "root"`, so TestBed
 * resolves them for real. Scoping any of them to an NgModule or to a component's `providers`
 * again puts it outside the injector chain the dialog resolves against, and this test fails.
 */
function environmentProviders(): (Provider | EnvironmentProviders)[] {
  const accountService = mock<AccountService>();
  const account: Account = {
    id: USER_ID,
    email: "test@example.com",
    emailVerified: true,
    name: "Test User",
    creationDate: undefined,
  };
  accountService.activeAccount$ = of(account);

  const organizationService = mock<OrganizationService>();
  organizationService.organizations$.mockReturnValue(
    of([
      {
        id: ORGANIZATION_ID,
        useGroups: false,
        canEditAnyCollection: true,
        allowAdminAccessToAllCollectionItems: true,
        permissions: { manageUsers: true },
        productTierType: 3,
        useCustomPermissions: true,
      },
    ] as unknown as Organization[]),
  );

  const collectionAdminService = mock<CollectionAdminService>();
  collectionAdminService.collectionAdminViews$.mockReturnValue(of([]));

  const organizationMetadataService = mock<OrganizationMetadataServiceAbstraction>();
  organizationMetadataService.getOrganizationMetadata$.mockReturnValue(
    of({
      organizationOccupiedSeats: 0,
      isOnSecretsManagerStandalone: false,
    } as OrganizationBillingMetadataResponse),
  );

  const configService = mock<ConfigService>();
  configService.getFeatureFlag.mockResolvedValue(false);
  configService.getFeatureFlag$.mockReturnValue(of(false));

  const i18nService = mock<I18nService>();
  i18nService.t.mockReturnValue("translated");

  const reportService = mock<MemberAccessReportService>();
  reportService.generateMemberAccessReportViewV2.mockResolvedValue([]);

  return [
    provideNoopAnimations(),
    // Listed before the ActivatedRoute stub below so that stub still wins: the report's breadcrumb
    // renders a `routerLink`, which needs a real Router. DialogService and DrawerService also
    // inject Router non-optionally and read `events` and `url` while being constructed.
    provideRouter([]),
    {
      provide: ActivatedRoute,
      useValue: {
        params: of({ organizationId: ORGANIZATION_ID }),
        data: of({ titleId: "memberAccessReport" }),
        queryParams: of({}),
      },
    },
    { provide: AccountService, useValue: accountService },
    { provide: OrganizationService, useValue: organizationService },
    { provide: CollectionAdminService, useValue: collectionAdminService },
    // UserAdminService is deliberately NOT mocked here. Like the services above it is
    // `providedIn: "root"`, and the dialog injects it — letting it resolve for real is part of
    // what this test checks.
    { provide: OrganizationMetadataServiceAbstraction, useValue: organizationMetadataService },
    { provide: ConfigService, useValue: configService },
    { provide: I18nService, useValue: i18nService },
    { provide: MemberAccessReportService, useValue: reportService },
    { provide: GroupApiService, useValue: mock<GroupApiService>() },
    { provide: OrganizationUserApiService, useValue: mock<OrganizationUserApiService>() },
    { provide: OrganizationUserService, useValue: mock<OrganizationUserService>() },
    { provide: SdkService, useValue: mock<SdkService>() },
    { provide: ApiService, useValue: mock<ApiService>() },
    { provide: LegacyCompatKeyService, useValue: mock<LegacyCompatKeyService>() },
    { provide: KeyService, useValue: mock<KeyService>() },
    { provide: EncryptService, useValue: mock<EncryptService>() },
    { provide: StateProvider, useValue: mock<StateProvider>() },
    {
      provide: OrganizationManagementPreferencesService,
      useValue: mock<OrganizationManagementPreferencesService>(),
    },
    {
      provide: DeleteManagedMemberWarningService,
      useValue: mock<DeleteManagedMemberWarningService>(),
    },
    { provide: ValidationService, useValue: mock<ValidationService>() },
    { provide: ToastService, useValue: mock<ToastService>() },
    { provide: LogService, useValue: mock<LogService>() },
    { provide: FileDownloadService, useValue: mock<FileDownloadService>() },
    { provide: BillingApiServiceAbstraction, useValue: mock<BillingApiServiceAbstraction>() },
    {
      provide: Vfo1TerminologyService,
      useValue: mock<Vfo1TerminologyService>({ enabled: signal(false) }),
    },
  ];
}

describe("MemberAccessReportComponent", () => {
  describe("edit", () => {
    async function setup() {
      await TestBed.configureTestingModule({
        imports: [MemberAccessReportComponent],
        // TestBed `providers` land in the environment injector — the same kind of injector the
        // dialog resolves against in the running app, since DialogService parents the dialog's
        // injector to the environment injector DialogService itself was created in. Nothing here
        // provides the dialog's own services; they have to come from root.
        providers: environmentProviders(),
      })
        // The dialog's own template drags in tab groups, access selectors and select boxes that are
        // irrelevant here. Its `inject()` calls — the DI surface under test — still all run.
        .overrideComponent(EditMemberDialogComponent, { set: { template: "" } })
        .compileComponents();

      const fixture = TestBed.createComponent(MemberAccessReportComponent);
      const component = fixture.componentInstance;
      component["organizationId"] = ORGANIZATION_ID;
      component["orgIsOnSecretsManagerStandalone"] = false;

      const dialogService = fixture.debugElement.injector.get(DialogService);
      const open = jest.spyOn(dialogService, "open");

      return { component, dialogService, open };
    }

    /**
     * Starts `edit()`, which does not settle until the dialog closes, and waits for it to open the
     * dialog. Fails if `edit()` rejects first, e.g. because a dialog dependency can't be resolved.
     */
    async function startEdit(
      component: MemberAccessReportComponent,
      row: MemberAccessReportViewV2,
    ) {
      let error: unknown;
      component.edit(row).catch((e: unknown) => (error = e));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(error).toBeUndefined();
    }

    afterEach(() => TestBed.inject(DialogService).closeAll());

    it("opens EditMemberDialogComponent with every dialog dependency resolvable", async () => {
      const { component, open } = await setup();

      await startEdit(component, buildRow());

      expect(open).toHaveBeenCalledWith(EditMemberDialogComponent, expect.anything());

      // Not merely "open() did not throw" — the dialog component was actually constructed, which
      // means every one of its inject() calls resolved.
      const dialogRef = open.mock.results[0].value as CdkDialogRef<
        MemberDialogResult,
        EditMemberDialogComponent
      >;
      expect(dialogRef.cdkDialogRefBase.componentRef?.instance).toBeInstanceOf(
        EditMemberDialogComponent,
      );
    });

    it("opens the dialog with the report's member", async () => {
      const { component, open } = await setup();
      const row = buildRow();

      await startEdit(component, row);

      expect(open).toHaveBeenCalledWith(
        EditMemberDialogComponent,
        expect.objectContaining({
          data: expect.objectContaining({ member: row.member }),
        }),
      );
      expect(open.mock.calls[0][1]?.data).toHaveProperty("readonly", false);
    });

    describe("after the dialog closes", () => {
      async function closeWith(result: MemberDialogResult) {
        const { component } = await setup();
        const reportService = TestBed.inject(
          MemberAccessReportService,
        ) as MockProxy<MemberAccessReportService>;
        jest
          .spyOn(EditMemberDialogComponent, "open")
          .mockReturnValue({ closed: of(result) } as ReturnType<
            typeof EditMemberDialogComponent.open
          >);
        const row = buildRow();
        const other = { ...buildRow(), userGuid: "other-id" as Guid };
        component["dataSource"].data = [row, other];
        return { component, reportService, row, other };
      }

      afterEach(() => jest.restoreAllMocks());

      it("removes the member's row on Deleted without reloading", async () => {
        const { component, reportService, row, other } = await closeWith(
          MemberDialogResult.Deleted,
        );

        await component.edit(row);

        expect(component["dataSource"].data).toEqual([other]);
        expect(reportService.refreshMemberAccessReportViewV2).not.toHaveBeenCalled();
        expect(reportService.generateMemberAccessReportViewV2).not.toHaveBeenCalled();
      });

      it.each([MemberDialogResult.Saved, MemberDialogResult.Revoked, MemberDialogResult.Restored])(
        "replaces only the member's row on %s",
        async (result) => {
          const { component, reportService, row, other } = await closeWith(result);
          const updated = { ...row, collectionsCount: 5 };
          reportService.refreshMemberAccessReportViewV2.mockResolvedValue(updated);

          await component.edit(row);

          expect(reportService.refreshMemberAccessReportViewV2).toHaveBeenCalledWith(
            ORGANIZATION_ID,
            row,
          );
          expect(component["dataSource"].data).toEqual([updated, other]);
          expect(reportService.generateMemberAccessReportViewV2).not.toHaveBeenCalled();
        },
      );

      it("reloads the report when the row cannot be rebuilt", async () => {
        const { component, reportService, row } = await closeWith(MemberDialogResult.Saved);
        reportService.refreshMemberAccessReportViewV2.mockResolvedValue(undefined);

        await component.edit(row);

        expect(reportService.generateMemberAccessReportViewV2).toHaveBeenCalledWith(
          ORGANIZATION_ID,
        );
      });
    });
  });

  describe("header", () => {
    it("renders a breadcrumb that navigates back to the reports home page", async () => {
      await TestBed.configureTestingModule({
        imports: [MemberAccessReportComponent],
        providers: [
          ...environmentProviders(),
          { provide: DialogService, useValue: mock<DialogService>() },
          // Mirrors the real route the report is mounted on, so `../` on the crumb resolves the
          // way it does in the app rather than against the root route.
          provideRouter([
            {
              path: "organizations/:organizationId/reporting/reports",
              children: [{ path: "member-access-report", component: MemberAccessReportComponent }],
            },
          ]),
        ],
      })
        // The rest of the report's template — the real header chain, tables, dialogs — is
        // irrelevant here and drags in the whole web layout. Keep only what renders the crumb.
        .overrideComponent(MemberAccessReportComponent, {
          set: {
            imports: [CommonModule, I18nPipe, Vfo1I18nPipe, BreadcrumbsModule, IconModule],
            schemas: [NO_ERRORS_SCHEMA],
          },
        })
        .compileComponents();

      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl(
        `/organizations/${ORGANIZATION_ID}/reporting/reports/member-access-report`,
        MemberAccessReportComponent,
      );

      const breadcrumbs = harness.fixture.debugElement.query(
        By.css("bit-breadcrumbs[slot=breadcrumbs]"),
      );
      expect(breadcrumbs).not.toBeNull();

      const links = breadcrumbs.queryAll(By.css("a[href]"));
      expect(links).toHaveLength(1);
      expect(links[0].nativeElement.getAttribute("href")).toBe(
        `/organizations/${ORGANIZATION_ID}/reporting/reports`,
      );
    });

    it("renders the current page breadcrumb when the VFO1 feature flag is enabled", async () => {
      await TestBed.configureTestingModule({
        imports: [MemberAccessReportComponent],
        providers: [
          ...environmentProviders(),
          { provide: DialogService, useValue: mock<DialogService>() },
          provideRouter([
            {
              path: "organizations/:organizationId/reporting/reports",
              children: [{ path: "member-access-report", component: MemberAccessReportComponent }],
            },
          ]),
        ],
      })
        .overrideComponent(MemberAccessReportComponent, {
          set: {
            imports: [CommonModule, I18nPipe, Vfo1I18nPipe, BreadcrumbsModule, IconModule],
            schemas: [NO_ERRORS_SCHEMA],
          },
        })
        .compileComponents();

      const configService = TestBed.inject(ConfigService) as MockProxy<ConfigService>;
      configService.getFeatureFlag$.mockReturnValue(of(true));
      const i18nService = TestBed.inject(I18nService) as MockProxy<I18nService>;
      i18nService.t.mockImplementation((key) => key);

      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl(
        `/organizations/${ORGANIZATION_ID}/reporting/reports/member-access-report`,
        MemberAccessReportComponent,
      );

      const breadcrumbs = harness.fixture.debugElement.query(
        By.css("bit-breadcrumbs[slot=breadcrumbs]"),
      );
      const crumbs = breadcrumbs.queryAll(By.css("span[bitOverflowItem]"));
      expect(crumbs).toHaveLength(2);
      expect(crumbs[1].nativeElement.textContent.trim()).toBe("memberAccessReport");
    });
  });
});
