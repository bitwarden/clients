import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";

import { OrganizationUserType, RevocationReasonType } from "@bitwarden/common/admin-console/enums";
import { PermissionsApi } from "@bitwarden/common/admin-console/models/api/permissions.api";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Guid, UserId } from "@bitwarden/common/types/guid";
import { DIALOG_DATA, DialogRef } from "@bitwarden/components";
import { OrganizationUserStatusType } from "@bitwarden/sdk-internal";

import { OrganizationUserView } from "../../../core/views/organization-user.view";

import {
  BulkConfirmFingerprintDialogComponent,
  BulkConfirmFingerprintRow,
} from "./bulk-confirm-fingerprint-dialog.component";

function member(n: number): OrganizationUserView {
  return new OrganizationUserView({
    id: `member-${n}` as Guid,
    userId: `user-${n}` as UserId,
    email: `member${n}@example.com`,
    name: `Member ${n}`,
    type: OrganizationUserType.User,
    revocationReason: RevocationReasonType.Unknown,
    status: OrganizationUserStatusType.Accepted,
    permissions: new PermissionsApi(),
    avatarColor: "#175ddc",
  });
}

describe("BulkConfirmFingerprintDialogComponent", () => {
  let fixture: ComponentFixture<BulkConfirmFingerprintDialogComponent>;
  let dialogRef: MockProxy<DialogRef<boolean>>;

  async function setup(rows: BulkConfirmFingerprintRow[]) {
    dialogRef = mock<DialogRef<boolean>>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string, ...args: unknown[]) =>
      args.length ? `${key}(${args.join(",")})` : key,
    );

    await TestBed.configureTestingModule({
      imports: [BulkConfirmFingerprintDialogComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: { rows } },
        { provide: DialogRef, useValue: dialogRef },
        { provide: I18nService, useValue: i18nService },
      ],
    })
      .overrideComponent(BulkConfirmFingerprintDialogComponent, {
        set: {
          imports: [],
          template: `
            @for (row of rows; track row.member.id) {
              <span data-testid="fingerprint-phrase">{{ row.fingerprint }}</span>
            }`,
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(BulkConfirmFingerprintDialogComponent);
    fixture.detectChanges();
  }

  it("shows one fingerprint phrase per member", async () => {
    await setup([
      { member: member(1), fingerprint: "alpha-bravo" },
      { member: member(2), fingerprint: "charlie-delta" },
    ]);

    const phrases = fixture.debugElement
      .queryAll(By.css("[data-testid='fingerprint-phrase']"))
      .map((el) => el.nativeElement.textContent.trim());
    expect(phrases).toEqual(["alpha-bravo", "charlie-delta"]);
  });

  it("titles the dialog with the member count", async () => {
    await setup([
      { member: member(1), fingerprint: "a" },
      { member: member(2), fingerprint: "b" },
    ]);

    expect(fixture.componentInstance["title"]).toBe("confirmMembersTitle(2)");
  });

  it("uses the singular title for one member", async () => {
    await setup([{ member: member(1), fingerprint: "a" }]);

    expect(fixture.componentInstance["title"]).toBe("confirmMemberTitle");
  });

  it("closes with true on Confirm members and false on Cancel", async () => {
    await setup([{ member: member(1), fingerprint: "a" }]);

    await fixture.componentInstance["confirm"]();
    expect(dialogRef.close).toHaveBeenLastCalledWith(true);

    await fixture.componentInstance["cancel"]();
    expect(dialogRef.close).toHaveBeenLastCalledWith(false);
  });
});
