import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, Observable, of, Subject, throwError } from "rxjs";

import { ClientType } from "@bitwarden/client-type";
import { PremiumUpgradeNudgeOptions } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import {
  PersonalSubscriptionPricingTier,
  PersonalSubscriptionPricingTierIds,
  SubscriptionCadenceIds,
} from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { Theme, ThemeTypes } from "@bitwarden/common/platform/enums";
import { ThemeStateService } from "@bitwarden/common/platform/theming/theme-state.service";
import { ButtonComponent, DIALOG_DATA, DialogRef, DialogService } from "@bitwarden/components";

import { SYSTEM_THEME_OBSERVABLE } from "../../../services/injection-tokens";

import {
  PremiumUpgradeNudgeComponent,
  PremiumUpgradeNudgeDialogData,
} from "./premium-upgrade-nudge.component";

const premiumTier = (annualPrice?: number): PersonalSubscriptionPricingTier => ({
  id: PersonalSubscriptionPricingTierIds.Premium,
  name: "Premium",
  description: "Premium",
  availableCadences: [SubscriptionCadenceIds.Annually],
  passwordManager: {
    type: "standalone",
    annualPrice,
    annualPricePerAdditionalStorageGB: 4,
    providedStorageGB: 1,
    features: [],
  },
});

type Deferred = {
  promise: Promise<void>;
  resolve: () => void;
  reject: (reason: unknown) => void;
};

const deferred = (): Deferred => {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("PremiumUpgradeNudgeComponent", () => {
  let fixture: ComponentFixture<PremiumUpgradeNudgeComponent>;
  let dialogRef: MockProxy<DialogRef>;
  let subscriptionPricingService: MockProxy<SubscriptionPricingServiceAbstraction>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let validationService: MockProxy<ValidationService>;
  let selectedTheme$: BehaviorSubject<Theme>;
  let systemTheme$: BehaviorSubject<Theme>;
  let pending: Deferred;
  let upgrade: jest.Mock<Promise<void>, []>;

  const baseOptions: PremiumUpgradeNudgeOptions = {
    titleKey: "nudgeTitle",
    descriptionKey: "nudgeDescription",
  };

  const setup = async ({
    options = baseOptions,
    clientType = ClientType.Web,
    tier$ = of(premiumTier(120)),
    disableClose = false,
  }: {
    options?: PremiumUpgradeNudgeOptions;
    clientType?: ClientType;
    tier$?: Observable<PersonalSubscriptionPricingTier>;
    disableClose?: boolean;
  } = {}) => {
    dialogRef = mock<DialogRef>({ isDrawer: false, disableClose });
    subscriptionPricingService = mock<SubscriptionPricingServiceAbstraction>();
    subscriptionPricingService.getPremiumSubscriptionPricingTier$.mockReturnValue(tier$);
    platformUtilsService = mock<PlatformUtilsService>();
    platformUtilsService.getClientType.mockReturnValue(clientType);
    validationService = mock<ValidationService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);
    const themeStateService = mock<ThemeStateService>();
    Object.defineProperty(themeStateService, "selectedTheme$", { value: selectedTheme$ });

    pending = deferred();
    upgrade = jest.fn(() => pending.promise);
    const data: PremiumUpgradeNudgeDialogData = { options, upgrade };

    await TestBed.configureTestingModule({
      imports: [PremiumUpgradeNudgeComponent, NoopAnimationsModule],
      providers: [
        { provide: DIALOG_DATA, useValue: data },
        { provide: DialogRef, useValue: dialogRef },
        { provide: SubscriptionPricingServiceAbstraction, useValue: subscriptionPricingService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: ValidationService, useValue: validationService },
        { provide: I18nService, useValue: i18nService },
        { provide: ThemeStateService, useValue: themeStateService },
        { provide: SYSTEM_THEME_OBSERVABLE, useValue: systemTheme$ },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PremiumUpgradeNudgeComponent);
    fixture.detectChanges();
  };

  const query = (selector: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(selector);
  const text = (): string => fixture.nativeElement.textContent;
  const priceLine = () => query("[data-testid='premium-upgrade-nudge-price']");
  const upgradeButton = () => query("#premium-upgrade-nudge_button_upgrade") as HTMLButtonElement;
  const dismissButton = () => query("#premium-upgrade-nudge_button_dismiss") as HTMLButtonElement;
  const upgradeButtonComponent = (): ButtonComponent =>
    fixture.debugElement
      .queryAll(By.directive(ButtonComponent))
      .find((el) => el.nativeElement.id === "premium-upgrade-nudge_button_upgrade")!
      .injector.get(ButtonComponent);

  beforeEach(() => {
    selectedTheme$ = new BehaviorSubject<Theme>(ThemeTypes.Light);
    systemTheme$ = new BehaviorSubject<Theme>(ThemeTypes.Light);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it("renders the title, description and Premium badge", async () => {
    await setup();

    expect(query("[data-testid='bit-dialog-title']")?.textContent).toContain("nudgeTitle");
    expect(text()).toContain("nudgeDescription");
    expect(query("app-premium-pill [bitBadge]")?.textContent?.trim()).toBe("premium");
    expect(query("[data-testid='bit-dialog-title'] app-premium-pill")).toBeNull();
    expect(query("header app-premium-pill")).not.toBeNull();
    expect(query("bit-icon-tile[slot=start]")).not.toBeNull();
    expect(query("bit-icon-tile[slot=start] [role='img']")).toBeNull();
  });

  it("renders a single title container holding the title but not the Premium badge", async () => {
    await setup();

    const titles = fixture.nativeElement.querySelectorAll("[data-testid='bit-dialog-title']");
    expect(titles).toHaveLength(1);
    expect(titles[0].textContent).toContain("nudgeTitle");
    expect(titles[0].textContent).not.toContain("premium");
  });

  it.each([
    { client: "web", clientType: ClientType.Web, breakpoint: "min-[480px]" },
    { client: "desktop", clientType: ClientType.Desktop, breakpoint: "min-[480px]" },
    { client: "extension", clientType: ClientType.Browser, breakpoint: "min-[380px]" },
  ])(
    "swaps the header badge for one above the description below $breakpoint on $client",
    async ({ clientType, breakpoint }) => {
      await setup({ clientType });

      const headerBadge = query("header app-premium-pill")!;
      const narrowBadge = query("[data-testid='premium-upgrade-nudge-narrow-badge']")!;
      expect(headerBadge.classList).toContain("tw-hidden");
      expect(headerBadge.classList).toContain(`${breakpoint}:tw-flex`);
      expect(narrowBadge.classList).toContain(`${breakpoint}:tw-hidden`);
      expect(narrowBadge.closest("header")).toBeNull();
      expect(narrowBadge.closest("[data-testid='bit-dialog-title']")).toBeNull();
    },
  );

  it.each([
    { client: "web", clientType: ClientType.Web, hidesWhenNarrow: true },
    { client: "desktop", clientType: ClientType.Desktop, hidesWhenNarrow: true },
    { client: "extension", clientType: ClientType.Browser, hidesWhenNarrow: false },
  ])(
    "icon tile hides below 380px on $client: $hidesWhenNarrow",
    async ({ clientType, hidesWhenNarrow }) => {
      await setup({ clientType });

      const tile = query("bit-icon-tile[slot=start]")!;
      expect(tile.classList.contains("max-[379px]:tw-hidden")).toBe(hidesWhenNarrow);
    },
  );

  it.each([
    { client: "web", clientType: ClientType.Web, disableClose: false, present: true },
    { client: "extension", clientType: ClientType.Browser, disableClose: true, present: false },
  ])(
    "header close button present on $client with disableClose $disableClose: $present",
    async ({ clientType, disableClose, present }) => {
      await setup({ clientType, disableClose });

      expect(query("[data-testid='bit-dialog-dismiss']") !== null).toBe(present);
    },
  );

  it("renders the Premium pill directly, not through the premium badge", async () => {
    await setup();

    expect(query("app-premium-pill")).not.toBeNull();
    expect(query("app-premium-badge")).toBeNull();
  });

  describe("unlocked feature list", () => {
    it("renders no list when unlockedFeatureKeys is undefined", async () => {
      await setup();

      expect(query("ul")).toBeNull();
    });

    it("renders no list when unlockedFeatureKeys is empty", async () => {
      await setup({ options: { ...baseOptions, unlockedFeatureKeys: [] } });

      expect(query("ul")).toBeNull();
    });

    it("renders one item per key in order", async () => {
      await setup({
        options: { ...baseOptions, unlockedFeatureKeys: ["first", "second", "third"] },
      });

      const items = Array.from(fixture.nativeElement.querySelectorAll("li")).map((li) =>
        (li as HTMLElement).textContent?.trim(),
      );
      expect(items).toEqual(["first", "second", "third"]);
    });
  });

  describe("image", () => {
    const totpOptions: PremiumUpgradeNudgeOptions = { ...baseOptions, image: "totp" };
    const lightSrc = "images/premium/premium-nudge-totp-light.png";
    const darkSrc = "images/premium/premium-nudge-totp-dark.png";
    const image = () => query("img") as HTMLImageElement | null;

    it("renders no image when the image option is unset", async () => {
      await setup();

      expect(image()).toBeNull();
    });

    it("renders the light image at its display size in the light theme", async () => {
      await setup({ options: totpOptions });

      expect(image()?.getAttribute("src")).toBe(lightSrc);
      expect(image()?.getAttribute("width")).toBe("339");
      expect(image()?.getAttribute("height")).toBe("138");
    });

    it("swaps to the dark image when the theme changes to dark and back", async () => {
      await setup({ options: totpOptions });

      selectedTheme$.next(ThemeTypes.Dark);
      fixture.detectChanges();
      expect(image()?.getAttribute("src")).toBe(darkSrc);

      selectedTheme$.next(ThemeTypes.Light);
      fixture.detectChanges();
      expect(image()?.getAttribute("src")).toBe(lightSrc);
    });

    it("renders the dark image when the system theme is dark", async () => {
      selectedTheme$.next(ThemeTypes.System);
      systemTheme$.next(ThemeTypes.Dark);
      await setup({ options: totpOptions });

      expect(image()?.getAttribute("src")).toBe(darkSrc);
    });
  });

  describe("price line", () => {
    it("shows the monthly Premium price", async () => {
      await setup();

      expect(priceLine()?.textContent).toContain("$10.00");
      expect(priceLine()?.textContent).toMatch(/\/ month\b/);
      expect(priceLine()?.textContent).toContain("cancelAnytime");
    });

    it("appears when pricing arrives after the first render", async () => {
      const tier$ = new Subject<PersonalSubscriptionPricingTier>();
      await setup({ tier$ });

      expect(priceLine()).toBeNull();

      tier$.next(premiumTier(120));
      fixture.detectChanges();

      expect(priceLine()?.textContent).toContain("$10.00");
    });

    it("is hidden when the Premium tier has no annual price", async () => {
      await setup({ clientType: ClientType.Browser, tier$: of(premiumTier(undefined)) });

      expect(priceLine()).toBeNull();
      expect(text()).not.toContain("cancelAnytime");
      expect(text()).not.toContain("secureCheckoutViaStripe");
    });

    it("is hidden when pricing fails, without closing the dialog or blocking upgrade", async () => {
      await setup({ tier$: throwError(() => new Error("pricing failed")) });

      expect(priceLine()).toBeNull();
      expect(dialogRef.close).not.toHaveBeenCalled();

      upgradeButton().click();
      expect(upgrade).toHaveBeenCalledTimes(1);

      pending.resolve();
      await flush();
      expect(dialogRef.close).toHaveBeenCalledTimes(1);
    });
  });

  describe("upgrade", () => {
    it("runs the handler once while loading and closes after it resolves", async () => {
      await setup();

      upgradeButton().click();
      upgradeButton().click();
      fixture.detectChanges();

      expect(upgrade).toHaveBeenCalledTimes(1);
      expect(upgradeButtonComponent().loading()).toBe(true);
      expect(dialogRef.close).not.toHaveBeenCalled();

      pending.resolve();
      await flush();

      expect(dialogRef.close).toHaveBeenCalledTimes(1);
      expect(upgradeButtonComponent().loading()).toBe(false);
    });

    it("stays open, surfaces the error and leaves the loading state when the handler rejects", async () => {
      await setup();
      const error = new Error("checkout failed");

      upgradeButton().click();
      pending.reject(error);
      await flush();
      fixture.detectChanges();

      expect(validationService.showError).toHaveBeenCalledWith(error);
      expect(dialogRef.close).not.toHaveBeenCalled();
      expect(upgradeButtonComponent().loading()).toBe(false);
    });

    it.each([
      ["Close", ClientType.Web],
      ["Not now", ClientType.Browser],
    ])("%s still closes the dialog while the handler is pending", async (_, clientType) => {
      await setup({ clientType });

      upgradeButton().click();
      fixture.detectChanges();

      expect(dismissButton().getAttribute("aria-disabled")).not.toBe("true");

      dismissButton().click();

      expect(dialogRef.close).toHaveBeenCalledTimes(1);
    });
  });

  describe("dismiss", () => {
    it.each([
      ["Close", ClientType.Web],
      ["Not now", ClientType.Browser],
    ])("%s closes the dialog without running the handler", async (_, clientType) => {
      await setup({ clientType });

      dismissButton().click();

      expect(dialogRef.close).toHaveBeenCalledTimes(1);
      expect(upgrade).not.toHaveBeenCalled();
    });

    it("still closes when the dialog was opened with disableClose", async () => {
      await setup({ clientType: ClientType.Browser, disableClose: true });

      expect(dismissButton().disabled).toBe(false);
      expect(dismissButton().getAttribute("aria-disabled")).not.toBe("true");

      dismissButton().click();

      expect(dialogRef.close).toHaveBeenCalledTimes(1);
      expect(upgrade).not.toHaveBeenCalled();
    });
  });

  describe("layout by client type", () => {
    it("renders the extension sheet with Not now, Stripe subtext and external-link icon", async () => {
      await setup({ clientType: ClientType.Browser });

      expect(dismissButton().textContent?.trim()).toBe("notNow");
      expect(priceLine()?.textContent).toContain("secureCheckoutViaStripe");
      expect(upgradeButton().querySelector(".bwi-external-link")).not.toBeNull();
      expect(query("footer")).toBeNull();
    });

    it("renders the web modal with Close in the footer and no external checkout cues", async () => {
      await setup({ clientType: ClientType.Web });

      expect(query("footer #premium-upgrade-nudge_button_dismiss")?.textContent?.trim()).toBe(
        "close",
      );
      expect(query("footer #premium-upgrade-nudge_button_upgrade")).not.toBeNull();
      expect(text()).not.toContain("secureCheckoutViaStripe");
      expect(upgradeButton().querySelector(".bwi-external-link")).toBeNull();
    });

    it("renders the desktop modal with Close in the footer plus external checkout cues", async () => {
      await setup({ clientType: ClientType.Desktop });

      expect(query("footer #premium-upgrade-nudge_button_dismiss")?.textContent?.trim()).toBe(
        "close",
      );
      expect(priceLine()?.textContent).toContain("secureCheckoutViaStripe");
      expect(upgradeButton().querySelector(".bwi-external-link")).not.toBeNull();
    });
  });

  describe("open", () => {
    it("passes the config through to the dialog service unchanged", () => {
      const dialogService = mock<DialogService>();
      const config = {
        data: { options: baseOptions, upgrade: jest.fn() },
        disableClose: true,
      };

      PremiumUpgradeNudgeComponent.open(dialogService, config);

      expect(dialogService.open).toHaveBeenCalledWith(PremiumUpgradeNudgeComponent, config);
      expect(dialogService.open.mock.calls[0][1]).toBe(config);
      expect(config).not.toHaveProperty("positionStrategy");
    });
  });
});
