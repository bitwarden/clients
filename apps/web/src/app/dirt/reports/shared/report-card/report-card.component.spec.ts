import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { I18nMockService } from "@bitwarden/components";

import { WebPremiumUpgradeNudgeService } from "../../../../billing/services/web-premium-upgrade-nudge.service";
import { ReportVariant } from "../models/report-variant";
import { ReportsSharedModule } from "../reports-shared.module";

import { ReportCardComponent } from "./report-card.component";

describe("ReportCardComponent", () => {
  let fixture: ComponentFixture<ReportCardComponent>;
  let flag$: BehaviorSubject<boolean>;
  let webPremiumUpgradeNudgeService: MockProxy<WebPremiumUpgradeNudgeService>;

  const links = () =>
    [...fixture.nativeElement.querySelectorAll("a")].map((a: HTMLAnchorElement) => ({
      href: a.getAttribute("href"),
      text: a.textContent.replace(/\s+/g, " ").trim(),
    }));

  async function render(variant: ReportVariant, featureBasedUpgradePaths: boolean) {
    fixture.componentInstance.title = "Weak passwords";
    fixture.componentInstance.description = "Description";
    fixture.componentInstance.route = "/reports/weak-passwords-report";
    fixture.componentInstance.variant = variant;
    flag$.next(featureBasedUpgradePaths);
    fixture.componentRef.setInput("layout", featureBasedUpgradePaths ? "personal" : "organization");
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    flag$ = new BehaviorSubject(false);
    webPremiumUpgradeNudgeService = mock<WebPremiumUpgradeNudgeService>();
    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(flag$);
    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(false));

    await TestBed.configureTestingModule({
      imports: [ReportsSharedModule],
      providers: [
        provideRouter([]),
        {
          provide: I18nService,
          useValue: new I18nMockService({
            upgradeNow: "Upgrade now",
            reportsRunReport: "Run report",
            premium: "Premium",
            upgrade: "Upgrade",
          }),
        },
        { provide: ConfigService, useValue: configService },
        {
          provide: AccountService,
          useValue: { activeAccount$: of({ id: "user-id" as UserId } as Account) },
        },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        { provide: PremiumUpgradePromptService, useValue: mock<PremiumUpgradePromptService>() },
        { provide: WebPremiumUpgradeNudgeService, useValue: webPremiumUpgradeNudgeService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ReportCardComponent);
  });

  it("renders the whole card as the only link, with no button label, without the upgrade paths layout", async () => {
    await render(ReportVariant.RequiresPremium, false);

    expect(links()).toEqual([
      { href: "/reports/weak-passwords-report", text: expect.stringContaining("Weak passwords") },
    ]);
    expect(links()[0].text).toContain("Description");
    expect(links()[0].text).not.toMatch(/Upgrade now|Run report/);
  });

  describe("with the upgrade paths layout", () => {
    const card = (): HTMLElement => fixture.nativeElement.querySelector("bit-base-card");
    const button = (): HTMLElement => fixture.nativeElement.querySelector("[bitButton]");
    const cardLink = (): HTMLAnchorElement => card().querySelector(":scope > a:not([bitButton])");

    it("offers checkout through an Upgrade now button named with the report title on a premium report", async () => {
      await render(ReportVariant.RequiresPremium, true);

      expect(button().tagName).toBe("BUTTON");
      expect(button().textContent.replace(/\s+/g, " ").trim()).toBe("Upgrade now Weak passwords");
      expect(button().classList).toContain("tw-bg-bg-brand");
      expect(button().classList).toContain("tw-w-full");
      expect(card().classList).toContain("has-[:focus-visible]:tw-scale-105");

      button().click();

      expect(webPremiumUpgradeNudgeService.openPremiumCheckout).toHaveBeenCalledTimes(1);
    });

    it("links an available report through a Run report button", async () => {
      await render(ReportVariant.Enabled, true);

      expect(links()).toEqual([
        { href: "/reports/weak-passwords-report", text: "" },
        { href: "/reports/weak-passwords-report", text: "Run report Weak passwords" },
      ]);
      expect(button().classList).toContain("tw-bg-bg-brand");
      expect(button().classList).toContain("tw-w-full");
    });

    it.each([ReportVariant.RequiresPremium, ReportVariant.Enabled])(
      "stretches a link to the report over the whole card above its image and below its button (variant %s)",
      async (variant) => {
        await render(variant, true);
        const image = card().firstElementChild;

        expect(cardLink().getAttribute("href")).toBe("/reports/weak-passwords-report");
        expect(cardLink().classList).toContain("tw-absolute");
        expect(cardLink().classList).toContain("tw-inset-0");
        expect(card().classList).toContain("tw-relative");
        expect(button().classList).toContain("tw-relative");
        expect(
          image.compareDocumentPosition(cardLink()) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(
          cardLink().compareDocumentPosition(button()) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      },
    );

    it.each([ReportVariant.RequiresPremium, ReportVariant.Enabled])(
      "leaves the card link out of the tab order so the card has one tab stop (variant %s)",
      async (variant) => {
        await render(variant, true);
        const tabbable = [...card().querySelectorAll("a[href], button")].filter(
          (el) => el.getAttribute("tabindex") !== "-1",
        );

        expect(tabbable).toEqual([button()]);
        expect(cardLink().getAttribute("tabindex")).toBe("-1");
        expect(cardLink().getAttribute("aria-hidden")).toBe("true");
      },
    );

    it.each([ReportVariant.RequiresPremium, ReportVariant.Enabled])(
      "keeps a pointer press on the card link from moving focus to it (variant %s)",
      async (variant) => {
        await render(variant, true);
        const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });

        cardLink().dispatchEvent(press);

        expect(press.defaultPrevented).toBe(true);
      },
    );

    it("shows a premium report's image on the gray background with the Premium badge", async () => {
      await render(ReportVariant.RequiresPremium, true);

      expect(fixture.nativeElement.querySelector(".tw-bg-bg-gray-strong")).not.toBeNull();
      expect(fixture.nativeElement.querySelector(".tw-bg-bg-brand-softer")).toBeNull();
      expect(fixture.nativeElement.querySelector("app-premium-badge")).not.toBeNull();
    });

    it("shows an available report's image on the brand background without a badge", async () => {
      await render(ReportVariant.Enabled, true);

      expect(fixture.nativeElement.querySelector(".tw-bg-bg-brand-softer")).not.toBeNull();
      expect(fixture.nativeElement.querySelector(".tw-bg-bg-gray-strong")).toBeNull();
      expect(fixture.nativeElement.querySelector("app-premium-badge")).toBeNull();
    });
  });
});
