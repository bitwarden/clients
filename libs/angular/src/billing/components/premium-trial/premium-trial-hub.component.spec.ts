// IntersectionObserver is not available in JSDOM; mock it so DialogComponent scroll detection doesn't throw.
Object.defineProperty(window, "IntersectionObserver", {
  writable: true,
  configurable: true,
  value: jest.fn().mockImplementation(() => ({
    observe: jest.fn(),
    unobserve: jest.fn(),
    disconnect: jest.fn(),
  })),
});

import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideRouter, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of, throwError } from "rxjs";

import { ClientType } from "@bitwarden/client-type";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import {
  PersonalSubscriptionPricingTier,
  PersonalSubscriptionPricingTierIds,
} from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { DialogRef, DialogService } from "@bitwarden/components";

import {
  PremiumTrialExploreFeature,
  PremiumTrialExploreFeatures,
  PremiumTrialHubFeatures,
  PremiumTrialTopFeature,
  PremiumTrialTopFeatures,
} from "./premium-trial-hub-features";
import { PremiumTrialHubComponent } from "./premium-trial-hub.component";

describe("PremiumTrialHubComponent", () => {
  let fixture: ComponentFixture<PremiumTrialHubComponent>;
  let trial$: BehaviorSubject<PremiumTrial | null>;
  let subscriptionPricingService: MockProxy<SubscriptionPricingServiceAbstraction>;
  let premiumUpgradePromptService: MockProxy<PremiumUpgradePromptService>;
  let dialogRef: MockProxy<DialogRef>;
  let navigate: jest.SpyInstance;
  let topFeatures$: BehaviorSubject<PremiumTrialTopFeature[]>;
  /** Undefined stands for a client that supplies no "Explore more" features. */
  let exploreMoreFeatures: PremiumTrialExploreFeature[] | undefined;
  /** Undefined stands for a client that does not introduce "Explore more" features itself. */
  let openExploreFeature: jest.Mock | undefined;

  const health = PremiumTrialTopFeatures.health(["/health"]);
  const share = PremiumTrialTopFeatures.shareViaLink(["/vault"]);
  const send = PremiumTrialTopFeatures.sendFiles(["/send"]);
  let isSafari = false;
  let clientType: ClientType;

  const trialWith = (daysRemaining: number): PremiumTrial => ({
    endDate: new Date("2027-01-31T08:30:00.000Z"),
    status: PremiumTrialStatus.Active,
    daysRemaining,
    lengthDays: 30,
  });

  const text = () => fixture.nativeElement.textContent as string;
  const byTestId = (id: string) => fixture.debugElement.query(By.css(`[data-testid="${id}"]`));

  async function render() {
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: "user-1" } as Account);
    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.premiumTrial$.mockReturnValue(trial$);
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key, ...args) => [key, ...args].join(":"));

    TestBed.configureTestingModule({
      imports: [PremiumTrialHubComponent],
      providers: [
        { provide: AccountService, useValue: accountService },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        {
          provide: SubscriptionPricingServiceAbstraction,
          useValue: subscriptionPricingService,
        },
        { provide: DialogRef, useValue: dialogRef },
        { provide: DialogService, useValue: mock<DialogService>() },
        // Both are provided by the host app's root injector in production.
        {
          provide: PremiumTrialHubFeatures,
          useValue: {
            topFeatures$: () => topFeatures$,
            ...(exploreMoreFeatures ? { exploreMoreFeatures$: () => of(exploreMoreFeatures) } : {}),
            ...(openExploreFeature ? { openExploreFeature } : {}),
          },
        },
        { provide: PremiumUpgradePromptService, useValue: premiumUpgradePromptService },
        { provide: I18nService, useValue: i18nService },
        {
          provide: PlatformUtilsService,
          useValue: { isSafari: () => isSafari, getClientType: () => clientType },
        },
        // Components inside the dialog read the real router, so it is provided and spied on.
        provideRouter([]),
      ],
    });
    await TestBed.compileComponents();

    navigate = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);

    fixture = TestBed.createComponent(PremiumTrialHubComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    isSafari = false;
    clientType = ClientType.Browser;
    trial$ = new BehaviorSubject<PremiumTrial | null>(trialWith(26));
    topFeatures$ = new BehaviorSubject<PremiumTrialTopFeature[]>([health, share, send]);
    exploreMoreFeatures = undefined;
    openExploreFeature = undefined;
    subscriptionPricingService = mock<SubscriptionPricingServiceAbstraction>();
    subscriptionPricingService.getPersonalSubscriptionPricingTiers$.mockReturnValue(
      of([
        {
          id: PersonalSubscriptionPricingTierIds.Premium,
          passwordManager: { annualPrice: 19.8 },
        } as PersonalSubscriptionPricingTier,
      ]),
    );
    premiumUpgradePromptService = mock<PremiumUpgradePromptService>();
    dialogRef = mock<DialogRef>();
  });

  it.each([
    [30, 1],
    [25, 5],
    [3, 27],
    [31, 1],
  ])("shows the day of the trial: %i days remaining is day %i of 30", async (days, day) => {
    trial$.next(trialWith(days));

    await render();

    expect(byTestId("premium-trial-hub-day").nativeElement.textContent).toContain(
      `premiumTrialHubSubtitle:${day}:30`,
    );
  });

  it("keeps its usual title while more than two days are left", async () => {
    trial$.next(trialWith(3));

    await render();

    expect(fixture.nativeElement.textContent).toContain("premiumTrialHubTitle");
    expect(fixture.nativeElement.textContent).not.toContain("premiumTrialAlmostOverTitle");
  });

  it("says the trial is almost over with two days left", async () => {
    trial$.next(trialWith(2));

    await render();

    expect(fixture.nativeElement.textContent).toContain("premiumTrialAlmostOverTitle");
    expect(byTestId("premium-trial-hub-day").nativeElement.textContent).toContain(
      "premiumTrialAlmostOverSubtitle:28:30:2",
    );
  });

  it("uses the one-day wording on the last day", async () => {
    trial$.next(trialWith(1));

    await render();

    expect(fixture.nativeElement.textContent).toContain("premiumTrialAlmostOverTitle");
    expect(byTestId("premium-trial-hub-day").nativeElement.textContent).toContain(
      "premiumTrialAlmostOverSubtitleOneDay:29:30",
    );
  });

  it("groups the top features in one card under their heading", async () => {
    await render();

    const card = byTestId("premium-trial-hub-top-features-card").nativeElement;
    expect(card.tagName).toBe("BIT-CARD-SEGMENTED");
    expect(card.querySelector("h3").textContent).toContain("premiumTrialTopFeatures");
    expect(card.querySelectorAll("bit-item").length).toBe(3);
    expect(card.querySelectorAll('[role="list"] > bit-item[role="listitem"]').length).toBe(3);
    expect(byTestId("premium-trial-hub-top-features-accordion")).toBeNull();
  });

  it("shows an icon tile in the header and beside each feature also included", async () => {
    await render();

    expect(fixture.nativeElement.querySelector("bit-icon-tile[slot=start]")).not.toBeNull();
    expect(
      byTestId("premium-trial-hub-also-included").nativeElement.querySelectorAll("bit-icon-tile")
        .length,
    ).toBe(4);
  });

  it("follows the length of the trial the server gave", async () => {
    trial$.next({ ...trialWith(10), lengthDays: 14 });

    await render();

    expect(byTestId("premium-trial-hub-day").nativeElement.textContent).toContain(
      "premiumTrialHubSubtitle:4:14",
    );
  });

  it("leaves out the day of the trial when its length is not known", async () => {
    trial$.next({ ...trialWith(10), lengthDays: null });

    await render();

    const subtitle = byTestId("premium-trial-hub-day").nativeElement.textContent;
    expect(subtitle).toContain("premiumTrialNoPaymentRequired");
    expect(subtitle).not.toContain("premiumTrialHubSubtitle");
  });

  it("closes when the trial ends while it is open", async () => {
    await render();
    expect(dialogRef.close).not.toHaveBeenCalled();

    trial$.next({ ...trialWith(1), status: PremiumTrialStatus.Ended, daysRemaining: 0 });
    fixture.detectChanges();

    expect(dialogRef.close).toHaveBeenCalled();
  });

  it("closes when the user no longer has a trial, as after a purchase", async () => {
    await render();

    trial$.next(null);
    fixture.detectChanges();

    expect(dialogRef.close).toHaveBeenCalled();
  });

  it("lists the three top features and what else is included", async () => {
    await render();

    expect(text()).toContain("premiumTrialHealthReports");
    expect(text()).toContain("premiumTrialShareViaLink");
    expect(text()).toContain("premiumTrialSendFiles");
    const alsoIncluded = byTestId("premium-trial-hub-also-included").nativeElement.textContent;
    expect(alsoIncluded).toContain("premiumTrialVerificationCodes");
    expect(alsoIncluded).toContain("premiumTrialEmergencyAccess");
    expect(alsoIncluded).toContain("premiumTrialFileAttachments");
    expect(alsoIncluded).toContain("premiumTrialArchive");
  });

  it("says what happens when the trial ends", async () => {
    await render();

    expect(byTestId("premium-trial-hub-trial-end-note").nativeElement.textContent).toContain(
      "premiumTrialHubTrialEndNote",
    );
  });

  it("offers only the features the host app supplies", async () => {
    // A client leaves out features its user cannot open, such as Health in the extension.
    topFeatures$.next([share, send]);

    await render();

    expect(byTestId("premium-trial-hub-health")).toBeNull();
    expect(text()).not.toContain("premiumTrialHealthReports");
    expect(byTestId("premium-trial-hub-share")).not.toBeNull();
    expect(byTestId("premium-trial-hub-send")).not.toBeNull();
  });

  it("adds a feature when the host app starts supplying it", async () => {
    topFeatures$.next([share, send]);
    await render();

    topFeatures$.next([health, share, send]);
    fixture.detectChanges();

    expect(byTestId("premium-trial-hub-health")).not.toBeNull();
  });

  it("quotes the yearly premium price per month on the upgrade button", async () => {
    await render();

    expect(byTestId("premium-trial-hub-keep-premium").nativeElement.textContent).toContain(
      "premiumTrialKeepPremiumPerMonth:$1.65",
    );
  });

  it("ends the upgrade button with no icon on the web vault, where the upgrade stays in the app", async () => {
    clientType = ClientType.Web;

    await render();

    const button: HTMLElement = byTestId("premium-trial-hub-keep-premium").nativeElement;
    expect(button.querySelectorAll(".bwi")).toHaveLength(0);
  });

  it("ends the upgrade button with the external-link icon, adding nothing to its label", async () => {
    await render();

    const button: HTMLElement = byTestId("premium-trial-hub-keep-premium").nativeElement;
    const icons = button.querySelectorAll(".bwi");

    expect(icons).toHaveLength(1);
    expect(icons[0].classList).toContain("bwi-external-link");
    expect(icons[0].hasAttribute("aria-label")).toBe(false);
    expect(icons[0].textContent).toBe("");
    // The icon follows the label, and the button's text is the label alone.
    expect(icons[0].previousElementSibling!.textContent!.trim()).toBe(
      "premiumTrialKeepPremiumPerMonth:$1.65",
    );
    expect(button.textContent!.trim()).toBe("premiumTrialKeepPremiumPerMonth:$1.65");
  });

  it("escapes the dollar sign in the price on Safari", async () => {
    isSafari = true;

    await render();

    expect(byTestId("premium-trial-hub-keep-premium").nativeElement.textContent).toContain(
      "premiumTrialKeepPremiumPerMonth:$$1.65",
    );
  });

  it("still offers the upgrade when the price cannot be loaded", async () => {
    subscriptionPricingService.getPersonalSubscriptionPricingTiers$.mockReturnValue(
      throwError(() => new Error("network")),
    );

    await render();

    const label = byTestId("premium-trial-hub-keep-premium").nativeElement.textContent;
    expect(label).toContain("premiumTrialKeepPremium");
    expect(label).not.toContain("PerMonth");
  });

  it.each([
    ["premium-trial-hub-health", ["/health"]],
    ["premium-trial-hub-share", ["/vault"]],
    ["premium-trial-hub-send", ["/send"]],
  ])("closes and goes to the feature when %s is selected", async (testId, route) => {
    await render();

    byTestId(testId).nativeElement.click();
    await fixture.whenStable();

    expect(dialogRef.close).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(route);
  });

  it("closes and opens the upgrade prompt from the upgrade button", async () => {
    await render();

    byTestId("premium-trial-hub-keep-premium").nativeElement.click();
    await fixture.whenStable();

    expect(dialogRef.close).toHaveBeenCalled();
    expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalled();
  });

  describe("progress", () => {
    const tried = (feature: PremiumTrialTopFeature) => ({ ...feature, completed: true });
    const explore = [
      PremiumTrialExploreFeatures.fileAttachments(["/vault"]),
      PremiumTrialExploreFeatures.archive(["/archive"]),
      PremiumTrialExploreFeatures.verificationCodes(),
      PremiumTrialExploreFeatures.emergencyAccess(),
      PremiumTrialExploreFeatures.prioritySupport(),
    ];

    it("marks a tried feature completed and stops offering it", async () => {
      topFeatures$.next([tried(health), share, send]);

      await render();

      const row = byTestId("premium-trial-hub-health");
      expect(row.nativeElement.textContent).toContain("premiumTrialFeatureCompleted");
      expect(row.nativeElement.textContent).not.toContain("premiumTrialHealthReportsDesc");
      expect(row.nativeElement.tagName).not.toBe("BUTTON");
      // A long translated title wraps like the other rows' titles; it is not cut off.
      const title: HTMLElement = row.nativeElement.querySelector(".tw-text-muted");
      expect(title.parentElement!.className).toContain("tw-text-wrap");
      row.nativeElement.click();
      await fixture.whenStable();
      expect(navigate).not.toHaveBeenCalled();
    });

    it("keeps offering the features not yet tried", async () => {
      topFeatures$.next([tried(health), share, send]);

      await render();

      expect(byTestId("premium-trial-hub-share").nativeElement.tagName).toBe("BUTTON");
      expect(byTestId("premium-trial-hub-share").nativeElement.textContent).not.toContain(
        "premiumTrialFeatureCompleted",
      );
      expect(byTestId("premium-trial-hub-complete-count")).toBeNull();
      expect(byTestId("premium-trial-hub-also-included")).not.toBeNull();
    });

    it("folds the top features to a count once all are tried", async () => {
      exploreMoreFeatures = explore;
      topFeatures$.next([tried(health), tried(share), tried(send)]);

      await render();

      expect(byTestId("premium-trial-hub-top-features-card")).toBeNull();
      expect(
        fixture.nativeElement.querySelectorAll(
          '#premium-trial-hub-top-features[role="list"] > bit-item[role="listitem"]',
        ).length,
      ).toBe(3);
      expect(
        fixture.nativeElement.querySelectorAll(
          '#premium-trial-hub-explore-more[role="list"] > bit-item[role="listitem"]',
        ).length,
      ).toBe(explore.length);
      expect(byTestId("premium-trial-hub-complete-count").nativeElement.textContent).toContain(
        "premiumTrialFeaturesComplete:3:3",
      );
      const toggle = byTestId(
        "premium-trial-hub-top-features-accordion",
      ).nativeElement.querySelector("button");
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(
        fixture.nativeElement
          .querySelector("#premium-trial-hub-top-features")
          .closest("[data-accordion-content]")
          .hasAttribute("inert"),
      ).toBe(true);
    });

    it("counts against the features offered when Health is left out", async () => {
      topFeatures$.next([tried(share), tried(send)]);

      await render();

      expect(byTestId("premium-trial-hub-complete-count").nativeElement.textContent).toContain(
        "premiumTrialFeaturesComplete:2:2",
      );
    });

    it("unfolds the completed features when the heading is selected", async () => {
      topFeatures$.next([tried(health), tried(share), tried(send)]);
      await render();

      const toggle = byTestId(
        "premium-trial-hub-top-features-accordion",
      ).nativeElement.querySelector("button");
      toggle.click();
      fixture.detectChanges();

      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(
        fixture.nativeElement
          .querySelector("#premium-trial-hub-top-features")
          .closest("[data-accordion-content]")
          .hasAttribute("inert"),
      ).toBe(false);
    });

    it("replaces what else is included with more to explore once all are tried", async () => {
      exploreMoreFeatures = explore;
      topFeatures$.next([tried(health), tried(share), tried(send)]);

      await render();

      expect(byTestId("premium-trial-hub-also-included")).toBeNull();
      expect(text()).toContain("premiumTrialExploreMore");
      for (const feature of explore) {
        expect(text()).toContain(feature.titleKey);
        expect(text()).toContain(feature.descriptionKey);
      }
    });

    it("does not fold or offer more to explore before the top features load", async () => {
      exploreMoreFeatures = explore;
      topFeatures$.next([]);

      await render();

      expect(byTestId("premium-trial-hub-complete-count")).toBeNull();
      expect(text()).not.toContain("premiumTrialExploreMore");
    });

    it("does not offer more to explore before all are tried", async () => {
      exploreMoreFeatures = explore;
      topFeatures$.next([tried(health), tried(share), send]);

      await render();

      expect(text()).not.toContain("premiumTrialExploreMore");
      expect(byTestId("premium-trial-hub-also-included")).not.toBeNull();
    });

    it("keeps what else is included in a client with nothing more to explore", async () => {
      topFeatures$.next([tried(health), tried(share), tried(send)]);

      await render();

      expect(text()).not.toContain("premiumTrialExploreMore");
      expect(byTestId("premium-trial-hub-also-included")).not.toBeNull();
    });

    it("closes and goes to an explore feature that can be tried here", async () => {
      exploreMoreFeatures = explore;
      topFeatures$.next([tried(health), tried(share), tried(send)]);
      await render();

      byTestId("premium-trial-hub-explore-archive").nativeElement.click();
      await fixture.whenStable();

      expect(dialogRef.close).toHaveBeenCalled();
      expect(navigate).toHaveBeenCalledWith(["/archive"]);
    });

    it("runs a client's introduction to an explore feature after closing and before its route", async () => {
      const calls: string[] = [];
      dialogRef.close.mockImplementation(async () => void calls.push("close"));
      exploreMoreFeatures = [PremiumTrialExploreFeatures.archive(["/vault"])];
      openExploreFeature = jest.fn(async (): Promise<void> => {
        calls.push("openExploreFeature");
      });
      topFeatures$.next([tried(health), tried(share), tried(send)]);
      await render();
      navigate.mockImplementation(async () => calls.push("navigate") > 0);

      byTestId("premium-trial-hub-explore-archive").nativeElement.click();
      await fixture.whenStable();

      expect(calls).toEqual(["close", "openExploreFeature", "navigate"]);
      expect(openExploreFeature).toHaveBeenCalledWith(exploreMoreFeatures[0]);
    });

    it("shows a tried explore feature as completed, and not as a button", async () => {
      exploreMoreFeatures = [
        { ...PremiumTrialExploreFeatures.fileAttachments(["/vault"]), completed: true },
        PremiumTrialExploreFeatures.archive(["/vault"]),
      ];
      topFeatures$.next([tried(health), tried(share), tried(send)]);
      await render();

      const attachments = byTestId("premium-trial-hub-explore-attachments").nativeElement;
      expect(attachments.tagName).not.toBe("BUTTON");
      expect(attachments.textContent).toContain("premiumTrialFeatureCompleted");
      expect(attachments.textContent).not.toContain("premiumTrialFileAttachmentsDesc");
      expect(byTestId("premium-trial-hub-explore-archive").nativeElement.tagName).toBe("BUTTON");
    });

    it("links to a help article for an explore feature that cannot be tried here", async () => {
      exploreMoreFeatures = explore;
      topFeatures$.next([tried(health), tried(share), tried(send)]);
      await render();

      const link = byTestId("premium-trial-hub-explore-emergency-access").nativeElement;

      expect(link.tagName).toBe("A");
      expect(link.getAttribute("href")).toBe("https://bitwarden.com/help/emergency-access/");
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.textContent).toContain("learnMore");
      // The label is what tells the "Learn more" links apart for a screen reader.
      // The pipe passes its unused parameters on, which the stand-in translation appends.
      expect(link.getAttribute("aria-label")).toMatch(
        /^premiumTrialLearnMoreAbout:premiumTrialEmergencyAccess/,
      );
    });

    it("folds the explore section away when its heading is selected", async () => {
      exploreMoreFeatures = explore;
      topFeatures$.next([tried(health), tried(share), tried(send)]);
      await render();

      const toggle = byTestId(
        "premium-trial-hub-explore-more-accordion",
      ).nativeElement.querySelector("button");
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      toggle.click();
      fixture.detectChanges();

      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(
        fixture.nativeElement
          .querySelector("#premium-trial-hub-explore-more")
          .closest("[data-accordion-content]")
          .hasAttribute("inert"),
      ).toBe(true);
    });

    it.each([
      ["more to explore is shown", true],
      ["there is nothing more to explore", false],
    ])(
      "still says what happens when the trial ends once all are tried and %s",
      async (_, withExplore) => {
        exploreMoreFeatures = withExplore ? explore : undefined;
        topFeatures$.next([tried(health), tried(share), tried(send)]);

        await render();

        const notes = fixture.nativeElement.querySelectorAll(
          '[data-testid="premium-trial-hub-trial-end-note"]',
        );
        expect(notes.length).toBe(1);
        expect(notes[0].textContent).toContain("premiumTrialHubTrialEndNote");
        // Outside both accordions, so folding one away never hides it.
        expect(notes[0].closest("bit-accordion")).toBeNull();
      },
    );
  });
});
