import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { AccountDeletionDialogService } from "@bitwarden/angular/auth/account-deletion";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";

import { DeauthorizeSessionsDialogComponent } from "./deauthorize-sessions-dialog.component";
import { PurgeVaultDialogComponent } from "./purge-vault-dialog.component";
import { SettingsSecurityAndDangerDangerZoneComponent } from "./settings-security-and-danger-danger-zone.component";

describe("SettingsSecurityAndDangerDangerZoneComponent", () => {
  const userId = "user-id" as UserId;

  let fixture: ComponentFixture<SettingsSecurityAndDangerDangerZoneComponent>;
  let component: SettingsSecurityAndDangerDangerZoneComponent;

  let organizations$: BehaviorSubject<Organization[]>;
  let organizationService: MockProxy<OrganizationService>;
  let dialogService: MockProxy<DialogService>;
  let accountDeletionDialogService: MockProxy<AccountDeletionDialogService>;

  function org(userIsClaimedByOrganization: boolean): Organization {
    return { userIsClaimedByOrganization } as Organization;
  }

  function row(id: string) {
    return fixture.debugElement.query(By.css(`#settings-row-${id}`));
  }

  function click(buttonId: string) {
    fixture.debugElement.query(By.css(`#${buttonId}`)).nativeElement.click();
  }

  beforeEach(async () => {
    organizations$ = new BehaviorSubject<Organization[]>([]);
    organizationService = mock<OrganizationService>();
    organizationService.organizations$.mockReturnValue(organizations$);
    dialogService = mock<DialogService>();
    accountDeletionDialogService = mock<AccountDeletionDialogService>();

    await TestBed.configureTestingModule({
      imports: [SettingsSecurityAndDangerDangerZoneComponent],
      providers: [
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: OrganizationService, useValue: organizationService },
        { provide: DialogService, useValue: dialogService },
        { provide: AccountDeletionDialogService, useValue: accountDeletionDialogService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsSecurityAndDangerDangerZoneComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("renders a labelled group with an h3 header", () => {
    const group = fixture.debugElement.query(By.css("[role=group]"));
    const header = fixture.debugElement.query(By.css("h3"));

    expect(group.attributes["aria-labelledby"]).toBe("settings-danger-zone-header");
    expect(header.attributes["id"]).toBe("settings-danger-zone-header");
    expect(component.available()).toBe(true);
  });

  it("shows every row for an account not claimed by an organization", () => {
    organizations$.next([org(false)]);
    fixture.detectChanges();

    expect(row("deauthorizeSessions")).not.toBeNull();
    expect(row("purgeVault")).not.toBeNull();
    expect(row("deleteAccount")).not.toBeNull();
  });

  it("hides purge vault and delete account for an account claimed by an organization", () => {
    organizations$.next([org(false), org(true)]);
    fixture.detectChanges();

    expect(row("deauthorizeSessions")).not.toBeNull();
    expect(row("purgeVault")).toBeNull();
    expect(row("deleteAccount")).toBeNull();
  });

  it("opens the deauthorize sessions verification dialog", () => {
    click("settings-danger-zone_button_deauthorize-sessions");

    expect(dialogService.open).toHaveBeenCalledWith(DeauthorizeSessionsDialogComponent);
  });

  it("opens the purge vault verification dialog", () => {
    click("settings-danger-zone_button_purge-vault");

    expect(dialogService.open).toHaveBeenCalledWith(PurgeVaultDialogComponent);
  });

  it("starts the shared delete account flow", async () => {
    accountDeletionDialogService.openDeleteAccountFlow.mockResolvedValue();

    click("settings-danger-zone_button_delete-account");
    await fixture.whenStable();

    expect(accountDeletionDialogService.openDeleteAccountFlow).toHaveBeenCalled();
  });
});
