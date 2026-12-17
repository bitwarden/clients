import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { BehaviorSubject } from "rxjs";

import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { I18nMockService, NavigationModule } from "@bitwarden/components";

import { PamOrgNavSlotComponent } from "./pam-org-nav-slot.component";

// Rotation defaults to the rules permission, which is the Owner/Admin case.
function org(
  canManageAccessRules: boolean,
  canAccessEventLogs = false,
  canManageRotation = canManageAccessRules,
): Organization {
  return {
    usePam: true,
    canManageAccessRules,
    canAccessEventLogs,
    canManageRotation,
    isProviderUser: false,
  } as Organization;
}

describe("PamOrgNavSlotComponent", () => {
  let fixture: ComponentFixture<PamOrgNavSlotComponent>;
  let pamEnabled$: BehaviorSubject<boolean>;
  let rotationEnabled$: BehaviorSubject<boolean>;
  let accessCoverageEnabled$: BehaviorSubject<boolean>;
  let getFeatureFlag$: jest.Mock;

  beforeEach(async () => {
    pamEnabled$ = new BehaviorSubject<boolean>(true);
    // Off by default, as the flag ships.
    rotationEnabled$ = new BehaviorSubject<boolean>(false);
    accessCoverageEnabled$ = new BehaviorSubject<boolean>(false);
    getFeatureFlag$ = jest.fn((flag: FeatureFlag) => {
      if (flag === FeatureFlag.PamGovernance) {
        return accessCoverageEnabled$;
      }
      return flag === FeatureFlag.PamAccessConnector ? rotationEnabled$ : pamEnabled$;
    });

    await TestBed.configureTestingModule({
      imports: [PamOrgNavSlotComponent],
      providers: [
        { provide: ConfigService, useValue: { getFeatureFlag$ } },
        {
          provide: I18nService,
          useValue: new I18nMockService({
            privilegedControls: "Privileged Controls",
            pamAccessRules: "Access rules",
            pamAuditLog: "Audit log",
            pamRotation: "Rotation",
            pamGovernanceAccessCoverage: "Coverage",
          }),
        },
      ],
    })
      // Stub the nav components so the test covers this component's gating, not their rendering.
      .overrideComponent(PamOrgNavSlotComponent, {
        remove: { imports: [NavigationModule] },
        add: { schemas: [NO_ERRORS_SCHEMA] },
      })
      .compileComponents();

    fixture = TestBed.createComponent(PamOrgNavSlotComponent);
    fixture.componentRef.setInput("organization", org(true));
  });

  const navGroup = () => fixture.debugElement.query(By.css("bit-nav-group"));
  const navItemRoutes = () =>
    fixture.debugElement
      .queryAll(By.css("bit-nav-item"))
      .map((item) => item.attributes["route"] ?? item.properties["route"]);

  it("gates on the PAM feature flag", () => {
    fixture.detectChanges();
    expect(getFeatureFlag$).toHaveBeenCalledWith(FeatureFlag.Pam);
  });

  it("renders the PAM nav group when the flag is on and the org can manage access rules", () => {
    fixture.detectChanges();
    expect(navGroup()).not.toBeNull();
  });

  it("renders nothing when the flag is off", () => {
    pamEnabled$.next(false);
    fixture.detectChanges();
    expect(navGroup()).toBeNull();
  });

  it("renders nothing when the org has neither PAM permission", () => {
    fixture.componentRef.setInput("organization", org(false));
    fixture.detectChanges();
    expect(navGroup()).toBeNull();
  });

  it("renders nothing for an org without PAM, even when the member can read event logs", () => {
    fixture.componentRef.setInput("organization", { ...org(false, true), usePam: false });
    fixture.detectChanges();
    expect(navGroup()).toBeNull();
  });

  it("generates no box of its own, so rendering nothing takes up no space", () => {
    pamEnabled$.next(false);
    fixture.detectChanges();

    expect(navGroup()).toBeNull();
    expect(fixture.debugElement.nativeElement.classList).toContain("tw-contents");
  });

  it("shows only Access rules when the org cannot read event logs", () => {
    fixture.componentRef.setInput("organization", org(true, false));
    fixture.detectChanges();
    expect(navItemRoutes()).toEqual(["pam/access-rules"]);
  });

  it("shows only Audit log when the org cannot manage access rules", () => {
    fixture.componentRef.setInput("organization", org(false, true));
    fixture.detectChanges();
    expect(navGroup()).not.toBeNull();
    expect(navItemRoutes()).toEqual(["pam/audit"]);
  });

  it("renders nothing for a provider user who can read event logs, since the audit log refuses providers", () => {
    fixture.componentRef.setInput("organization", { ...org(false, true), isProviderUser: true });
    fixture.detectChanges();
    expect(navGroup()).toBeNull();
  });

  it("shows both items when the org has both permissions", () => {
    fixture.componentRef.setInput("organization", org(true, true));
    fixture.detectChanges();
    expect(navItemRoutes()).toEqual(["pam/access-rules", "pam/audit"]);
  });

  describe("rotation", () => {
    it("gates on the rotation feature flag", () => {
      fixture.detectChanges();
      expect(getFeatureFlag$).toHaveBeenCalledWith(FeatureFlag.PamAccessConnector);
    });

    it("shows Rotation when its flag is on and the org can manage rotation", () => {
      rotationEnabled$.next(true);
      fixture.componentRef.setInput("organization", org(true, true));
      fixture.detectChanges();
      expect(navItemRoutes()).toEqual(["pam/access-rules", "pam/audit", "pam/rotation"]);
    });

    it("hides Rotation when its flag is off", () => {
      rotationEnabled$.next(false);
      fixture.componentRef.setInput("organization", org(true, true));
      fixture.detectChanges();
      expect(navItemRoutes()).not.toContain("pam/rotation");
    });

    it("hides Rotation when the org cannot manage rotation", () => {
      rotationEnabled$.next(true);
      fixture.componentRef.setInput("organization", org(false, true));
      fixture.detectChanges();
      expect(navItemRoutes()).toEqual(["pam/audit"]);
    });

    // A Custom user with ManageAccessRules authors rules but cannot manage connectors, so
    // Rotation would 403.
    it("hides Rotation from an org that can author rules but not manage rotation", () => {
      rotationEnabled$.next(true);
      fixture.componentRef.setInput("organization", org(true, false, false));
      fixture.detectChanges();
      expect(navItemRoutes()).toEqual(["pam/access-rules"]);
    });

    it("hides Rotation when the PAM flag is off, even with its own flag on", () => {
      pamEnabled$.next(false);
      rotationEnabled$.next(true);
      fixture.detectChanges();
      expect(navGroup()).toBeNull();
    });
  });

  describe("coverage", () => {
    const reportsOrg = (overrides: Partial<Organization> = {}) =>
      ({
        ...org(false),
        canAccessReports: true,
        isProviderUser: false,
        ...overrides,
      }) as Organization;

    beforeEach(() => {
      accessCoverageEnabled$.next(true);
    });

    it("gates on the coverage feature flag", () => {
      fixture.detectChanges();
      expect(getFeatureFlag$).toHaveBeenCalledWith(FeatureFlag.PamGovernance);
    });

    it("shows Coverage first for an admin", () => {
      fixture.componentRef.setInput("organization", reportsOrg({ canManageAccessRules: true }));
      fixture.detectChanges();
      expect(navItemRoutes()[0]).toBe("pam/access-coverage");
    });

    it("shows Coverage for a custom user with only the reports permission", () => {
      fixture.componentRef.setInput("organization", reportsOrg());
      fixture.detectChanges();
      expect(navGroup()).not.toBeNull();
      expect(navItemRoutes()).toEqual(["pam/access-coverage"]);
    });

    it("hides Coverage when its flag is off", () => {
      accessCoverageEnabled$.next(false);
      fixture.componentRef.setInput("organization", reportsOrg());
      fixture.detectChanges();
      expect(navGroup()).toBeNull();
    });

    it("hides Coverage without usePam", () => {
      fixture.componentRef.setInput("organization", reportsOrg({ usePam: false }));
      fixture.detectChanges();
      expect(navGroup()).toBeNull();
    });

    it("hides Coverage from a provider user", () => {
      fixture.componentRef.setInput("organization", reportsOrg({ isProviderUser: true }));
      fixture.detectChanges();
      expect(navGroup()).toBeNull();
    });

    it("hides Coverage without the reports permission", () => {
      fixture.componentRef.setInput("organization", reportsOrg({ canAccessReports: false }));
      fixture.detectChanges();
      expect(navGroup()).toBeNull();
    });
  });
});
