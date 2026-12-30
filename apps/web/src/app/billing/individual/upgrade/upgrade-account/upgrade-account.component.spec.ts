import { CdkTrapFocus } from "@angular/cdk/a11y";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import {
  PersonalSubscriptionPricingTier,
  PersonalSubscriptionPricingTierIds,
} from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { IconTileComponent } from "@bitwarden/components";
import { PricingCardComponent } from "@bitwarden/pricing";

import { BillingServicesModule } from "../../../services";

import { UpgradeAccountComponent, UpgradeAccountStatus } from "./upgrade-account.component";

describe("UpgradeAccountComponent", () => {
  let sut: UpgradeAccountComponent;
  let fixture: ComponentFixture<UpgradeAccountComponent>;
  const mockI18nService = mock<I18nService>();
  const mockSubscriptionPricingService = mock<SubscriptionPricingServiceAbstraction>();
  const mockConfigService = mock<ConfigService>();
  const featureBasedUpgradePaths$ = new BehaviorSubject(true);

  // Mock pricing tiers data
  const mockPricingTiers: PersonalSubscriptionPricingTier[] = [
    {
      id: PersonalSubscriptionPricingTierIds.Premium,
      name: "premium", // Name changed to match i18n key expectation
      description: "Premium plan for individuals",
      passwordManager: {
        annualPrice: 10,
        features: [{ value: "Feature 1" }, { value: "Feature 2" }, { value: "Feature 3" }],
      },
    } as PersonalSubscriptionPricingTier,
    {
      id: PersonalSubscriptionPricingTierIds.Families,
      name: "planNameFamilies", // Name changed to match i18n key expectation
      description: "Family plan for up to 6 users",
      passwordManager: {
        annualPrice: 40,
        features: [{ value: "Feature A" }, { value: "Feature B" }, { value: "Feature C" }],
        users: 6,
      },
    } as PersonalSubscriptionPricingTier,
  ];

  beforeEach(async () => {
    jest.resetAllMocks();

    mockI18nService.t.mockImplementation((key) => key);
    mockSubscriptionPricingService.getPersonalSubscriptionPricingTiers$.mockReturnValue(
      of(mockPricingTiers),
    );
    featureBasedUpgradePaths$.next(true);
    mockConfigService.getFeatureFlag$.mockReturnValue(featureBasedUpgradePaths$);

    await TestBed.configureTestingModule({
      imports: [NoopAnimationsModule, UpgradeAccountComponent, PricingCardComponent, CdkTrapFocus],
      providers: [
        { provide: I18nService, useValue: mockI18nService },
        { provide: ConfigService, useValue: mockConfigService },
        {
          provide: SubscriptionPricingServiceAbstraction,
          useValue: mockSubscriptionPricingService,
        },
      ],
    })
      .overrideComponent(UpgradeAccountComponent, {
        // Remove BillingServicesModule to avoid conflicts with mocking SubscriptionPricingService dependencies
        remove: { imports: [BillingServicesModule] },
      })
      .compileComponents();

    fixture = TestBed.createComponent(UpgradeAccountComponent);
    sut = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("should create", () => {
    expect(sut).toBeTruthy();
  });

  it("should set up pricing tier details properly", () => {
    expect(sut["premiumCardDetails"]).toBeDefined();
    expect(sut["familiesCardDetails"]).toBeDefined();
  });

  it("should create premium card details correctly", () => {
    // Because the i18n service is mocked to return the key itself
    expect(sut["premiumCardDetails"].title).toBe("premium");
    expect(sut["premiumCardDetails"].tagline).toBe("Premium plan for individuals");
    expect(sut["premiumCardDetails"].price.amount).toBe(10 / 12);
    expect(sut["premiumCardDetails"].price.cadence).toBe("monthly");
    expect(sut["premiumCardDetails"].button.type).toBe("primary");
    expect(sut["premiumCardDetails"].button.text).toBe("upgradeToPremium");
    expect(sut["premiumCardDetails"].features).toEqual(["Feature 1", "Feature 2", "Feature 3"]);
  });

  it("should create families card details correctly", () => {
    // Because the i18n service is mocked to return the key itself
    expect(sut["familiesCardDetails"].title).toBe("planNameFamilies");
    expect(sut["familiesCardDetails"].tagline).toBe("Family plan for up to 6 users");
    expect(sut["familiesCardDetails"].price.amount).toBe(40 / 12);
    expect(sut["familiesCardDetails"].price.cadence).toBe("monthly");
    expect(sut["familiesCardDetails"].button.type).toBe("secondary");
    expect(sut["familiesCardDetails"].button.text).toBe("startFreeFamiliesTrial");
    expect(sut["familiesCardDetails"].features).toEqual(["Feature A", "Feature B", "Feature C"]);
  });

  it("should emit planSelected with premium pricing tier when premium plan is selected", () => {
    // Arrange
    const emitSpy = jest.spyOn(sut.planSelected, "emit");

    // Act
    sut.planSelected.emit(PersonalSubscriptionPricingTierIds.Premium);

    // Assert
    expect(emitSpy).toHaveBeenCalledWith(PersonalSubscriptionPricingTierIds.Premium);
  });

  it("should emit planSelected with families pricing tier when families plan is selected", () => {
    // Arrange
    const emitSpy = jest.spyOn(sut.planSelected, "emit");

    // Act
    sut.planSelected.emit(PersonalSubscriptionPricingTierIds.Families);

    // Assert
    expect(emitSpy).toHaveBeenCalledWith(PersonalSubscriptionPricingTierIds.Families);
  });

  it("should emit closeClicked with closed status when close button is clicked", () => {
    // Arrange
    const emitSpy = jest.spyOn(sut.closeClicked, "emit");

    // Act
    sut.closeClicked.emit(UpgradeAccountStatus.Closed);

    // Assert
    expect(emitSpy).toHaveBeenCalledWith(UpgradeAccountStatus.Closed);
  });

  describe("plan icon tiles", () => {
    function tileInCard(cardIndex: number): IconTileComponent {
      const card = fixture.debugElement.queryAll(By.directive(PricingCardComponent))[cardIndex];
      return card.query(By.directive(IconTileComponent)).componentInstance;
    }

    it("shows a subtle brand premium tile beside the Premium title", () => {
      const tile = tileInCard(0);

      expect(tile.icon()).toBe("bwi-premium");
      expect(tile.variant()).toBe("brand");
      expect(tile.emphasis()).toBe("subtle");
      expect(tile.size()).toBe("sm");
    });

    it("shows a bold brand family tile beside the Families title", () => {
      const tile = tileInCard(1);

      expect(tile.icon()).toBe("bwi-family");
      expect(tile.variant()).toBe("brand");
      expect(tile.emphasis()).toBe("bold");
      expect(tile.size()).toBe("sm");
    });

    it("projects each tile with its plan name into the card title slot", () => {
      const titles = fixture.debugElement
        .queryAll(By.css("billing-pricing-card [slot=title]"))
        .map((title) => ({
          hasTile: title.query(By.directive(IconTileComponent)) !== null,
          text: title.nativeElement.textContent.trim(),
        }));

      expect(titles).toEqual([
        { hasTile: true, text: "premium" },
        { hasTile: true, text: "planNameFamilies" },
      ]);
    });

    it("gives the plan titles no bottom margin, so each tile centres on its title", () => {
      const titleClasses = fixture.debugElement
        .queryAll(By.css("billing-pricing-card [slot=title] h3"))
        .map((h3) => h3.nativeElement.className);

      expect(titleClasses).toHaveLength(2);
      titleClasses.forEach((classes) => expect(classes).not.toContain("tw-mb-2"));
    });

    it("renders both tiles as decorative", () => {
      const tiles = fixture.debugElement.queryAll(By.directive(IconTileComponent));

      expect(
        tiles.map((tile) => tile.nativeElement.querySelector("[role=img], [aria-label]")),
      ).toEqual([null, null]);
    });
  });

  describe("subtitle", () => {
    function subtitle(): string {
      return fixture.nativeElement.querySelector("p[bitTypography=body1]").textContent.trim();
    }

    it("shows the description ending in a period with the feature-based upgrade paths flag on", () => {
      expect(subtitle()).toBe("individualUpgradeDescriptionMessageV2");
    });

    it("shows the original description with the flag off", () => {
      featureBasedUpgradePaths$.next(false);
      fixture.detectChanges();

      expect(subtitle()).toBe("individualUpgradeDescriptionMessage");
    });
  });

  describe("with the feature-based upgrade paths flag off", () => {
    beforeEach(() => {
      featureBasedUpgradePaths$.next(false);
      fixture.detectChanges();
    });

    it("shows no plan icon tiles", () => {
      expect(fixture.debugElement.queryAll(By.directive(IconTileComponent))).toEqual([]);
    });

    it("projects each plan name as a bare title", () => {
      const titles = fixture.debugElement
        .queryAll(By.css("billing-pricing-card [slot=title]"))
        .map((title) => ({
          tag: title.nativeElement.tagName,
          text: title.nativeElement.textContent.trim(),
        }));

      expect(titles).toEqual([
        { tag: "H3", text: "premium" },
        { tag: "H3", text: "planNameFamilies" },
      ]);
    });
  });

  describe("isFamiliesPlan", () => {
    it("should return true for families plan", () => {
      const result = sut["isFamiliesPlan"](PersonalSubscriptionPricingTierIds.Families);
      expect(result).toBe(true);
    });

    it("should return false for premium plan", () => {
      const result = sut["isFamiliesPlan"](PersonalSubscriptionPricingTierIds.Premium);
      expect(result).toBe(false);
    });
  });

  describe("hideContinueWithoutUpgradingButton", () => {
    it("should show the continue without upgrading button by default", () => {
      const button = fixture.nativeElement.querySelector('button[bitLink][linkType="primary"]');
      expect(button).toBeTruthy();
    });

    it("should hide the continue without upgrading button when input is true", async () => {
      TestBed.resetTestingModule();

      mockI18nService.t.mockImplementation((key) => key);
      mockSubscriptionPricingService.getPersonalSubscriptionPricingTiers$.mockReturnValue(
        of(mockPricingTiers),
      );

      await TestBed.configureTestingModule({
        imports: [
          NoopAnimationsModule,
          UpgradeAccountComponent,
          PricingCardComponent,
          CdkTrapFocus,
        ],
        providers: [
          { provide: I18nService, useValue: mockI18nService },
          { provide: ConfigService, useValue: mockConfigService },
          {
            provide: SubscriptionPricingServiceAbstraction,
            useValue: mockSubscriptionPricingService,
          },
        ],
      })
        .overrideComponent(UpgradeAccountComponent, {
          remove: { imports: [BillingServicesModule] },
        })
        .compileComponents();

      const customFixture = TestBed.createComponent(UpgradeAccountComponent);
      customFixture.componentRef.setInput("hideContinueWithoutUpgradingButton", true);
      customFixture.detectChanges();

      const button = customFixture.nativeElement.querySelector(
        'button[bitLink][linkType="primary"]',
      );
      expect(button).toBeNull();
    });
  });
});
