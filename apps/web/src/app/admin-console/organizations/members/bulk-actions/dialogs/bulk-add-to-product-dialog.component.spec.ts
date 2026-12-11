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
  BulkAddToProductDialogComponent,
  BulkAddToProductParams,
} from "./bulk-add-to-product-dialog.component";

function member(n: number, type = OrganizationUserType.User): OrganizationUserView {
  return new OrganizationUserView({
    id: `member-${n}` as Guid,
    userId: `user-${n}` as UserId,
    email: `member${n}@example.com`,
    name: `Member ${n}`,
    type,
    revocationReason: RevocationReasonType.Unknown,
    status: OrganizationUserStatusType.Confirmed,
    permissions: new PermissionsApi(),
    avatarColor: "#175ddc",
  });
}

describe("BulkAddToProductDialogComponent", () => {
  let fixture: ComponentFixture<BulkAddToProductDialogComponent>;
  let dialogRef: MockProxy<DialogRef<boolean>>;

  async function setup(params: BulkAddToProductParams) {
    dialogRef = mock<DialogRef<boolean>>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string, ...args: unknown[]) =>
      args.length ? `${key}(${args.join(",")})` : key,
    );

    await TestBed.configureTestingModule({
      imports: [BulkAddToProductDialogComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: params },
        { provide: DialogRef, useValue: dialogRef },
        { provide: I18nService, useValue: i18nService },
      ],
    })
      .overrideComponent(BulkAddToProductDialogComponent, {
        set: {
          imports: [],
          template: `
            @for (row of members; track row.id) {
              <span data-testid="member-email">{{ row.email }}</span>
            }`,
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(BulkAddToProductDialogComponent);
    fixture.detectChanges();
  }

  it("lists every member", async () => {
    await setup({ product: "secretsManager", members: [member(1), member(2)] });

    const emails = fixture.debugElement
      .queryAll(By.css("[data-testid='member-email']"))
      .map((el) => el.nativeElement.textContent.trim());
    expect(emails).toEqual(["member1@example.com", "member2@example.com"]);
  });

  it.each(["secretsManager", "privilegedControls"] as const)(
    "names %s in the title and body with the member count",
    async (product) => {
      await setup({ product, members: [member(1), member(2)] });

      expect(fixture.componentInstance["title"]).toBe(`addMembersToProductTitle(2,${product})`);
      expect(fixture.componentInstance["description"]).toBe(
        `addMembersToProductDesc(2,${product})`,
      );
    },
  );

  it("uses the singular title and body for one member", async () => {
    await setup({ product: "secretsManager", members: [member(1)] });

    expect(fixture.componentInstance["title"]).toBe("addMemberToProductTitle(secretsManager)");
    expect(fixture.componentInstance["description"]).toBe("addMemberToProductDesc(secretsManager)");
  });

  it("closes with true on Add members and false on Cancel", async () => {
    await setup({ product: "privilegedControls", members: [member(1)] });

    await fixture.componentInstance["add"]();
    expect(dialogRef.close).toHaveBeenLastCalledWith(true);

    await fixture.componentInstance["cancel"]();
    expect(dialogRef.close).toHaveBeenLastCalledWith(false);
  });
});
