import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { OrganizationUserStatusType } from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DefaultItemOwnerSettingsComponent } from "@bitwarden/vault";

import { VaultSettingsComponent } from "./vault-settings.component";

@Component({
  selector: "vault-default-item-owner-settings",
  template: "<div data-testid='default-item-owner-settings'></div>",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockDefaultItemOwnerSettingsComponent {}

describe("Web VaultSettingsComponent", () => {
  let fixture: ComponentFixture<VaultSettingsComponent>;
  let orgs$: BehaviorSubject<Organization[]>;

  beforeEach(async () => {
    orgs$ = new BehaviorSubject<Organization[]>([]);
    const organizationService = mock<OrganizationService>();
    organizationService.organizations$.mockReturnValue(orgs$);

    await TestBed.configureTestingModule({
      imports: [VaultSettingsComponent],
      providers: [
        provideRouter([]),
        {
          provide: AccountService,
          useValue: mockAccountServiceWith("user-1" as UserId, {
            email: "user@example.com",
            name: "Test User",
          }),
        },
        { provide: OrganizationService, useValue: organizationService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    })
      .overrideComponent(VaultSettingsComponent, {
        remove: { imports: [DefaultItemOwnerSettingsComponent] },
        add: { imports: [MockDefaultItemOwnerSettingsComponent] },
      })
      .compileComponents();

    fixture = TestBed.createComponent(VaultSettingsComponent);
  });

  it("shows fallback message when user has no confirmed enabled organizations", () => {
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector("[data-testid='default-item-owner-settings']"),
    ).toBeNull();
    expect(fixture.nativeElement.textContent).toContain("settingsVaultNoOrganizations");
  });

  it("shows fallback message when organizations are disabled, unconfirmed, or non-member", () => {
    orgs$.next([
      {
        id: "org-disabled",
        name: "Disabled",
        isMember: true,
        enabled: false,
        status: OrganizationUserStatusType.Confirmed,
      } as Organization,
      {
        id: "org-invited",
        name: "Invited",
        isMember: true,
        enabled: true,
        status: OrganizationUserStatusType.Invited,
      } as Organization,
      {
        id: "org-non-member",
        name: "Non-member",
        isMember: false,
        enabled: true,
        status: OrganizationUserStatusType.Confirmed,
      } as Organization,
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector("[data-testid='default-item-owner-settings']"),
    ).toBeNull();
    expect(fixture.nativeElement.textContent).toContain("settingsVaultNoOrganizations");
  });

  it("renders default item owner settings when user belongs to a confirmed enabled organization", () => {
    orgs$.next([
      {
        id: "org-1",
        name: "Family",
        isMember: true,
        enabled: true,
        status: OrganizationUserStatusType.Confirmed,
      } as Organization,
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector("[data-testid='default-item-owner-settings']"),
    ).not.toBeNull();
  });
});
