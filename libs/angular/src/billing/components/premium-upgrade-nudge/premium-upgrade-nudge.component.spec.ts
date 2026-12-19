import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { mock, MockProxy } from "jest-mock-extended";
import { Observable, of, Subject, throwError } from "rxjs";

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
import { ButtonComponent, DIALOG_DATA, DialogRef, DialogService } from "@bitwarden/components";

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

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it("renders the title, description and Premium badge", async () => {
    await setup();

    expect(query("[data-testid='bit-dialog-title']")?.textContent).toContain("nudgeTitle");
    expect(text()).toContain("nudgeDescription");
    expect(query("app-premium-pill [bitBadge]")?.textContent?.trim()).toBe("premium");
  });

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
    const illustration = () => query("bit-svg");
    const illustrationSvg = () => query("bit-svg svg");
    const logosId = "premium-nudge-totp-logos";
    const shapeSelector = "path, rect, circle, ellipse, line, polygon, polyline";
    const tokenClasses = [
      "tw-fill-bg-primary",
      "tw-fill-fg-body",
      "tw-fill-fg-body-subtle",
      "tw-fill-fg-brand",
      "tw-fill-fg-heading",
      "tw-fill-shadow",
      "tw-stroke-border-base",
    ];

    it("renders no illustration when the image option is unset", async () => {
      await setup();

      expect(illustration()).toBeNull();
      expect(query("img")).toBeNull();
    });

    it("renders the TOTP illustration as one inline SVG at its display size", async () => {
      await setup({ options: totpOptions });

      expect(illustrationSvg()?.getAttribute("viewBox")).toBe("0 0 339 138");
      expect(illustrationSvg()?.getAttribute("width")).toBe("339");
      expect(illustrationSvg()?.getAttribute("height")).toBe("138");
      expect(query("img")).toBeNull();
    });

    it.each([
      ["web modal", ClientType.Web],
      ["desktop modal", ClientType.Desktop],
      ["extension sheet", ClientType.Browser],
    ])("renders the illustration once, above the description, in the %s", async (_, clientType) => {
      await setup({ options: totpOptions, clientType });

      const illustrations: NodeListOf<SVGElement> =
        fixture.nativeElement.querySelectorAll("bit-svg svg");
      const description = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll("p")).find(
        (p) => p.textContent?.includes("nudgeDescription"),
      );

      expect(illustrations.length).toBe(1);
      expect(description).toBeDefined();
      expect(
        illustrations[0].compareDocumentPosition(description!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it("hides the illustration from assistive technology", async () => {
      await setup({ options: totpOptions });

      expect(illustration()?.getAttribute("aria-hidden")).toBe("true");
      expect(illustration()?.getAttribute("role")).toBe("presentation");
      expect(illustration()?.hasAttribute("aria-label")).toBe(false);
      expect(illustrationSvg()?.querySelector("title")).toBeNull();
    });

    it("takes every colour outside the brand logos from theme token classes", async () => {
      await setup({ options: totpOptions });

      const svg = illustrationSvg();
      const drawn = (svg == null ? [] : [svg, ...Array.from(svg.querySelectorAll("*"))]).filter(
        (el) => !el.closest(`#${logosId}`),
      );
      const paintAttributes = ["fill", "stroke", "stop-color", "flood-color", "lighting-color"];
      const literalPaints = drawn.filter(
        (el) =>
          el.hasAttribute("style") ||
          paintAttributes.some((name) => (el.getAttribute(name) ?? "none") !== "none"),
      );
      const offTheme = drawn
        .flatMap((el) => Array.from(el.classList))
        .filter((name) => /^tw-(fill|stroke)-/.test(name) && !tokenClasses.includes(name));
      const shapes = drawn.filter((el) => el.matches(shapeSelector) && !el.closest("defs"));
      const tokenSelector = tokenClasses.map((name) => `.${name}`).join(", ");
      const unthemed = shapes.filter((el) => {
        const themed = el.closest(tokenSelector);
        return themed == null || !svg?.contains(themed);
      });

      expect(svg?.getAttribute("fill")).toBe("none");
      expect(shapes.length).toBeGreaterThan(0);
      expect(literalPaints.map((el) => el.tagName)).toEqual([]);
      expect(offTheme).toEqual([]);
      expect(unthemed.map((el) => el.tagName)).toEqual([]);
    });

    it("keeps the three brand logos", async () => {
      await setup({ options: totpOptions });

      const logos = Array.from(illustrationSvg()?.querySelector(`#${logosId}`)?.children ?? []);
      const drawing = `image, use, ${shapeSelector}`;

      expect(
        logos.map((logo) => logo.matches(drawing) || logo.querySelector(drawing) != null),
      ).toEqual([true, true, true]);
    });

    it("points every internal reference at an element inside the illustration", async () => {
      await setup({ options: totpOptions });

      const svg = illustrationSvg();
      const ids = Array.from(svg?.querySelectorAll("[id]") ?? [], (el) => el.id);
      const references = Array.from(
        (svg?.outerHTML ?? "").matchAll(/(?:url\(#|href="#)([^")]+)/g),
        (match) => match[1],
      );

      expect(references.length).toBeGreaterThan(0);
      expect(references.filter((id) => !ids.includes(id))).toEqual([]);
    });

    it("draws the illustration as vectors with no embedded raster images", async () => {
      await setup({ options: totpOptions });

      expect(illustrationSvg()?.querySelectorAll("image").length).toBe(0);
      expect(illustration()?.innerHTML.includes("data:")).toBe(false);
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
