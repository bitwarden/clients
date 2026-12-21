import { OverlayContainer } from "@angular/cdk/overlay";
import { CommonModule } from "@angular/common";
import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { RouterModule } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { PremiumBadgeComponent } from "@bitwarden/angular/billing/components/premium-badge";
import { JslibModule } from "@bitwarden/angular/jslib.module";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import {
  Environment,
  EnvironmentService,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { IconButtonModule, MenuModule } from "@bitwarden/components";
import { LogService } from "@bitwarden/logging";
import { ShareLinkMenuItemDirective, ShareLinkService } from "@bitwarden/tools-share";
import {
  ARCHIVE_NUDGE_OPTIONS,
  CopyCipherFieldService,
  OrganizationNameBadgeComponent,
  VaultCopyButtonsService,
  VaultItemCopyActionsComponent,
} from "@bitwarden/vault";

import { VaultCipherRowComponent } from "./vault-cipher-row.component";
import { VAULT_ROW_LEASE_BADGE } from "./vault-row-lease-badge.token";

/** Stand-in for a host-provided row badge; captures the cipher the slot passes through. */
@Component({
  selector: "test-vault-row-lease-badge",
  template: "<span data-testid='test-badge'></span>",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class TestLeaseBadgeComponent {
  readonly cipher = input<CipherViewLike>();
}

// eslint-disable-next-line no-console
const originalError = console.error;

// eslint-disable-next-line no-console
console.error = (...args) => {
  if (
    typeof args[0] === "object" &&
    (args[0] as Error).message.includes("Could not parse CSS stylesheet")
  ) {
    // Opening the overlay container in tests causes stylesheets to be parsed,
    // which can lead to JSDOM unable to parse CSS errors. These can be ignored safely.
    return;
  }
  originalError(...args);
};

describe("VaultCipherRowComponent", () => {
  let component: VaultCipherRowComponent<CipherViewLike>;
  let fixture: ComponentFixture<VaultCipherRowComponent<CipherViewLike>>;
  let overlayContainer: OverlayContainer;
  let upgradePathsFlag: boolean;

  const getFeatureFlag$ = (flag: FeatureFlag) =>
    of(flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths ? upgradePathsFlag : false);

  beforeEach(async () => {
    upgradePathsFlag = false;

    await TestBed.configureTestingModule({
      declarations: [VaultCipherRowComponent],
      imports: [
        CommonModule,
        RouterModule.forRoot([]),
        MenuModule,
        IconButtonModule,
        JslibModule,
        OrganizationNameBadgeComponent,
        PremiumBadgeComponent,
        ShareLinkMenuItemDirective,
        VaultItemCopyActionsComponent,
      ],
      providers: [
        { provide: LogService, useValue: mock<LogService>() },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        {
          provide: EnvironmentService,
          useValue: { environment$: new BehaviorSubject({}).asObservable() },
        },
        {
          provide: DomainSettingsService,
          useValue: { showFavicons$: new BehaviorSubject(false).asObservable() },
        },
        { provide: CopyCipherFieldService, useValue: mock<CopyCipherFieldService>() },
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
        { provide: RevealedCipherService, useValue: { revealed$: () => of(new Map()) } },
        { provide: CipherService, useValue: mock<CipherService>() },
        { provide: PremiumUpgradePromptService, useValue: mock<PremiumUpgradePromptService>() },
        { provide: PremiumUpgradeNudgeService, useValue: mock<PremiumUpgradeNudgeService>() },
        {
          provide: ConfigService,
          useValue: { getFeatureFlag$: jest.fn().mockImplementation(getFeatureFlag$) },
        },
        {
          provide: BillingAccountProfileStateService,
          useValue: mock<BillingAccountProfileStateService>(),
        },
        {
          provide: PlatformUtilsService,
          useValue: mock<PlatformUtilsService>(),
        },
        {
          provide: VaultCopyButtonsService,
          useValue: { showQuickCopyActions$: new BehaviorSubject(false).asObservable() },
        },
        {
          provide: ShareLinkService,
          useValue: { cipherCanBeShared$: () => of(false) },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(VaultCipherRowComponent);
    component = fixture.componentInstance;
    overlayContainer = TestBed.inject(OverlayContainer);
  });

  afterEach(() => {
    overlayContainer?.ngOnDestroy();
  });

  afterAll(() => {
    // eslint-disable-next-line no-console
    console.error = originalError;
  });

  describe("partial (PAM-gated) row", () => {
    let cipher: CipherView;

    beforeEach(() => {
      cipher = new CipherView();
      cipher.id = "cipher-1";
      cipher.name = "Gated";
      cipher.type = CipherType.Login;
      cipher.login = new LoginView();
      cipher.organizationId = undefined;
      cipher.deletedDate = null;
      cipher.archivedDate = null;

      component.cipher = cipher;
      component.disabled = false;
    });

    const menuTrigger = (): HTMLButtonElement | null =>
      fixture.nativeElement.querySelector('button[biticonbutton="bwi-ellipsis-v"]');

    const openMenuAndGetContent = (): string => {
      fixture.detectChanges();

      const trigger = menuTrigger();
      expect(trigger).toBeTruthy();

      trigger!.click();
      fixture.detectChanges();

      return overlayContainer.getContainerElement().innerHTML;
    };

    const withLaunchableUri = () => {
      const uri = new LoginUriView();
      uri.uri = "https://example.com";
      cipher.login.uris = [uri];
    };

    it("isPartial reflects the cipher's partial flag", () => {
      cipher.partial = true;
      expect(component["isPartial"]).toBe(true);

      cipher.partial = false;
      expect(component["isPartial"]).toBe(false);
    });

    it("disables the selection checkbox for a partial row so it cannot be selected (or bulk-acted)", () => {
      cipher.partial = true;
      fixture.detectChanges();

      const checkbox = fixture.nativeElement.querySelector(
        'input[type="checkbox"]',
      ) as HTMLInputElement;
      expect(checkbox.disabled).toBe(true);
    });

    it("leaves the selection checkbox enabled for a normal row", () => {
      cipher.partial = false;
      fixture.detectChanges();

      const checkbox = fixture.nativeElement.querySelector(
        'input[type="checkbox"]',
      ) as HTMLInputElement;
      expect(checkbox.disabled).toBe(false);
    });

    it("offers launch and nothing else on a partial row", () => {
      cipher.partial = true;
      cipher.viewPassword = true;
      withLaunchableUri();

      const overlayContent = openMenuAndGetContent();

      expect(overlayContent).toContain("launch");
      expect(overlayContent).not.toContain("appcopyfield");
      expect(overlayContent).not.toContain("bit-menu-divider");
      expect(overlayContent).not.toContain("favorite");
    });

    it("withholds the overflow trigger when a partial row has nothing to offer", () => {
      cipher.partial = true;
      fixture.detectChanges();

      expect(menuTrigger()).toBeNull();
    });

    it("keeps the overflow trigger on a normal row with no launchable uri", () => {
      cipher.partial = false;
      fixture.detectChanges();

      expect(menuTrigger()).not.toBeNull();
    });
  });

  describe("archive upgrade", () => {
    let premiumUpgradeNudgeService: MockProxy<PremiumUpgradeNudgeService>;
    let premiumUpgradePromptService: MockProxy<PremiumUpgradePromptService>;
    let emitted: jest.SpyInstance;

    const clickArchiveUpgrade = () => {
      fixture.detectChanges();
      fixture.nativeElement.querySelector('button[biticonbutton="bwi-ellipsis-v"]').click();
      fixture.detectChanges();

      const archiveUpgrade = Array.from(
        overlayContainer.getContainerElement().querySelectorAll<HTMLButtonElement>("button"),
      ).find((button) => button.querySelector("app-premium-badge"));
      expect(archiveUpgrade).toBeTruthy();

      archiveUpgrade!.click();
    };

    beforeEach(() => {
      // A full row renders the item icon and the badge's `*appNotPremium`, which read these.
      Object.assign(TestBed.inject(EnvironmentService), {
        environment$: of(mock<Environment>({ getIconsUrl: () => "" })),
      });
      Object.assign(TestBed.inject(AccountService), { activeAccount$: of(null) });

      const cipher = new CipherView();
      cipher.id = "cipher-1";
      cipher.name = "Login";
      cipher.type = CipherType.Login;
      cipher.login = new LoginView();
      cipher.deletedDate = null;
      cipher.archivedDate = null;

      component.cipher = cipher;
      component.disabled = false;
      component.userCanArchive = false;

      premiumUpgradeNudgeService = TestBed.inject(
        PremiumUpgradeNudgeService,
      ) as MockProxy<PremiumUpgradeNudgeService>;
      premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);
      premiumUpgradePromptService = TestBed.inject(
        PremiumUpgradePromptService,
      ) as MockProxy<PremiumUpgradePromptService>;
      emitted = jest.spyOn(component.onEvent, "emit");
    });

    it("prompts from the badge with feature-based upgrade paths off", () => {
      clickArchiveUpgrade();

      expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalled();
      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
    });

    it("opens the archive nudge with feature-based upgrade paths on", () => {
      upgradePathsFlag = true;
      fixture = TestBed.createComponent(VaultCipherRowComponent);
      fixture.componentInstance.cipher = component.cipher;
      fixture.componentInstance.userCanArchive = false;
      component = fixture.componentInstance;
      emitted = jest.spyOn(component.onEvent, "emit");

      clickArchiveUpgrade();

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
        ARCHIVE_NUDGE_OPTIONS,
      );
      expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
    });

    it("archives the item when the nudge reports Premium", async () => {
      premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(true);

      await component["onArchiveUpgrade"]();

      expect(emitted).toHaveBeenCalledWith({ type: "archive", items: [component.cipher] });
    });

    it("does not archive the item when the nudge is shown", async () => {
      await component["onArchiveUpgrade"]();

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
        ARCHIVE_NUDGE_OPTIONS,
      );
      expect(emitted).not.toHaveBeenCalled();
    });
  });

  describe("showAssignToCollections", () => {
    let archivedCipher: CipherView;

    beforeEach(() => {
      archivedCipher = new CipherView();
      archivedCipher.id = "cipher-1";
      archivedCipher.name = "Test Cipher";
      archivedCipher.type = CipherType.Login;
      archivedCipher.organizationId = "org-1";
      archivedCipher.deletedDate = null;
      archivedCipher.archivedDate = new Date();

      component.cipher = archivedCipher;
      component.organizations = [{ id: "org-1" } as any];
      component.canAssignCollections = true;
      component.disabled = false;
    });

    it("returns true when cipher is archived and conditions are met", () => {
      expect(component["showAssignToCollections"]).toBe(true);
    });

    it("returns false when cipher is deleted", () => {
      archivedCipher.deletedDate = new Date();

      expect(component["showAssignToCollections"]).toBe(false);
    });

    it("returns false when user cannot assign collections", () => {
      component.canAssignCollections = false;

      expect(component["showAssignToCollections"]).toBe(false);
    });

    it("returns false when there are no organizations", () => {
      component.organizations = [];

      expect(component["showAssignToCollections"]).toBeFalsy();
    });
  });

  describe("showFavorite", () => {
    let cipher: CipherView;

    beforeEach(() => {
      cipher = new CipherView();
      cipher.id = "cipher-1";
      cipher.name = "Test Cipher";
      cipher.type = CipherType.Login;
      cipher.deletedDate = null;
      cipher.archivedDate = null;

      component.cipher = cipher;
      component.viewingOrgVault = false;
    });

    it("returns true in the individual vault", () => {
      expect(component["showFavorite"]).toBe(true);
    });

    it("returns false when viewing the org vault", () => {
      component.viewingOrgVault = true;

      expect(component["showFavorite"]).toBe(false);
    });

    it("returns false when cipher is deleted", () => {
      cipher.deletedDate = new Date();

      expect(component["showFavorite"]).toBe(false);
    });

    it("returns false when cipher is archived and user cannot archive", () => {
      cipher.archivedDate = new Date();
      component.userCanArchive = false;

      expect(component["showFavorite"]).toBe(false);
    });
  });

  describe("lease badge slot (VAULT_ROW_LEASE_BADGE)", () => {
    async function setupBadge(provideBadge: boolean): Promise<void> {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        declarations: [VaultCipherRowComponent],
        imports: [
          CommonModule,
          RouterModule.forRoot([]),
          MenuModule,
          IconButtonModule,
          JslibModule,
          OrganizationNameBadgeComponent,
          PremiumBadgeComponent,
          ShareLinkMenuItemDirective,
          TestLeaseBadgeComponent,
          VaultItemCopyActionsComponent,
        ],
        providers: [
          { provide: LogService, useValue: mock<LogService>() },
          { provide: I18nService, useValue: { t: (key: string) => key } },
          {
            provide: EnvironmentService,
            useValue: { environment$: new BehaviorSubject({}).asObservable() },
          },
          {
            provide: DomainSettingsService,
            useValue: { showFavicons$: new BehaviorSubject(false).asObservable() },
          },
          { provide: CopyCipherFieldService, useValue: mock<CopyCipherFieldService>() },
          { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
          { provide: RevealedCipherService, useValue: { revealed$: () => of(new Map()) } },
          { provide: CipherService, useValue: mock<CipherService>() },
          { provide: PremiumUpgradePromptService, useValue: mock<PremiumUpgradePromptService>() },
          { provide: PremiumUpgradeNudgeService, useValue: mock<PremiumUpgradeNudgeService>() },
          {
            provide: ConfigService,
            useValue: { getFeatureFlag$: jest.fn().mockImplementation(getFeatureFlag$) },
          },
          {
            provide: BillingAccountProfileStateService,
            useValue: mock<BillingAccountProfileStateService>(),
          },
          { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
          {
            provide: ShareLinkService,
            useValue: { cipherCanBeShared$: () => of(false) },
          },
          {
            provide: VaultCopyButtonsService,
            useValue: { showQuickCopyActions$: new BehaviorSubject(false).asObservable() },
          },
          {
            provide: ShareLinkService,
            useValue: { cipherCanBeShared$: () => of(false) },
          },
          ...(provideBadge
            ? [{ provide: VAULT_ROW_LEASE_BADGE, useValue: TestLeaseBadgeComponent }]
            : []),
        ],
      }).compileComponents();

      fixture = TestBed.createComponent(VaultCipherRowComponent);
      component = fixture.componentInstance;

      const cipher = new CipherView();
      cipher.id = "cipher-1";
      cipher.name = "Test Login";
      cipher.type = CipherType.Login;
      cipher.login = new LoginView();
      component.cipher = cipher;
      component.organizations = [];
      component.collections = [];
      // The badge lives in the Controlled access column, which the table shows only when the
      // seam is provided.
      component.showControlledAccess = provideBadge;
      fixture.detectChanges();
    }

    it("injects null and renders no badge when the host provides none", async () => {
      await setupBadge(false);

      expect(component["leaseBadge"]).toBeNull();
      expect(fixture.debugElement.query(By.directive(TestLeaseBadgeComponent))).toBeNull();
    });

    it("renders the host badge in the Controlled access column with the row's cipher", async () => {
      await setupBadge(true);

      expect(component["leaseBadge"]).toBe(TestLeaseBadgeComponent);
      const badge = fixture.debugElement.query(By.directive(TestLeaseBadgeComponent));
      expect(badge).not.toBeNull();
      expect((badge.componentInstance as TestLeaseBadgeComponent).cipher()).toBe(component.cipher);
    });
  });
});
