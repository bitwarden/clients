import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { ClientType } from "@bitwarden/client-type";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import { PersonalSubscriptionPricingTierIds } from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { DialogRef } from "@bitwarden/components";

import {
  PremiumTrialEndedDialogComponent,
  PremiumTrialEndedResult,
} from "./premium-trial-ended-dialog.component";
import {
  PremiumTrialHubFeatures,
  PremiumTrialTopFeature,
  PremiumTrialTopFeatures,
} from "./premium-trial-hub-features";

describe("PremiumTrialEndedDialogComponent", () => {
  let fixture: ComponentFixture<PremiumTrialEndedDialogComponent>;
  let dialogRef: MockProxy<DialogRef<PremiumTrialEndedResult>>;
  let premiumUpgradePromptService: MockProxy<PremiumUpgradePromptService>;
  let ciphers$: BehaviorSubject<CipherView[]>;
  let topFeatures$: BehaviorSubject<PremiumTrialTopFeature[]>;

  let clientType: ClientType;

  const byTestId = (id: string) => fixture.debugElement.query(By.css(`[data-testid="${id}"]`));
  const text = (id: string) => byTestId(id).nativeElement.textContent.replace(/\s+/g, " ").trim();

  const login = (totp: string | null, deleted = false) =>
    ({
      type: CipherType.Login,
      isDeleted: deleted,
      login: { totp },
    }) as unknown as CipherView;

  beforeEach(async () => {
    clientType = ClientType.Browser;
    dialogRef = mock<DialogRef<PremiumTrialEndedResult>>();
    premiumUpgradePromptService = mock<PremiumUpgradePromptService>();
    ciphers$ = new BehaviorSubject<CipherView[]>([]);
    topFeatures$ = new BehaviorSubject<PremiumTrialTopFeature[]>([
      PremiumTrialTopFeatures.health(["/health"]),
      PremiumTrialTopFeatures.shareViaLink(["/vault"]),
      PremiumTrialTopFeatures.sendFiles(["/send"]),
    ]);
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key, ...args) =>
      [key, ...args.filter((a) => a != null && a !== "")].join(":"),
    );

    await TestBed.configureTestingModule({
      imports: [PremiumTrialEndedDialogComponent],
      providers: [
        // The simple dialog fades in.
        provideNoopAnimations(),
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
        {
          provide: SubscriptionPricingServiceAbstraction,
          useValue: {
            getPersonalSubscriptionPricingTiers$: () =>
              of([
                {
                  id: PersonalSubscriptionPricingTierIds.Premium,
                  passwordManager: { annualPrice: 19.8 },
                },
              ]),
          },
        },
        {
          provide: PlatformUtilsService,
          useValue: { isSafari: () => false, getClientType: () => clientType },
        },
        { provide: CipherService, useValue: { cipherViews$: () => ciphers$ } },
        { provide: DialogRef, useValue: dialogRef },
        { provide: I18nService, useValue: i18nService },
        // Provided by the host app's root injector in production.
        { provide: PremiumTrialHubFeatures, useValue: { topFeatures$: () => topFeatures$ } },
        { provide: PremiumUpgradePromptService, useValue: premiumUpgradePromptService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PremiumTrialEndedDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it.each([ClientType.Browser, ClientType.Desktop])(
    "marks the upgrade button as leaving the app on %s, where checkout is external",
    async (type) => {
      clientType = type;
      fixture = TestBed.createComponent(PremiumTrialEndedDialogComponent);
      fixture.detectChanges();
      await fixture.whenStable();

      expect(
        byTestId("premium-trial-ended-keep-premium").nativeElement.querySelector(
          ".bwi-external-link",
        ),
      ).not.toBeNull();
    },
  );

  it("does not mark the upgrade button on web, where the upgrade opens in the app", async () => {
    clientType = ClientType.Web;
    fixture = TestBed.createComponent(PremiumTrialEndedDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(
      byTestId("premium-trial-ended-keep-premium").nativeElement.querySelector(
        ".bwi-external-link",
      ),
    ).toBeNull();
  });

  it("lists the premium features the user loses access to", () => {
    expect(text("premium-trial-ended-lost-features")).toBe(
      "premiumTrialHealthReports premiumTrialShareViaLink premiumTrialSendFiles " +
        "premiumTrialVerificationCodes premiumTrialFileAttachments premiumTrialArchive",
    );
  });

  it("leaves out a top feature this client does not offer", () => {
    topFeatures$.next([PremiumTrialTopFeatures.shareViaLink(["/vault"])]);
    fixture.detectChanges();

    expect(text("premium-trial-ended-lost-features")).not.toContain("premiumTrialHealthReports");
  });

  it("quotes the monthly price on the upgrade button", () => {
    expect(text("premium-trial-ended-keep-premium")).toBe("premiumTrialKeepPremiumPerMonth:$1.65");
  });

  describe("verification codes warning", () => {
    it("is not shown to a user with no verification codes saved", () => {
      ciphers$.next([login(null)]);
      fixture.detectChanges();

      expect(byTestId("premium-trial-ended-totp-warning")).toBeNull();
    });

    it("counts the logins that have a verification code, ignoring deleted ones", () => {
      ciphers$.next([login("a"), login("b"), login("c"), login(null), login("d", true)]);
      fixture.detectChanges();

      expect(text("premium-trial-ended-totp-warning")).toBe("premiumTrialEndedTotpWarning:3");
    });

    it("is orange with the warning icon", () => {
      ciphers$.next([login("a")]);
      fixture.detectChanges();

      const warning = byTestId("premium-trial-ended-totp-warning").nativeElement as HTMLElement;
      expect(warning.classList).toContain("tw-text-fg-warning");
      expect(warning.querySelector(".bwi-exclamation-triangle")).not.toBeNull();
      expect(warning.querySelector(".bwi-error")).toBeNull();
    });

    it("uses the singular wording for one login", () => {
      ciphers$.next([login("a")]);
      fixture.detectChanges();

      expect(text("premium-trial-ended-totp-warning")).toBe("premiumTrialEndedTotpWarningOne");
    });

    it("leaves out logins whose organization still provides verification codes", () => {
      const orgLogin = { ...login("a"), organizationUseTotp: true } as unknown as CipherView;
      ciphers$.next([orgLogin, login("b")]);
      fixture.detectChanges();

      expect(text("premium-trial-ended-totp-warning")).toBe("premiumTrialEndedTotpWarningOne");
    });
  });

  it("closes with the keep premium choice and opens the upgrade prompt", async () => {
    byTestId("premium-trial-ended-keep-premium").nativeElement.click();
    await fixture.whenStable();

    expect(dialogRef.close).toHaveBeenCalledWith(PremiumTrialEndedResult.KeepPremium);
    expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalled();
  });

  it("closes with the Free plan choice and does not open the upgrade prompt", async () => {
    byTestId("premium-trial-ended-downgrade").nativeElement.click();
    await fixture.whenStable();

    expect(dialogRef.close).toHaveBeenCalledWith(PremiumTrialEndedResult.DowngradeToFree);
    expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
  });
});
