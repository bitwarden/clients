import { signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { Router, RouterModule } from "@angular/router";
import { mock } from "jest-mock-extended";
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

import { ARCHIVE_ROUTE, FOLDERS_ROUTE, TRASH_ROUTE } from "../../models/vault-scope";
import { ARCHIVE_NUDGE_OPTIONS } from "../../premium-upgrade-nudge-options";
import { VaultNavTreeService } from "../../services/vault-nav-tree.service";

import { VaultManageNavComponent } from "./vault-manage-nav.component";

global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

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

describe("VaultManageNavComponent", () => {
  const userId = "user-id" as UserId;

  let fixture: ComponentFixture<VaultManageNavComponent>;
  let router: Router;

  const canArchive$ = new BehaviorSubject<boolean>(true);
  const archivedCiphers$ = new BehaviorSubject<unknown[]>([]);
  const upgradePathsFlag$ = new BehaviorSubject<boolean>(false);
  const treeEnabled = signal(false);

  const i18nService = mock<I18nService>();
  const cipherArchiveService = mock<CipherArchiveService>();
  const premiumUpgradePromptService = mock<PremiumUpgradePromptService>();
  const premiumUpgradeNudgeService = mock<PremiumUpgradeNudgeService>();
  const configService = mock<ConfigService>();

  const navItem = (text: string) =>
    fixture.debugElement
      .queryAll(By.css("bit-nav-item"))
      .find((el) => el.componentInstance.text() === text);

  const clickNavItem = (text: string) =>
    navItem(text).nativeElement.querySelector("button, a")?.dispatchEvent(new MouseEvent("click"));

  beforeEach(async () => {
    jest.clearAllMocks();
    canArchive$.next(true);
    archivedCiphers$.next([]);
    upgradePathsFlag$.next(false);
    treeEnabled.set(false);

    configService.getFeatureFlag$.mockImplementation((flag) =>
      flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths
        ? (upgradePathsFlag$ as never)
        : (of(false) as never),
    );
    premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);

    i18nService.t.mockImplementation((key: string) => key);
    cipherArchiveService.userCanArchive$.mockReturnValue(canArchive$);
    cipherArchiveService.archivedCiphers$.mockReturnValue(archivedCiphers$ as never);

    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: userId } as Account);

    await TestBed.configureTestingModule({
      imports: [
        VaultManageNavComponent,
        NavigationModule,
        // Real routes so `archiveActive` can be exercised by navigating rather than by stubbing
        // the router state it reads.
        RouterModule.forRoot([
          { path: `vault/${ARCHIVE_ROUTE}`, children: [] },
          { path: `vault/${TRASH_ROUTE}`, children: [] },
          { path: FOLDERS_ROUTE, children: [] },
          { path: `${FOLDERS_ROUTE}/:folderId`, children: [] },
        ]),
      ],
      providers: [
        { provide: AccountService, useValue: accountService },
        { provide: I18nService, useValue: i18nService },
        { provide: CipherArchiveService, useValue: cipherArchiveService },
        { provide: PremiumUpgradePromptService, useValue: premiumUpgradePromptService },
        { provide: PremiumUpgradeNudgeService, useValue: premiumUpgradeNudgeService },
        { provide: ConfigService, useValue: configService },
        { provide: VaultNavTreeService, useValue: { enabled: treeEnabled } },
        {
          provide: BillingAccountProfileStateService,
          useValue: { hasPremiumFromAnySource$: () => of(false) },
        },
        { provide: GlobalStateProvider, useValue: new FakeGlobalStateProvider() },
      ],
    }).compileComponents();

    // Nav items only render their text when the side nav is expanded.
    TestBed.inject(SideNavService).open.set(true);

    router = TestBed.inject(Router);

    fixture = TestBed.createComponent(VaultManageNavComponent);
    fixture.detectChanges();
  });

  it("renders My folders, Archive and Trash in order", () => {
    const text = fixture.debugElement
      .queryAll(By.css("bit-nav-item"))
      .map((el) => el.componentInstance.text());

    expect(text).toEqual(["myFolders", "archiveNoun", "trash"]);
  });

  it("leaves out My folders when the nav tree is on, since the Folders group replaces it", () => {
    treeEnabled.set(true);
    fixture.detectChanges();

    const text = fixture.debugElement
      .queryAll(By.css("bit-nav-item"))
      .map((el) => el.componentInstance.text());

    expect(text).toEqual(["archiveNoun", "trash"]);
  });

  it("links Trash to the trash vault scope", () => {
    expect(navItem("trash").componentInstance.route()).toEqual(["/vault", TRASH_ROUTE]);
  });

  describe("highlighting My folders", () => {
    const FOLDER_ID = "11111111-1111-4111-8111-111111111111";
    const ariaCurrent = () =>
      navItem("myFolders").nativeElement.querySelector("a")?.getAttribute("aria-current");

    it("is not current away from the folders pages", async () => {
      await router.navigateByUrl(`/vault/${TRASH_ROUTE}`);
      fixture.detectChanges();

      expect(ariaCurrent()).toBeNull();
    });

    it("is current on the My folders list", async () => {
      await router.navigateByUrl(`/${FOLDERS_ROUTE}`);
      fixture.detectChanges();

      expect(ariaCurrent()).toBe("page");
    });

    it("stays current on a folder's page", async () => {
      await router.navigateByUrl(`/${FOLDERS_ROUTE}/${FOLDER_ID}`);
      fixture.detectChanges();

      expect(ariaCurrent()).toBe("page");
    });
  });

  describe("Archive upgrade path", () => {
    it("prompts to upgrade when a user who cannot archive has nothing archived", async () => {
      const navigate = jest.spyOn(router, "navigate").mockResolvedValue(true);
      canArchive$.next(false);
      fixture.detectChanges();

      clickNavItem("archiveNoun");
      await fixture.whenStable();

      expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });

    it("still navigates to the archive when a user who cannot archive has archived items", async () => {
      const navigate = jest.spyOn(router, "navigate").mockResolvedValue(true);
      canArchive$.next(false);
      archivedCiphers$.next([{}]);
      fixture.detectChanges();

      clickNavItem("archiveNoun");
      await fixture.whenStable();

      expect(navigate).toHaveBeenCalledWith(["/vault", ARCHIVE_ROUTE]);
      expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
    });

    it("badges Archive for a non-premium user", () => {
      expect(fixture.nativeElement.querySelector("button[bit-chip-action]")).toBeNull();

      canArchive$.next(false);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector("button[bit-chip-action]")).not.toBeNull();
    });

    it("does not watch archived ciphers with feature-based upgrade paths off", () => {
      canArchive$.next(false);
      fixture.detectChanges();

      expect(archivedCiphers$.observed).toBe(false);
    });

    it("keeps the Upgrade chip for a user with archived items with feature-based upgrade paths off", () => {
      canArchive$.next(false);
      archivedCiphers$.next([{}]);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector("button[bit-chip-action]")).not.toBeNull();
    });

    it("keeps the Upgrade chip and its prompt with feature-based upgrade paths off", async () => {
      canArchive$.next(false);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector("app-premium-badge")).toBeNull();
      fixture.nativeElement.querySelector("button[bit-chip-action]").click();
      await fixture.whenStable();

      expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalled();
      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
    });

    describe("with feature-based upgrade paths on", () => {
      const premiumBadge = (): HTMLElement | null =>
        fixture.nativeElement.querySelector("app-premium-badge");

      beforeEach(async () => {
        upgradePathsFlag$.next(true);
        canArchive$.next(false);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
      });

      it("opens the archive nudge when the Premium badge is clicked", async () => {
        premiumBadge()!
          .querySelector("app-premium-pill")!
          .dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await fixture.whenStable();

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledTimes(1);
      });

      it("replaces the Upgrade chip with a plain Premium badge", () => {
        expect(fixture.nativeElement.querySelector("button[bit-chip-action]")).toBeNull();
        expect(premiumBadge()).not.toBeNull();
        expect(premiumBadge()!.querySelector("button")).toBeNull();
      });

      it("shows no Premium badge to a user who can archive", () => {
        canArchive$.next(true);
        fixture.detectChanges();

        expect(premiumBadge()).toBeNull();
      });

      it("shows no Premium badge to a user who still has archived items", () => {
        archivedCiphers$.next([{}]);
        fixture.detectChanges();

        expect(premiumBadge()).toBeNull();
        expect(fixture.nativeElement.querySelector("button[bit-chip-action]")).toBeNull();
      });

      it("opens the archive nudge when a user with nothing archived selects Archive", async () => {
        const navigate = jest.spyOn(router, "navigate").mockResolvedValue(true);

        clickNavItem("archiveNoun");
        await fixture.whenStable();

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
          ARCHIVE_NUDGE_OPTIONS,
        );
        expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
      });

      it("navigates to the archive when the nudge reports Premium", async () => {
        const navigate = jest.spyOn(router, "navigate").mockResolvedValue(true);
        premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(true);

        clickNavItem("archiveNoun");
        await fixture.whenStable();

        expect(navigate).toHaveBeenCalledWith(["/vault", ARCHIVE_ROUTE]);
      });

      it("opens the archive without a nudge when the user has archived items", async () => {
        const navigate = jest.spyOn(router, "navigate").mockResolvedValue(true);
        archivedCiphers$.next([{}]);

        clickNavItem("archiveNoun");
        await fixture.whenStable();

        expect(navigate).toHaveBeenCalledWith(["/vault", ARCHIVE_ROUTE]);
        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
      });
    });
  });

  describe("clicking the entry for the page in view", () => {
    // PM-42525.
    const trashWithFilters = `/vault/${TRASH_ROUTE}?vault.sort=name&vault.direction=asc`;

    it("leaves Trash's query params in the URL", async () => {
      await router.navigateByUrl(trashWithFilters);
      fixture.detectChanges();

      clickNavItem("trash");
      await fixture.whenStable();

      expect(router.url).toBe(trashWithFilters);
    });

    it("carries no query params from Trash onto the archive", async () => {
      await router.navigateByUrl(trashWithFilters);
      fixture.detectChanges();

      clickNavItem("archiveNoun");
      await fixture.whenStable();

      expect(router.url).toBe(`/vault/${ARCHIVE_ROUTE}`);
    });

    it("does not re-navigate to the archive from the archive", async () => {
      await router.navigateByUrl(`/vault/${ARCHIVE_ROUTE}?vault.sort=name`);
      fixture.detectChanges();
      const navigate = jest.spyOn(router, "navigate").mockResolvedValue(true);

      clickNavItem("archiveNoun");
      await fixture.whenStable();

      expect(navigate).not.toHaveBeenCalled();
      expect(router.url).toBe(`/vault/${ARCHIVE_ROUTE}?vault.sort=name`);
    });

    it("does not prompt to upgrade when a non-premium user re-clicks the archive", async () => {
      // The early return lands before the upgrade check, so being here already outranks it.
      await router.navigateByUrl(`/vault/${ARCHIVE_ROUTE}`);
      canArchive$.next(false);
      fixture.detectChanges();

      clickNavItem("archiveNoun");
      await fixture.whenStable();

      expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
    });
  });

  it("marks Archive as the current page for assistive technology", async () => {
    // Archive is a button, so `routerLinkActive` never writes `aria-current` for it.
    const ariaCurrent = () =>
      navItem("archiveNoun").nativeElement.querySelector("button")?.getAttribute("aria-current");

    expect(ariaCurrent()).toBeNull();

    await router.navigateByUrl(`/vault/${ARCHIVE_ROUTE}`);
    fixture.detectChanges();

    expect(ariaCurrent()).toBe("page");
  });

  it("highlights Archive only while the archive is the current page", async () => {
    expect(navItem("archiveNoun").componentInstance.forceActiveStyles()).toBe(false);

    await router.navigateByUrl(`/vault/${ARCHIVE_ROUTE}`);
    fixture.detectChanges();

    expect(navItem("archiveNoun").componentInstance.forceActiveStyles()).toBe(true);

    await router.navigateByUrl(`/vault/${TRASH_ROUTE}`);
    fixture.detectChanges();

    expect(navItem("archiveNoun").componentInstance.forceActiveStyles()).toBe(false);
  });
});
