import { CommonModule } from "@angular/common";
import { ChangeDetectionStrategy, Component, input, NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed, fakeAsync, tick } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

// eslint-disable-next-line no-restricted-imports
import { CollectionService } from "@bitwarden/admin-console/common";
import { JslibModule } from "@bitwarden/angular/jslib.module";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService, Account } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { RiskCategory } from "@bitwarden/common/dirt/vault-health/models";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ChangeLoginPasswordService } from "@bitwarden/common/vault/abstractions/change-login-password.service";
import { CipherRiskService } from "@bitwarden/common/vault/abstractions/cipher-risk.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";
import { ViewPasswordHistoryService } from "@bitwarden/common/vault/abstractions/view-password-history.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CardView } from "@bitwarden/common/vault/models/view/card.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { SecurityTask, SecurityTaskType, TaskService } from "@bitwarden/common/vault/tasks";

import { CIPHER_VIEW_BANNER } from "../tokens/cipher-view-banner.token";

import { CipherViewComponent } from "./cipher-view.component";

/** Stand-in for a host-provided banner; captures the inputs the slot passes through. */
@Component({
  selector: "test-cipher-view-banner",
  template: "<div data-testid='test-banner'></div>",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class TestBannerComponent {
  readonly cipher = input<CipherView>();
  readonly isAdminConsole = input(false);
}

describe("CipherViewComponent", () => {
  let component: CipherViewComponent;
  let fixture: ComponentFixture<CipherViewComponent>;

  // Mock services
  let mockAccountService: AccountService;
  let mockOrganizationService: OrganizationService;
  let mockCollectionService: CollectionService;
  let mockFolderService: FolderService;
  let mockTaskService: TaskService;
  let mockPlatformUtilsService: PlatformUtilsService;
  let mockChangeLoginPasswordService: ChangeLoginPasswordService;
  let mockCipherService: CipherService;
  let mockViewPasswordHistoryService: ViewPasswordHistoryService;
  let mockI18nService: I18nService;
  let mockLogService: LogService;
  let mockCipherRiskService: CipherRiskService;
  let mockBillingAccountProfileStateService: BillingAccountProfileStateService;
  let mockVaultSettingsService: VaultSettingsService;
  let showAtRiskPasswordNotifications$: BehaviorSubject<boolean>;

  // Mock data
  let hasPremiumFromAnySource$: BehaviorSubject<boolean>;
  let activeAccount$: BehaviorSubject<Account>;

  beforeEach(async () => {
    // Setup mock observables
    activeAccount$ = new BehaviorSubject({
      id: "test-user-id",
      email: "test@example.com",
    } as Account);

    hasPremiumFromAnySource$ = new BehaviorSubject(true);

    // Create service mocks
    mockAccountService = mock<AccountService>();
    mockAccountService.activeAccount$ = activeAccount$;

    mockOrganizationService = mock<OrganizationService>();
    mockCollectionService = mock<CollectionService>();
    mockFolderService = mock<FolderService>();
    mockTaskService = mock<TaskService>();
    mockPlatformUtilsService = mock<PlatformUtilsService>();
    mockChangeLoginPasswordService = mock<ChangeLoginPasswordService>();
    mockCipherService = mock<CipherService>();
    mockViewPasswordHistoryService = mock<ViewPasswordHistoryService>();
    mockI18nService = mock<I18nService>({
      t: (key: string) => key,
    });
    mockLogService = mock<LogService>();
    mockCipherRiskService = mock<CipherRiskService>();

    mockBillingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    mockBillingAccountProfileStateService.hasPremiumFromAnySource$ = jest
      .fn()
      .mockReturnValue(hasPremiumFromAnySource$);

    showAtRiskPasswordNotifications$ = new BehaviorSubject(true);
    mockVaultSettingsService = mock<VaultSettingsService>();
    mockVaultSettingsService.showAtRiskPasswordNotifications$ = showAtRiskPasswordNotifications$;

    await TestBed.configureTestingModule({
      imports: [CipherViewComponent],
      providers: [
        { provide: AccountService, useValue: mockAccountService },
        { provide: OrganizationService, useValue: mockOrganizationService },
        { provide: CollectionService, useValue: mockCollectionService },
        { provide: FolderService, useValue: mockFolderService },
        { provide: TaskService, useValue: mockTaskService },
        { provide: PlatformUtilsService, useValue: mockPlatformUtilsService },
        { provide: ChangeLoginPasswordService, useValue: mockChangeLoginPasswordService },
        { provide: CipherService, useValue: mockCipherService },
        { provide: ViewPasswordHistoryService, useValue: mockViewPasswordHistoryService },
        { provide: I18nService, useValue: mockI18nService },
        { provide: LogService, useValue: mockLogService },
        { provide: CipherRiskService, useValue: mockCipherRiskService },
        {
          provide: BillingAccountProfileStateService,
          useValue: mockBillingAccountProfileStateService,
        },
        { provide: VaultSettingsService, useValue: mockVaultSettingsService },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      // Override the component template to avoid rendering child components
      // Allows testing component logic without
      // needing to provide dependencies for all child components.
      .overrideComponent(CipherViewComponent, {
        set: {
          template: "<div>{{ passwordIsAtRisk() }}</div>",
          imports: [],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(CipherViewComponent);
    component = fixture.componentInstance;
  });

  describe("banner slot (CIPHER_VIEW_BANNER)", () => {
    const BANNER_TEMPLATE = /* HTML */ `
      @if (bannerComponent) {
      <ng-container
        *ngComponentOutlet="
            bannerComponent;
            inputs: {
              cipher: cipher(),
              isAdminConsole: isAdminConsole(),
            }
          "
      />
      }
    `;

    async function setupBanner(provideBanner: boolean): Promise<void> {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        imports: [CipherViewComponent],
        providers: [
          { provide: AccountService, useValue: mockAccountService },
          { provide: OrganizationService, useValue: mockOrganizationService },
          { provide: CollectionService, useValue: mockCollectionService },
          { provide: FolderService, useValue: mockFolderService },
          { provide: TaskService, useValue: mockTaskService },
          { provide: PlatformUtilsService, useValue: mockPlatformUtilsService },
          { provide: ChangeLoginPasswordService, useValue: mockChangeLoginPasswordService },
          { provide: CipherService, useValue: mockCipherService },
          { provide: ViewPasswordHistoryService, useValue: mockViewPasswordHistoryService },
          { provide: I18nService, useValue: mockI18nService },
          { provide: LogService, useValue: mockLogService },
          { provide: CipherRiskService, useValue: mockCipherRiskService },
          {
            provide: BillingAccountProfileStateService,
            useValue: mockBillingAccountProfileStateService,
          },
          { provide: VaultSettingsService, useValue: mockVaultSettingsService },
          ...(provideBanner
            ? [{ provide: CIPHER_VIEW_BANNER, useValue: TestBannerComponent }]
            : []),
        ],
        schemas: [NO_ERRORS_SCHEMA],
      })
        .overrideComponent(CipherViewComponent, {
          set: { template: BANNER_TEMPLATE, imports: [CommonModule, TestBannerComponent] },
        })
        .compileComponents();

      fixture = TestBed.createComponent(CipherViewComponent);
      component = fixture.componentInstance;
    }

    it("injects null and renders no banner when the host provides none", async () => {
      await setupBanner(false);
      const cipher = new CipherView();
      cipher.id = "cipher-id";
      fixture.componentRef.setInput("cipher", cipher);
      fixture.detectChanges();

      expect(component["bannerComponent"]).toBeNull();
      expect(fixture.debugElement.query(By.directive(TestBannerComponent))).toBeNull();
    });

    it("renders the host banner with the cipher provided directly", async () => {
      await setupBanner(true);
      const cipher = new CipherView();
      cipher.id = "cipher-id";
      cipher.partial = true;
      fixture.componentRef.setInput("cipher", cipher);
      fixture.detectChanges();

      expect(component["bannerComponent"]).toBe(TestBannerComponent);
      const banner = fixture.debugElement.query(By.directive(TestBannerComponent));
      expect(banner).not.toBeNull();
      const instance = banner.componentInstance as TestBannerComponent;
      expect(instance.cipher()).toBe(cipher);
    });
  });

  describe("card order in the real template", () => {
    async function setupRealTemplate(provideBanner: boolean): Promise<void> {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        imports: [CipherViewComponent],
        providers: [
          { provide: AccountService, useValue: mockAccountService },
          { provide: OrganizationService, useValue: mockOrganizationService },
          { provide: CollectionService, useValue: mockCollectionService },
          { provide: FolderService, useValue: mockFolderService },
          { provide: TaskService, useValue: mockTaskService },
          { provide: PlatformUtilsService, useValue: mockPlatformUtilsService },
          { provide: ChangeLoginPasswordService, useValue: mockChangeLoginPasswordService },
          { provide: CipherService, useValue: mockCipherService },
          { provide: ViewPasswordHistoryService, useValue: mockViewPasswordHistoryService },
          { provide: I18nService, useValue: mockI18nService },
          { provide: LogService, useValue: mockLogService },
          { provide: CipherRiskService, useValue: mockCipherRiskService },
          {
            provide: BillingAccountProfileStateService,
            useValue: mockBillingAccountProfileStateService,
          },
          { provide: VaultSettingsService, useValue: mockVaultSettingsService },
          ...(provideBanner
            ? [{ provide: CIPHER_VIEW_BANNER, useValue: TestBannerComponent }]
            : []),
        ],
        schemas: [NO_ERRORS_SCHEMA],
      })
        // A standalone component resolves `schemas` from its own metadata, not the TestBed module.
        .overrideComponent(CipherViewComponent, {
          set: {
            imports: [CommonModule, JslibModule, TestBannerComponent],
            schemas: [NO_ERRORS_SCHEMA],
          },
        })
        .compileComponents();

      fixture = TestBed.createComponent(CipherViewComponent);
      component = fixture.componentInstance;
    }

    function loginCipher(): CipherView {
      const cipher = new CipherView();
      cipher.id = "cipher-id";
      cipher.name = "Test Login";
      cipher.type = CipherType.Login;
      cipher.login.username = "ada";
      cipher.login.uris = [{ uri: "https://example.com" } as LoginUriView];
      return cipher;
    }

    const SECTIONS = [
      "bit-callout",
      "app-item-details-v2",
      "test-cipher-view-banner",
      "app-login-credentials-view",
      "app-autofill-options-view",
      "app-item-history-v2",
    ].join(",");

    function renderedSections(): string[] {
      return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll(SECTIONS)).map(
        (element) => element.tagName.toLowerCase(),
      );
    }

    it("renders the gated banner between the item details and the login credentials", async () => {
      await setupRealTemplate(true);
      fixture.componentRef.setInput("cipher", loginCipher());
      fixture.detectChanges();

      expect(renderedSections()).toEqual([
        "app-item-details-v2",
        "test-cipher-view-banner",
        "app-login-credentials-view",
        "app-autofill-options-view",
        "app-item-history-v2",
      ]);
    });

    it("renders no banner and an unchanged order for an ordinary cipher", async () => {
      await setupRealTemplate(false);
      fixture.componentRef.setInput("cipher", loginCipher());
      fixture.detectChanges();

      expect(renderedSections()).toEqual([
        "app-item-details-v2",
        "app-login-credentials-view",
        "app-autofill-options-view",
        "app-item-history-v2",
      ]);
    });

    it("hands the banner the cipher and isAdminConsole", async () => {
      await setupRealTemplate(true);
      const cipher = loginCipher();
      fixture.componentRef.setInput("cipher", cipher);
      fixture.componentRef.setInput("isAdminConsole", true);
      fixture.detectChanges();

      const banner = fixture.debugElement.query(By.directive(TestBannerComponent))
        .componentInstance as TestBannerComponent;
      expect(banner.cipher()).toBe(cipher);
      expect(banner.isAdminConsole()).toBe(true);
    });

    it("keeps the general vault callouts above the item details", async () => {
      await setupRealTemplate(true);
      const cipher = new CipherView();
      cipher.id = "cipher-id";
      cipher.name = "Expired card";
      cipher.type = CipherType.Card;
      cipher.card.cardholderName = "Ada Lovelace";
      cipher.card.expMonth = "1";
      cipher.card.expYear = "2020";
      fixture.componentRef.setInput("cipher", cipher);
      fixture.detectChanges();

      expect(renderedSections()).toEqual([
        "bit-callout",
        "app-item-details-v2",
        "test-cipher-view-banner",
        "app-item-history-v2",
      ]);
    });
  });

  describe("passwordIsAtRisk signal", () => {
    // Helper to create a cipher view with login credentials
    const createLoginCipherView = (): CipherView => {
      const cipher = new CipherView();
      cipher.id = "cipher-id";
      cipher.name = "Test Login";
      cipher.type = CipherType.Login;
      cipher.edit = true;
      cipher.organizationId = undefined;
      // Set up login with password so hasLoginPassword returns true
      cipher.login = { password: "test-password" } as any;
      return cipher;
    };

    beforeEach(() => {
      // Reset observables to default values for this test suite
      hasPremiumFromAnySource$.next(true);

      // Setup default mock for computeCipherRiskForUser (individual tests can override)
      mockCipherRiskService.computeCipherRiskForUser = jest.fn().mockResolvedValue({
        password_strength: 4,
        exposed_result: { type: "NotFound" },
        reuse_count: 1,
      });

      // Recreate the fixture for each test in this suite.
      // This ensures that the signal's observable subscribes with the correct
      // initial state
      fixture = TestBed.createComponent(CipherViewComponent);
      component = fixture.componentInstance;
    });

    it("returns false when cipher has no login password", fakeAsync(() => {
      const cipher = createLoginCipherView();
      cipher.login = {} as any; // No password

      fixture.componentRef.setInput("cipher", cipher);
      fixture.detectChanges();
      tick();

      expect(mockCipherRiskService.computeCipherRiskForUser).not.toHaveBeenCalled();
      expect(component.passwordIsAtRisk()).toBe(false);
    }));

    it("returns false when user does not have edit access", fakeAsync(() => {
      const cipher = createLoginCipherView();
      cipher.edit = false;

      fixture.componentRef.setInput("cipher", cipher);
      fixture.detectChanges();
      tick();

      expect(mockCipherRiskService.computeCipherRiskForUser).not.toHaveBeenCalled();
      expect(component.passwordIsAtRisk()).toBe(false);
    }));

    it("returns false when cipher is deleted", fakeAsync(() => {
      const cipher = createLoginCipherView();
      cipher.deletedDate = new Date();

      fixture.componentRef.setInput("cipher", cipher);
      fixture.detectChanges();
      tick();

      expect(mockCipherRiskService.computeCipherRiskForUser).not.toHaveBeenCalled();
      expect(component.passwordIsAtRisk()).toBe(false);
    }));

    describe("organization-owned ciphers", () => {
      const renderOrgCipher = (tasks: Partial<SecurityTask>[]) => {
        jest
          .mocked(mockCipherService.ciphers$)
          .mockReturnValue(of({ "cipher-id": { edit: true, viewPassword: true } } as any));
        jest.mocked(mockTaskService.pendingTasks$).mockReturnValue(of(tasks as SecurityTask[]));

        const cipher = createLoginCipherView();
        cipher.organizationId = "org-id";
        fixture.componentRef.setInput("cipher", cipher);
        fixture.detectChanges();
        tick();
      };

      it("skips the risk check without a pending change-password task", fakeAsync(() => {
        renderOrgCipher([]);

        expect(mockCipherRiskService.computeCipherRiskForUser).not.toHaveBeenCalled();
        expect(component.passwordRiskCategory()).toBeNull();
      }));

      it("categorizes the password when a task is pending, regardless of premium", fakeAsync(() => {
        hasPremiumFromAnySource$.next(false);
        mockCipherRiskService.computeCipherRiskForUser = jest.fn().mockResolvedValue({
          password_strength: 4,
          exposed_result: { type: "NotFound" },
          reuse_count: 2,
        });

        renderOrgCipher([
          { cipherId: "cipher-id", type: SecurityTaskType.UpdateAtRiskCredential } as any,
        ]);

        expect(mockCipherRiskService.computeCipherRiskForUser).toHaveBeenCalled();
        expect(component.passwordRiskCategory()).toBe(RiskCategory.Reused);
      }));
    });

    it("returns false when user is not premium", fakeAsync(() => {
      hasPremiumFromAnySource$.next(false);

      const cipher = createLoginCipherView();
      fixture.componentRef.setInput("cipher", cipher);
      fixture.detectChanges();
      tick();

      expect(mockCipherRiskService.computeCipherRiskForUser).not.toHaveBeenCalled();
      expect(component.passwordIsAtRisk()).toBe(false);
    }));

    it("returns true when password is weak", fakeAsync(() => {
      // Setup mock to return weak password
      const mockRiskyResult = {
        password_strength: 2, // Weak password (< 3)
        exposed_result: { type: "NotFound" },
        reuse_count: 1,
      };
      mockCipherRiskService.computeCipherRiskForUser = jest.fn().mockResolvedValue(mockRiskyResult);

      const cipher = createLoginCipherView();
      fixture.componentRef.setInput("cipher", cipher);
      fixture.detectChanges();

      // Initial value should be false (from startWith(false))
      expect(component.passwordIsAtRisk()).toBe(false);

      // Wait for async operations to complete
      tick();
      fixture.detectChanges();

      // After async completes, should reflect the weak password
      expect(mockCipherRiskService.computeCipherRiskForUser).toHaveBeenCalled();
      expect(component.passwordIsAtRisk()).toBe(true);
      expect(component.passwordRiskCategory()).toBe(RiskCategory.Weak);
    }));

    it.each([
      {
        desc: "exposed over weak and reused",
        result: {
          password_strength: 1,
          exposed_result: { type: "Found", value: 3 },
          reuse_count: 2,
        },
        expected: RiskCategory.Exposed,
      },
      {
        desc: "reused when only reused",
        result: { password_strength: 4, exposed_result: { type: "NotFound" }, reuse_count: 2 },
        expected: RiskCategory.Reused,
      },
    ])("sets the risk category to $desc", ({ result, expected }) => {
      return fakeAsync(() => {
        mockCipherRiskService.computeCipherRiskForUser = jest.fn().mockResolvedValue(result);

        fixture.componentRef.setInput("cipher", createLoginCipherView());
        fixture.detectChanges();
        tick();

        expect(component.passwordRiskCategory()).toBe(expected);
      })();
    });

    it("returns false when password is strong and not exposed", fakeAsync(() => {
      // Setup mock to return safe password
      const mockSafeResult = {
        password_strength: 4, // Strong password
        exposed_result: { type: "NotFound" }, // Not exposed
        reuse_count: 1, // Not reused
      };
      mockCipherRiskService.computeCipherRiskForUser = jest.fn().mockResolvedValue(mockSafeResult);

      const cipher = createLoginCipherView();
      fixture.componentRef.setInput("cipher", cipher);
      fixture.detectChanges();

      // Initial value should be false
      expect(component.passwordIsAtRisk()).toBe(false);

      // Wait for async operations to complete
      tick();
      fixture.detectChanges();

      // Should remain false for safe password
      expect(mockCipherRiskService.computeCipherRiskForUser).toHaveBeenCalled();
      expect(component.passwordIsAtRisk()).toBe(false);
    }));
  });

  describe("cardIsExpired", () => {
    const createCard = (expYear: string): CipherView => {
      const cipher = new CipherView();
      cipher.id = "cipher-id";
      cipher.type = CipherType.Card;
      cipher.card = Object.assign(new CardView(), { expMonth: "1", expYear });
      return cipher;
    };

    beforeEach(() => {
      fixture = TestBed.createComponent(CipherViewComponent);
      component = fixture.componentInstance;
    });

    it("flags an expired card", () => {
      fixture.componentRef.setInput("cipher", createCard("1999"));

      expect(component.cardIsExpired()).toBe(true);
    });

    it("does not flag a card that has not expired", () => {
      fixture.componentRef.setInput("cipher", createCard(String(new Date().getFullYear() + 5)));

      expect(component.cardIsExpired()).toBe(false);
    });

    it("does not flag an expired card when the host hides the warning", () => {
      fixture.componentRef.setInput("cipher", createCard("1999"));
      fixture.componentRef.setInput("hideExpiredCardWarning", true);

      expect(component.cardIsExpired()).toBe(false);
    });
  });

  describe("showChangePasswordLink", () => {
    // Helper: cipher with a login URI so hasLoginUri() returns true
    const createCipherWithUri = (): CipherView => {
      const cipher = new CipherView();
      cipher.id = "cipher-id";
      cipher.type = CipherType.Login;
      cipher.edit = true;
      cipher.login = {
        password: "pw",
        hasUris: true,
        uris: [{ uri: "https://example.com" } as any],
      } as any;
      return cipher;
    };

    beforeEach(() => {
      fixture = TestBed.createComponent(CipherViewComponent);
      component = fixture.componentInstance;
    });

    it("returns false when cipher has no login URI", fakeAsync(() => {
      const cipher = new CipherView();
      cipher.type = CipherType.Login;
      cipher.login = { hasUris: false, uris: [] } as any;
      fixture.componentRef.setInput("cipher", cipher);
      fixture.detectChanges();
      tick();

      expect(component.showChangePasswordLink()).toBe(false);
    }));

    it("returns true when cipher has URI and passwordIsAtRisk and notifications enabled", fakeAsync(() => {
      showAtRiskPasswordNotifications$.next(true);

      // Make passwordIsAtRisk return true via weak password risk result
      mockCipherRiskService.computeCipherRiskForUser = jest.fn().mockResolvedValue({
        password_strength: 1,
        exposed_result: { type: "NotFound" },
        reuse_count: 1,
      });

      const cipher = createCipherWithUri();
      fixture.componentRef.setInput("cipher", cipher);
      fixture.detectChanges();
      tick();
      fixture.detectChanges();

      expect(component.showChangePasswordLink()).toBe(true);
    }));

    it("returns false when passwordIsAtRisk but notifications are disabled", fakeAsync(() => {
      showAtRiskPasswordNotifications$.next(false);

      mockCipherRiskService.computeCipherRiskForUser = jest.fn().mockResolvedValue({
        password_strength: 1,
        exposed_result: { type: "NotFound" },
        reuse_count: 1,
      });

      const cipher = createCipherWithUri();
      // No pending task so hadPendingChangePasswordTask stays false
      fixture.componentRef.setInput("cipher", cipher);
      fixture.detectChanges();
      tick();
      fixture.detectChanges();

      expect(component.showChangePasswordLink()).toBe(false);
    }));
  });

  describe("showTotpUpgradeCallout", () => {
    it("is true for the user's own item", () => {
      expect(component["showTotpUpgradeCallout"]()).toBe(true);
    });

    it("is false in the emergency-access view", () => {
      fixture.componentRef.setInput("emergencyAccessId", "emergency-access-id");

      expect(component["showTotpUpgradeCallout"]()).toBe(false);
    });

    it("is false in the Send view", () => {
      fixture.componentRef.setInput("hasAnonymousPremium", true);

      expect(component["showTotpUpgradeCallout"]()).toBe(false);
    });
  });
});
