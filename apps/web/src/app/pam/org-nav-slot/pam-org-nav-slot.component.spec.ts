import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { BehaviorSubject } from "rxjs";

import { OrganizationUserType } from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { buildTestOrganization } from "@bitwarden/common/spec";
import { I18nMockService, NavigationModule } from "@bitwarden/components";

import { PamOrgNavSlotComponent } from "./pam-org-nav-slot.component";

// Rotation defaults to the rules permission, which is the Owner/Admin case.
function org(
  canManageAccessRules: boolean,
  canAccessEventLogs = false,
  canManageRotation = canManageAccessRules,
  canAccessCoverage = false,
): Organization {
  return {
    usePam: true,
    canManageAccessRules,
    canAccessEventLogs,
    canManageRotation,
    canAccessCoverage,
    isProviderUser: false,
  } as Organization;
}

describe("PamOrgNavSlotComponent", () => {
  let fixture: ComponentFixture<PamOrgNavSlotComponent>;
  let pamEnabled$: BehaviorSubject<boolean>;
  let rotationEnabled$: BehaviorSubject<boolean>;
  let coverageEnabled$: BehaviorSubject<boolean>;
  let getFeatureFlag$: jest.Mock;

  beforeEach(async () => {
    pamEnabled$ = new BehaviorSubject<boolean>(true);
    // Off by default, as the flag ships.
    rotationEnabled$ = new BehaviorSubject<boolean>(false);
    coverageEnabled$ = new BehaviorSubject<boolean>(false);
    getFeatureFlag$ = jest.fn((flag: FeatureFlag) => {
      switch (flag) {
        case FeatureFlag.PamAccessConnector:
          return rotationEnabled$;
        case FeatureFlag.PamGovernanceCoverage:
          return coverageEnabled$;
        default:
          return pamEnabled$;
      }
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
            pamCoverageInsights: "Coverage insights",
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

  describe("coverage insights", () => {
    // An Owner/Admin, or a Custom member holding AccessReports, without any other PAM item.
    const reportsReader = () => org(false, false, false, true);

    it("follows the governance feature flag as it changes", () => {
      coverageEnabled$.next(false);
      fixture.componentRef.setInput("organization", reportsReader());
      fixture.detectChanges();
      expect(navGroup()).toBeNull();

      coverageEnabled$.next(true);
      fixture.detectChanges();
      expect(navItemRoutes()).toEqual(["pam/access-coverage"]);
    });

    it("hides Coverage insights when its flag is off", () => {
      coverageEnabled$.next(false);
      fixture.componentRef.setInput("organization", org(true, true, true, true));
      fixture.detectChanges();
      expect(navItemRoutes()).not.toContain("pam/access-coverage");
    });

    it("hides Coverage insights when the PAM flag is off, even with its own flag on", () => {
      pamEnabled$.next(false);
      coverageEnabled$.next(true);
      fixture.componentRef.setInput("organization", reportsReader());
      fixture.detectChanges();
      expect(navGroup()).toBeNull();
    });

    it("hides Coverage insights when the org cannot access coverage", () => {
      coverageEnabled$.next(true);
      fixture.componentRef.setInput("organization", org(true, false, false, false));
      fixture.detectChanges();
      expect(navItemRoutes()).toEqual(["pam/access-rules"]);
    });

    it("renders nothing for a member who can access coverage when its flag is off", () => {
      coverageEnabled$.next(false);
      fixture.componentRef.setInput("organization", reportsReader());
      fixture.detectChanges();
      expect(navGroup()).toBeNull();
    });

    it("shows the PAM group from Coverage insights alone", () => {
      coverageEnabled$.next(true);
      fixture.componentRef.setInput("organization", reportsReader());
      fixture.detectChanges();
      expect(navGroup()).not.toBeNull();
      expect(navItemRoutes()).toEqual(["pam/access-coverage"]);
    });

    it("lists Coverage insights first, ahead of the other PAM items", () => {
      coverageEnabled$.next(true);
      rotationEnabled$.next(true);
      fixture.componentRef.setInput("organization", org(true, true, true, true));
      fixture.detectChanges();
      expect(navItemRoutes()).toEqual([
        "pam/access-coverage",
        "pam/access-rules",
        "pam/audit",
        "pam/rotation",
      ]);
    });

    // Real organizations, so these exercise `canAccessCoverage` rather than a stubbed answer.
    describe("by membership", () => {
      const member = (overrides: Parameters<typeof buildTestOrganization>[0]) =>
        buildTestOrganization({ enabled: true, usePam: true, ...overrides });

      beforeEach(() => coverageEnabled$.next(true));

      it("shows Coverage insights to an admin", () => {
        fixture.componentRef.setInput("organization", member({ type: OrganizationUserType.Admin }));
        fixture.detectChanges();
        expect(navItemRoutes()).toContain("pam/access-coverage");
      });

      it("shows Coverage insights to a custom member holding AccessReports", () => {
        fixture.componentRef.setInput(
          "organization",
          member({ type: OrganizationUserType.Custom, permissions: { accessReports: true } }),
        );
        fixture.detectChanges();
        expect(navItemRoutes()).toEqual(["pam/access-coverage"]);
      });

      it("hides Coverage insights from a custom member without AccessReports", () => {
        fixture.componentRef.setInput(
          "organization",
          member({ type: OrganizationUserType.Custom, permissions: { manageAccessRules: true } }),
        );
        fixture.detectChanges();
        expect(navItemRoutes()).toEqual(["pam/access-rules"]);
      });

      it("hides Coverage insights from a provider user, whom isAdmin counts as an Owner", () => {
        fixture.componentRef.setInput(
          "organization",
          member({ type: OrganizationUserType.Owner, isProviderUser: true }),
        );
        fixture.detectChanges();
        expect(navItemRoutes()).not.toContain("pam/access-coverage");
      });

      it("hides Coverage insights in an organization without PAM", () => {
        fixture.componentRef.setInput(
          "organization",
          member({ type: OrganizationUserType.Admin, usePam: false }),
        );
        fixture.detectChanges();
        expect(navGroup()).toBeNull();
      });
    });
  });
});
