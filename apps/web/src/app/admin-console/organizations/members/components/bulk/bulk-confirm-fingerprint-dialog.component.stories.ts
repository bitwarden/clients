import { importProvidersFrom } from "@angular/core";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";

import { OrganizationUserType, RevocationReasonType } from "@bitwarden/common/admin-console/enums";
import { PermissionsApi } from "@bitwarden/common/admin-console/models/api/permissions.api";
import { Guid, UserId } from "@bitwarden/common/types/guid";
import { DIALOG_DATA, DialogRef } from "@bitwarden/components";
import { OrganizationUserStatusType } from "@bitwarden/sdk-internal";

import { PreloadedEnglishI18nModule } from "../../../../../core/tests";
import { OrganizationUserView } from "../../../core/views/organization-user.view";

import {
  BulkConfirmFingerprintDialogComponent,
  BulkConfirmFingerprintRow,
} from "./bulk-confirm-fingerprint-dialog.component";

function member(n: number, name: string, email: string): OrganizationUserView {
  return new OrganizationUserView({
    id: `member-${n}` as Guid,
    userId: `user-${n}` as UserId,
    email,
    name,
    type: OrganizationUserType.User,
    revocationReason: RevocationReasonType.Unknown,
    status: OrganizationUserStatusType.Accepted,
    permissions: new PermissionsApi(),
    avatarColor: "#175ddc",
  });
}

const rows: BulkConfirmFingerprintRow[] = [
  {
    member: member(1, "Alice Smith", "alice@example.com"),
    fingerprint: "unbutton-tremble-outlet-shelving-dragonfly",
  },
  {
    member: member(2, "", "bob@example.com"),
    fingerprint: "pacifier-armband-spearman-clench-geology",
  },
  {
    member: member(3, "Carol Jones", "carol@example.com"),
    fingerprint: "reburial-mortality-turbojet-scuttle-gravity",
  },
];

const withRows = (dialogRows: BulkConfirmFingerprintRow[]) => ({
  moduleMetadata: {
    providers: [{ provide: DIALOG_DATA, useValue: { rows: dialogRows } }],
  },
  template: `<member-bulk-confirm-fingerprint-dialog></member-bulk-confirm-fingerprint-dialog>`,
});

export default {
  title: "Admin Console/Organizations/Members/Bulk Actions/Bulk Confirm Fingerprint Dialog",
  component: BulkConfirmFingerprintDialogComponent,
  decorators: [
    moduleMetadata({
      imports: [BulkConfirmFingerprintDialogComponent],
      providers: [{ provide: DialogRef, useValue: { close: () => {} } }],
    }),
    applicationConfig({
      providers: [importProvidersFrom(PreloadedEnglishI18nModule)],
    }),
  ],
} as Meta;

type Story = StoryObj<BulkConfirmFingerprintDialogComponent>;

export const SeveralMembers: Story = {
  name: "Several members",
  render: () => withRows(rows),
};

export const OneMember: Story = {
  name: "One member",
  render: () => withRows(rows.slice(0, 1)),
};
