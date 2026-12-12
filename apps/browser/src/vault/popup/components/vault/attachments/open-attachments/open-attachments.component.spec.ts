import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { Router } from "@angular/router";
import { RouterTestingModule } from "@angular/router/testing";
import { BehaviorSubject, of } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import {
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { mockAccountInfoWith } from "@bitwarden/common/spec";
import { CipherId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { ToastService } from "@bitwarden/components";
import { CipherFormContainer } from "@bitwarden/vault";

import { OpenAttachmentsComponent } from "./open-attachments.component";

describe("OpenAttachmentsComponent", () => {
  let component: OpenAttachmentsComponent;
  let fixture: ComponentFixture<OpenAttachmentsComponent>;
  let router: Router;
  const showToast = jest.fn();
  const hasPremiumFromAnySource$ = new BehaviorSubject<boolean>(true);
  const premiumTrial$ = new BehaviorSubject<PremiumTrial | null>(null);
  const cipherView = {
    id: "5555-444-3333",
    type: CipherType.Login,
    name: "Test Login",
    login: {
      username: "username",
      password: "password",
    },
  } as CipherView;

  const org = {
    name: "Test Org",
    productTierType: ProductTierType.Enterprise,
  } as Organization;

  const mockCipherService = {
    cipherView$: jest.fn().mockReturnValue(of(cipherView)),
  };
  const organizations$ = jest.fn().mockReturnValue(of([org]));

  const mockUserId = Utils.newGuid() as UserId;
  const accountService = {
    activeAccount$: of({
      id: mockUserId,
      ...mockAccountInfoWith({
        email: "test@email.com",
        name: "Test User",
      }),
    }),
  };
  const formStatusChange$ = new BehaviorSubject<"enabled" | "disabled">("enabled");

  beforeEach(async () => {
    mockCipherService.cipherView$.mockClear();
    showToast.mockClear();
    organizations$.mockClear();
    hasPremiumFromAnySource$.next(true);
    premiumTrial$.next(null);
    formStatusChange$.next("enabled");

    await TestBed.configureTestingModule({
      imports: [OpenAttachmentsComponent, RouterTestingModule],
      providers: [
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: ConfigService, useValue: { getFeatureFlag$: () => of(false) } },
        {
          provide: BillingAccountProfileStateService,
          useValue: { hasPremiumFromAnySource$, premiumTrial$: () => premiumTrial$ },
        },
        {
          provide: CipherService,
          useValue: mockCipherService,
        },
        {
          provide: CipherFormContainer,
          useValue: { formStatusChange$ },
        },
        {
          provide: ToastService,
          useValue: { showToast },
        },
        {
          provide: OrganizationService,
          useValue: { organizations$ },
        },
        {
          provide: AccountService,
          useValue: accountService,
        },
        {
          provide: PremiumUpgradePromptService,
          useValue: {
            promptForPremium: jest.fn().mockResolvedValue(null),
          },
        },
      ],
    }).compileComponents();
  });

  beforeEach(async () => {
    fixture = TestBed.createComponent(OpenAttachmentsComponent);
    component = fixture.componentInstance;
    component.cipherId = "5555-444-3333" as CipherId;
    router = TestBed.inject(Router);
    jest.spyOn(router, "navigate").mockResolvedValue(true);
    fixture.detectChanges();
  });

  it("navigates to attachments route", async () => {
    component.canAccessAttachments = true;
    await component.ngOnInit();

    await component.openAttachments();

    expect(router.navigate).toHaveBeenCalledWith(["/attachments"], {
      queryParams: { cipherId: "5555-444-3333" },
    });
  });

  it("routes the user to the premium page when they cannot access premium features", async () => {
    const premiumUpgradeService = TestBed.inject(PremiumUpgradePromptService);
    hasPremiumFromAnySource$.next(false);

    await component.openAttachments();

    expect(premiumUpgradeService.promptForPremium).toHaveBeenCalled();
  });

  it("disables attachments when the edit form is disabled", () => {
    formStatusChange$.next("disabled");
    fixture.detectChanges();

    let button = fixture.debugElement.query(By.css("button"));

    expect(button.nativeElement.disabled).toBe(true);

    formStatusChange$.next("enabled");
    fixture.detectChanges();

    button = fixture.debugElement.query(By.css("button"));
    expect(button.nativeElement.disabled).toBe(false);
  });

  describe("reverse Premium trial", () => {
    const trial = (status: PremiumTrialStatus): PremiumTrial => ({
      endDate: new Date("2027-01-31T08:30:00.000Z"),
      status,
      daysRemaining: status === PremiumTrialStatus.Active ? 25 : 0,
      lengthDays: 30,
    });

    const tile = () =>
      fixture.debugElement.query(By.css('[data-testid="premium-trial-feature-tile"]'));

    it("marks Attachments as included during an active trial", () => {
      premiumTrial$.next(trial(PremiumTrialStatus.Active));
      fixture.detectChanges();

      expect(tile()).not.toBeNull();
      expect(tile().nativeElement.getAttribute("aria-label")).toBe("premiumTrialIncluded");
    });

    it.each([
      ["the user has no trial", null],
      ["the trial has ended", trial(PremiumTrialStatus.Ended)],
    ])("shows no trial tile when %s", (_label, current) => {
      premiumTrial$.next(current);
      fixture.detectChanges();

      expect(tile()).toBeNull();
    });
  });

  describe("Free Orgs", () => {
    beforeEach(() => {
      component.cipherIsAPartOfFreeOrg = false;
    });

    it("sets `cipherIsAPartOfFreeOrg` to false when the cipher is not a part of an organization", async () => {
      cipherView.organizationId = "";

      await component.ngOnInit();

      expect(component.cipherIsAPartOfFreeOrg).toBe(false);
    });

    it("sets `cipherIsAPartOfFreeOrg` to true when the cipher is a part of a free organization", async () => {
      cipherView.organizationId = "888-333-333";
      org.productTierType = ProductTierType.Free;
      org.id = cipherView.organizationId as OrganizationId;

      await component.ngOnInit();

      expect(component.cipherIsAPartOfFreeOrg).toBe(true);
    });

    it("sets `cipherIsAPartOfFreeOrg` to false when the organization is not free", async () => {
      cipherView.organizationId = "888-333-333";
      org.productTierType = ProductTierType.Families;
      org.id = cipherView.organizationId as OrganizationId;

      await component.ngOnInit();

      expect(component.cipherIsAPartOfFreeOrg).toBe(false);
    });

    it("shows toast when the cipher is a part of a free org", async () => {
      component.canAccessAttachments = true;
      component.cipherIsAPartOfFreeOrg = true;

      await component.openAttachments();

      expect(showToast).toHaveBeenCalledWith({
        variant: "error",
        title: null,
        message: "freeOrgsCannotUseAttachments",
      });
    });
  });
});
