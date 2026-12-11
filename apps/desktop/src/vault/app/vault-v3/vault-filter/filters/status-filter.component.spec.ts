import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeGlobalStateProvider } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { NavigationModule, SideNavService } from "@bitwarden/components";
import { GlobalStateProvider } from "@bitwarden/state";
import { ARCHIVE_NUDGE_OPTIONS, VaultFilter } from "@bitwarden/vault";

import { StatusFilterComponent } from "./status-filter.component";

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: jest.fn().mockImplementation((query) => ({
    matches: true,
    media: query,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })),
});

describe("StatusFilterComponent", () => {
  const userId = "user-id" as UserId;

  let fixture: ComponentFixture<StatusFilterComponent>;
  let component: StatusFilterComponent;
  let activeFilter: VaultFilter;
  let canArchive$: BehaviorSubject<boolean>;
  let archivedCiphers$: BehaviorSubject<unknown[]>;
  let upgradePathsFlag$: BehaviorSubject<boolean>;
  let premiumUpgradeNudgeService: MockProxy<PremiumUpgradeNudgeService>;
  let premiumUpgradePromptService: MockProxy<PremiumUpgradePromptService>;

  const archiveNavItem = (): HTMLElement => fixture.nativeElement.querySelector("bit-nav-item");
  const premiumBadge = (): HTMLElement | null =>
    fixture.nativeElement.querySelector("app-premium-badge");
  const handleArchiveFilter = () =>
    component["handleArchiveFilter"](new MouseEvent("click", { bubbles: true }));

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    canArchive$ = new BehaviorSubject<boolean>(false);
    archivedCiphers$ = new BehaviorSubject<unknown[]>([]);
    upgradePathsFlag$ = new BehaviorSubject<boolean>(false);

    premiumUpgradeNudgeService = mock<PremiumUpgradeNudgeService>();
    premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);
    premiumUpgradePromptService = mock<PremiumUpgradePromptService>();

    const cipherArchiveService = mock<CipherArchiveService>();
    cipherArchiveService.userCanArchive$.mockReturnValue(canArchive$);
    cipherArchiveService.archivedCiphers$.mockReturnValue(archivedCiphers$ as never);

    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockImplementation((flag) =>
      flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths
        ? (upgradePathsFlag$ as never)
        : (of(false) as never),
    );

    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: userId } as Account);

    await TestBed.configureTestingModule({
      imports: [StatusFilterComponent, NavigationModule],
      providers: [
        { provide: AccountService, useValue: accountService },
        { provide: CipherArchiveService, useValue: cipherArchiveService },
        { provide: ConfigService, useValue: configService },
        { provide: PremiumUpgradeNudgeService, useValue: premiumUpgradeNudgeService },
        { provide: PremiumUpgradePromptService, useValue: premiumUpgradePromptService },
        {
          provide: BillingAccountProfileStateService,
          useValue: { hasPremiumFromAnySource$: () => of(false) },
        },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: GlobalStateProvider, useValue: new FakeGlobalStateProvider() },
      ],
    }).compileComponents();

    // The nav item's end slot only renders while the side nav is open.
    TestBed.inject(SideNavService).open.set(true);

    activeFilter = new VaultFilter();
    fixture = TestBed.createComponent(StatusFilterComponent);
    fixture.componentRef.setInput("activeFilter", activeFilter);
    component = fixture.componentInstance;
    await render();
  });

  describe("with feature-based upgrade paths off", () => {
    it("prompts from the badge when a user who cannot archive has nothing archived", async () => {
      await handleArchiveFilter();

      expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalled();
      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
      expect(activeFilter.isArchived).toBe(false);
    });

    it("does not watch archived ciphers", () => {
      expect(archivedCiphers$.observed).toBe(false);
    });

    it("renders the icon-only badge", () => {
      expect(
        fixture.nativeElement.querySelector("app-premium-badge button[bitIconButton]"),
      ).not.toBeNull();
    });

    it("still badges Archive for a user with archived items", async () => {
      archivedCiphers$.next([{}]);
      await render();

      expect(premiumBadge()).not.toBeNull();
    });
  });

  describe("with feature-based upgrade paths on", () => {
    beforeEach(async () => {
      upgradePathsFlag$.next(true);
      await render();
    });

    it("applies the archive filter when the nudge reports Premium", async () => {
      premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(true);

      await handleArchiveFilter();

      expect(activeFilter.isArchived).toBe(true);
    });

    it("applies the archive filter without a nudge for a user who can archive", async () => {
      canArchive$.next(true);

      await handleArchiveFilter();

      expect(activeFilter.isArchived).toBe(true);
      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
    });

    it("applies the archive filter without a nudge for a user with archived items", async () => {
      archivedCiphers$.next([{}]);

      await handleArchiveFilter();

      expect(activeFilter.isArchived).toBe(true);
      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
    });

    it("opens the archive nudge when the Archive entry is clicked with nothing archived", async () => {
      archiveNavItem().querySelector("button")!.click();
      await fixture.whenStable();

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
        ARCHIVE_NUDGE_OPTIONS,
      );
      expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
      expect(activeFilter.isArchived).toBe(false);
    });

    it("opens the archive nudge when the Premium badge is clicked", async () => {
      premiumBadge()!
        .querySelector("app-premium-pill")!
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await fixture.whenStable();

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
        ARCHIVE_NUDGE_OPTIONS,
      );
    });

    it("shows a plain Premium badge to a free user with an empty archive", () => {
      expect(premiumBadge()).not.toBeNull();
      expect(premiumBadge()!.querySelector("button")).toBeNull();
    });

    it("shows no Premium badge to a user who still has archived items", async () => {
      archivedCiphers$.next([{}]);
      await render();

      expect(premiumBadge()).toBeNull();
    });

    it("shows no Premium badge to a user who can archive", async () => {
      canArchive$.next(true);
      await render();

      expect(premiumBadge()).toBeNull();
    });
  });
});
