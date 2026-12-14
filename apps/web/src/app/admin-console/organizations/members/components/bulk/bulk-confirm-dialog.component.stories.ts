import { importProvidersFrom } from "@angular/core";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { of } from "rxjs";

import { OrganizationUserStatusType } from "@bitwarden/common/admin-console/enums";
import { PermissionsApi } from "@bitwarden/common/admin-console/models/api/permissions.api";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { DIALOG_DATA } from "@bitwarden/components";

import { PreloadedEnglishI18nModule } from "../../../../../core/tests";
import { MemberActionsService } from "../../services/member-actions/member-actions.service";
import { ConfirmKey } from "../../services/member-actions/member-actions.types";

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

const confirmKey = (id: string, fingerprint: string) =>
  ({ id, fingerprint, memberFingerprint: {} }) as ConfirmKey;

const mockMemberActionsService = {
  getConfirmKeys: () =>
    of({
      withKey: [
        confirmKey("user-1", "apple-mango-orange-lemon-grape"),
        confirmKey("user-2", "pear-plum-cherry-melon-kiwi"),
      ],
      withoutKey: [],
    }),
  bulkConfirm: () => of({ successful: [{ id: "user-1" }, { id: "user-2" }], failed: [] }),
};

export default {
  title: "Admin Console/Organizations/Members/Bulk Actions/Bulk Confirm Dialog",
  component: BulkConfirmDialogComponent,
  decorators: [
    moduleMetadata({
      imports: [BulkConfirmDialogComponent],
      providers: [{ provide: MemberActionsService, useValue: mockMemberActionsService }],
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
