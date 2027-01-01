import { importProvidersFrom } from "@angular/core";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { of } from "rxjs";

import {
  OrganizationUserApiService,
  OrganizationUserService,
} from "@bitwarden/admin-console/common";
import { OrganizationUserStatusType } from "@bitwarden/common/admin-console/enums";
import { PermissionsApi } from "@bitwarden/common/admin-console/models/api/permissions.api";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { SdkLoadService } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { DIALOG_DATA } from "@bitwarden/components";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService } from "@bitwarden/legacy-crypto";
import { Fingerprint, PureCrypto } from "@bitwarden/sdk-internal";

import { PreloadedEnglishI18nModule } from "../../../../../core/tests";

import { BulkConfirmDialogComponent } from "./bulk-confirm-dialog.component";
import { BulkUserDetails } from "./bulk-status.component";

const mockOrg = {
  id: "org-1" as OrganizationId,
  name: "Acme Corp",
  permissions: new PermissionsApi(),
} as Organization;

const mockUsers: BulkUserDetails[] = [
  {
    id: "user-1",
    name: "Alice Smith",
    email: "alice@example.com",
    status: OrganizationUserStatusType.Accepted,
    hasMasterPassword: true,
  },
  {
    id: "user-2",
    name: "Carol Jones",
    email: "carol@example.com",
    status: OrganizationUserStatusType.Accepted,
    hasMasterPassword: true,
  },
];

const invitedUser: BulkUserDetails = {
  id: "user-3",
  name: "",
  email: "bob@example.com",
  status: OrganizationUserStatusType.Invited,
  hasMasterPassword: false,
};

const mockAccountService = {
  activeAccount$: of({ id: "user-1" as UserId, email: "alice@example.com" }),
};

const mockKeyService = {
  orgKeys$: () => of({ "org-1": {} }),
};

/** Returns a `beforeEach` that makes the SDK report `apple-mango-orange-lemon-grape` as every fingerprint. Storybook does not load the SDK. */
function stubFingerprint() {
  return () => {
    const ready = Object.getOwnPropertyDescriptor(SdkLoadService, "Ready")!;
    const calculate = PureCrypto.calculate_fingerprint;
    Object.defineProperty(SdkLoadService, "Ready", {
      value: Promise.resolve(),
      configurable: true,
    });
    PureCrypto.calculate_fingerprint = () => "apple-mango-orange-lemon-grape" as Fingerprint;

    return () => {
      Object.defineProperty(SdkLoadService, "Ready", ready);
      PureCrypto.calculate_fingerprint = calculate;
    };
  };
}

const mockEncryptService = {
  encapsulateKeyUnsigned: () => Promise.resolve({ encryptedString: "2.encrypted-key-data==" }),
};

const mockOrganizationUserApiService = {
  postOrganizationUsersPublicKey: () =>
    Promise.resolve({
      data: [
        { id: "user-1", userId: "user-1", key: btoa("fake-public-key-1") },
        { id: "user-2", userId: "user-2", key: btoa("fake-public-key-2") },
      ],
    }),
};

const mockOrganizationUserService = {
  bulkConfirmUsers: () =>
    of({
      data: [
        { id: "user-1", error: "" },
        { id: "user-2", error: "" },
      ],
    }),
};

export default {
  title: "Admin Console/Organizations/Members/Bulk Actions/Bulk Confirm Dialog",
  component: BulkConfirmDialogComponent,
  beforeEach: stubFingerprint(),
  decorators: [
    moduleMetadata({
      imports: [BulkConfirmDialogComponent],
      providers: [
        { provide: AccountService, useValue: mockAccountService },
        { provide: KeyService, useValue: mockKeyService },
        { provide: EncryptService, useValue: mockEncryptService },
        { provide: OrganizationUserApiService, useValue: mockOrganizationUserApiService },
        { provide: OrganizationUserService, useValue: mockOrganizationUserService },
      ],
    }),
    applicationConfig({
      providers: [importProvidersFrom(PreloadedEnglishI18nModule)],
    }),
  ],
} as Meta;

type Story = StoryObj<BulkConfirmDialogComponent>;

export const WithFingerprints: Story = {
  name: "With fingerprints",
  render: () => ({
    moduleMetadata: {
      providers: [
        {
          provide: DIALOG_DATA,
          useValue: {
            organization: mockOrg,
            users: mockUsers,
          },
        },
      ],
    },
    template: `<member-bulk-comfirm-dialog></member-bulk-comfirm-dialog>`,
  }),
};

/**
 * When there are no accepted users, the dialog shows the "no applicable users" callout right away.
 */
export const NoAcceptedUsers: Story = {
  name: "No accepted users",
  render: () => ({
    moduleMetadata: {
      providers: [
        {
          provide: DIALOG_DATA,
          useValue: {
            organization: mockOrg,
            users: [invitedUser],
          },
        },
      ],
    },
    template: `<member-bulk-comfirm-dialog></member-bulk-comfirm-dialog>`,
  }),
};
