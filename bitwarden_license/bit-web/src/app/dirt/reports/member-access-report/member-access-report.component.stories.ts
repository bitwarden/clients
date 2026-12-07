import { importProvidersFrom } from "@angular/core";
import { ActivatedRoute, RouterModule } from "@angular/router";
import {
  applicationConfig,
  componentWrapperDecorator,
  Meta,
  moduleMetadata,
  StoryObj,
} from "@storybook/angular";
import { BehaviorSubject, of } from "rxjs";

import {
  CollectionAdminService,
  OrganizationUserApiService,
} from "@bitwarden/admin-console/common";
import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import { OrganizationUserReportDetailsApiService } from "@bitwarden/bit-common/dirt/reports/risk-insights";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { OrganizationUserType, RevocationReasonType } from "@bitwarden/common/admin-console/enums";
import { PermissionsApi } from "@bitwarden/common/admin-console/models/api/permissions.api";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AvatarService } from "@bitwarden/common/auth/abstractions/avatar.service";
import { LogoutService } from "@bitwarden/common/auth/logout";
import {
  BillingAccountProfileStateService,
  BillingApiServiceAbstraction,
} from "@bitwarden/common/billing/abstractions";
import { OrganizationMetadataServiceAbstraction } from "@bitwarden/common/billing/abstractions/organization-metadata.service.abstraction";
import { ClientType } from "@bitwarden/common/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import {
  VaultTimeoutAction,
  VaultTimeoutSettingsService,
} from "@bitwarden/common/key-management/vault-timeout";
import { FileDownloadService } from "@bitwarden/common/platform/abstractions/file-download/file-download.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { StateService } from "@bitwarden/common/platform/abstractions/state.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { ProviderService } from "@bitwarden/common/provider";
import { Guid, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import {
  DialogService,
  LayoutComponent,
  ScrollLayoutHostDirective,
  StorybookGlobalStateProvider,
  ToastService,
} from "@bitwarden/components";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService } from "@bitwarden/legacy-crypto";
import { OrganizationUserStatusType } from "@bitwarden/sdk-internal";
import { GlobalStateProvider } from "@bitwarden/state";
import { enabledFlags } from "@bitwarden/storybook";
import { LockService } from "@bitwarden/unlock";
import { OrganizationUserView } from "@bitwarden/web-vault/app/admin-console/organizations/core";
import { PreloadedEnglishI18nModule } from "@bitwarden/web-vault/app/core/tests";

import { MemberAccessReportComponent } from "./member-access-report.component";
import { MemberAccessReportApiService } from "./services/member-access-report-api.service";
import { MemberAccessReportService } from "./services/member-access-report.service";
import { MemberAccessReportViewV2 } from "./view/member-access-report.view";

// ============================================================================
// Mock Data Factory Functions
// ============================================================================

function createMockMember(index: number): MemberAccessReportViewV2 {
  const names = ["Alice Johnson", "Bob Smith", "Carol Williams", "David Brown", "Eve Martinez"];
  const colors = ["#175ddc", "#7c5cdb", "#c93d63", "#d1860a", "#178d5c"];

  const name = names[index % names.length] || `User ${index}`;
  const email = `user${index}@example.com`;
  const avatarColor = colors[index % colors.length];
  const usesKeyConnector = index % 2 === 0; // Deterministic: alternating true/false
  const member = new OrganizationUserView({
    id: `user-${index}` as Guid,
    userId: `userIdFromOrgUser${index}` as UserId,
    email,
    type: OrganizationUserType.User,
    revocationReason: RevocationReasonType.Unknown,
    status: OrganizationUserStatusType.Confirmed,
    permissions: new PermissionsApi(),
    avatarColor,
    name,
  });
  member.usesKeyConnector = usesKeyConnector;

  return {
    userGuid: `user-${index}` as Guid,
    name,
    email,
    avatarColor,
    collectionsCount: ((index * 3) % 10) + 1, // Deterministic: 1-10
    groupsCount: ((index * 2) % 5) + 1, // Deterministic: 1-5
    itemsCount: ((index * 17) % 200) + 1, // Deterministic: 1-200
    usesKeyConnector,
    userIdFromOrgUser: `userIdFromOrgUser${index}`,
    member,
  };
}

const mockMemberData: MemberAccessReportViewV2[] = [...Array(5).keys()].map(createMockMember);
const mockOrganizationId = "org-123" as OrganizationId;

// ============================================================================
// Mock Service Classes
// ============================================================================

class MockPlatformUtilsService implements Partial<PlatformUtilsService> {
  getApplicationVersion = () => Promise.resolve("2024.1.0");
  getClientType = () => ClientType.Web;
  isSelfHost = () => false;
}

export default {
  title: "DIRT/Reports/Member Access Report",
  component: MemberAccessReportComponent,
  decorators: [
    componentWrapperDecorator(
      (story) =>
        `<bit-layout>
          <div bitScrollLayoutHost class="tw-flex tw-flex-col tw-h-screen tw-p-6 tw-overflow-auto">${story}</div>
        </bit-layout>`,
    ),
    moduleMetadata({
      imports: [ScrollLayoutHostDirective, LayoutComponent],
      providers: [],
    }),
    applicationConfig({
      providers: [
        // I18n and Routing
        importProvidersFrom(PreloadedEnglishI18nModule),
        importProvidersFrom(RouterModule.forRoot([], { useHash: true })),

        // Platform Services
        { provide: PlatformUtilsService, useClass: MockPlatformUtilsService },
        { provide: LogService, useValue: { error: () => {}, warning: () => {}, info: () => {} } },
        { provide: MessagingService, useValue: { send: () => {} } },

        // Member Access Report Services
        {
          provide: MemberAccessReportService,
          useValue: {
            generateMemberAccessReportViewV2: () => Promise.resolve(mockMemberData),
            generateUserReportExportItemsV2: () => Promise.resolve([]),
          },
        },
        { provide: MemberAccessReportApiService, useValue: {} },

        // File and Dialog Services
        { provide: FileDownloadService, useValue: { download: () => {} } },
        { provide: DialogService, useValue: { open: () => ({ closed: of(null) }) } },
        { provide: ToastService, useValue: { showToast: () => {} } },
        {
          provide: UserNamePipe,
          useValue: {
            transform: (user: { name?: string; email?: string }) => user.name || user.email,
          },
        },

        // Billing Services
        { provide: BillingApiServiceAbstraction, useValue: {} },
        {
          provide: BillingAccountProfileStateService,
          useValue: { hasPremiumFromAnySource$: () => of(false) },
        },
        {
          provide: OrganizationMetadataServiceAbstraction,
          useValue: { getOrganizationMetadata$: () => of({ isOnSecretsManagerStandalone: false }) },
        },

        // Encryption and Key Services
        { provide: EncryptService, useValue: {} },
        { provide: KeyService, useValue: {} },

        // Admin Console Services
        { provide: CollectionAdminService, useValue: {} },
        { provide: OrganizationUserApiService, useValue: {} },
        { provide: OrganizationUserReportDetailsApiService, useValue: {} },
        { provide: OrganizationService, useValue: { organizations$: () => of([]) } },
        { provide: PolicyService, useValue: { policyAppliesToUser$: () => of(false) } },
        { provide: ProviderService, useValue: { providers$: () => of([]) } },

        // Vault Services
        { provide: CipherService, useValue: {} },
        {
          provide: VaultTimeoutSettingsService,
          useValue: {
            availableVaultTimeoutActions$: () =>
              new BehaviorSubject([VaultTimeoutAction.Lock]).asObservable(),
          },
        },

        // State and Account Services
        {
          provide: StateService,
          useValue: {
            activeAccount$: of("account-123"),
            accounts$: of({ "account-123": { profile: { name: "Test User" } } }),
          },
        },
        {
          provide: AccountService,
          useValue: {
            activeAccount$: of({
              id: "account-123",
              name: "Test User",
              email: "test@example.com",
            }),
          },
        },
        { provide: AvatarService, useValue: { avatarColor$: of("#175ddc") } },
        { provide: LockService, useValue: { lock: () => Promise.resolve() } },
        { provide: LogoutService, useValue: { logout: () => Promise.resolve() } },
        { provide: SyncService, useValue: { getLastSync: () => Promise.resolve(new Date()) } },
        {
          provide: GlobalStateProvider,
          useClass: StorybookGlobalStateProvider,
        },
        // Router
        {
          provide: ActivatedRoute,
          useValue: {
            params: of({ organizationId: mockOrganizationId }),
            queryParams: of({}),
            data: of({ titleId: "memberAccessReport" }), // Provides title for app-header
            fragment: of(null),
            url: of([]),
            paramMap: of({
              get: (key: string): string | null =>
                key === "organizationId" ? mockOrganizationId : null,
              has: (key: string): boolean => key === "organizationId",
              keys: ["organizationId"],
            }),
            queryParamMap: of({
              get: (): string | null => null,
              has: (): boolean => false,
              keys: [],
            }),
          },
        },
      ],
    }),
  ],
} as Meta<MemberAccessReportComponent>;

type Story = StoryObj<MemberAccessReportComponent>;

export const Default: Story = {
  globals: enabledFlags(FeatureFlag.VFO1Foundation),
};

export const Loading: Story = {
  decorators: [
    moduleMetadata({
      providers: [
        {
          provide: MemberAccessReportService,
          useValue: {
            generateMemberAccessReportViewV2: () =>
              new Promise(() => {
                /* Never resolves to show loading state */
              }),
            generateUserReportExportItemsV2: () => Promise.resolve([]),
          },
        },
      ],
    }),
  ],
};

export const EmptyState: Story = {
  decorators: [
    moduleMetadata({
      providers: [
        {
          provide: MemberAccessReportService,
          useValue: {
            generateMemberAccessReportViewV2: () => Promise.resolve([]),
            generateUserReportExportItemsV2: () => Promise.resolve([]),
          },
        },
      ],
    }),
  ],
};

export const WithManyMembers: Story = {
  decorators: [
    moduleMetadata({
      providers: [
        {
          provide: MemberAccessReportService,
          useValue: {
            generateMemberAccessReportViewV2: () => {
              const members = [...Array(50).keys()].map(createMockMember);
              return Promise.resolve(members);
            },
            generateUserReportExportItemsV2: () => Promise.resolve([]),
          },
        },
      ],
    }),
  ],
};
