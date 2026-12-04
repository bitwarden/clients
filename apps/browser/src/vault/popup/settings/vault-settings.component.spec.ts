import { ChangeDetectionStrategy, Component, DebugElement, input } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideRouter, Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { NudgesService } from "@bitwarden/angular/vault";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { ToastService } from "@bitwarden/components";

import { ArchiveUpgradeNudgeNavigationService } from "../../../billing/popup/services/archive-upgrade-nudge-navigation.service";
import { PopOutComponent } from "../../../platform/popup/components/pop-out.component";
import { PopupHeaderComponent } from "../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../platform/popup/layout/popup-page.component";
import { ImportUpgradeNavigationService } from "../../../tools/popup/settings/import/import-upgrade-navigation.service";

import { VaultSettingsComponent } from "./vault-settings.component";

@Component({
  selector: "popup-header",
  template: `<ng-content></ng-content>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockPopupHeaderComponent {
  readonly pageTitle = input<string>();
  readonly showBackButton = input<boolean>();
}

@Component({
  selector: "popup-page",
  template: `<ng-content></ng-content>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockPopupPageComponent {}

@Component({
  selector: "app-pop-out",
  template: ``,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockPopOutComponent {
  readonly show = input(true);
}

describe("VaultSettingsComponent", () => {
  let component: VaultSettingsComponent;
  let fixture: ComponentFixture<VaultSettingsComponent>;
  let router: Router;
  let mockCipherArchiveService: jest.Mocked<CipherArchiveService>;
  let mockImportUpgradeNavigationService: jest.Mocked<ImportUpgradeNavigationService>;
  let mockArchiveUpgradeNudgeNavigationService: jest.Mocked<ArchiveUpgradeNudgeNavigationService>;

  const mockActiveAccount$ = new BehaviorSubject<{ id: string }>({
    id: "user-id",
  });
  const mockUserCanArchive$ = new BehaviorSubject<boolean>(false);
  const mockArchivedCiphers$ = new BehaviorSubject<CipherView[]>([]);
  const mockShowNudgeBadge$ = new BehaviorSubject<boolean>(false);

  const queryByTestId = (testId: string): DebugElement | null => {
    return fixture.debugElement.query(By.css(`[data-test-id="${testId}"]`));
  };

  const setArchiveState = (canArchive: boolean, archivedItems: CipherView[] = []) => {
    mockUserCanArchive$.next(canArchive);
    mockArchivedCiphers$.next(archivedItems);
    fixture.detectChanges();
  };

  beforeEach(async () => {
    // Reset BehaviorSubjects to initial values
    mockUserCanArchive$.next(false);
    mockArchivedCiphers$.next([]);
    mockShowNudgeBadge$.next(false);

    mockImportUpgradeNavigationService = mock<ImportUpgradeNavigationService>();
    mockArchiveUpgradeNudgeNavigationService = mock<ArchiveUpgradeNudgeNavigationService>();

    mockCipherArchiveService = mock<CipherArchiveService>({
      userCanArchive$: jest.fn().mockReturnValue(mockUserCanArchive$),
      archivedCiphers$: jest.fn().mockReturnValue(mockArchivedCiphers$),
    });

    await TestBed.configureTestingModule({
      imports: [VaultSettingsComponent],
      providers: [
        provideRouter([
          { path: "archive", component: VaultSettingsComponent },
          { path: "premium", component: VaultSettingsComponent },
        ]),
        { provide: SyncService, useValue: mock<SyncService>() },
        { provide: MessagingService, useValue: mock<MessagingService>() },
        { provide: ToastService, useValue: mock<ToastService>() },
        {
          provide: ConfigService,
          useValue: {
            getFeatureFlag$: () => of(false),
            getFeatureFlag: () => Promise.resolve(false),
          },
        },
        { provide: ImportUpgradeNavigationService, useValue: mockImportUpgradeNavigationService },
        {
          provide: ArchiveUpgradeNudgeNavigationService,
          useValue: mockArchiveUpgradeNudgeNavigationService,
        },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: CipherArchiveService, useValue: mockCipherArchiveService },
        {
          provide: NudgesService,
          useValue: { showNudgeBadge$: jest.fn().mockReturnValue(mockShowNudgeBadge$) },
        },

        {
          provide: BillingAccountProfileStateService,
          useValue: mock<BillingAccountProfileStateService>(),
        },
        {
          provide: AccountService,
          useValue: { activeAccount$: mockActiveAccount$ },
        },
      ],
    })
      .overrideComponent(VaultSettingsComponent, {
        remove: {
          imports: [PopupHeaderComponent, PopupPageComponent, PopOutComponent],
        },
        add: {
          imports: [MockPopupHeaderComponent, MockPopupPageComponent, MockPopOutComponent],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(VaultSettingsComponent);
    component = fixture.componentInstance;
    router = TestBed.inject(Router);
    jest.spyOn(router, "navigate");
  });

  describe("archive link", () => {
    it("shows direct archive link when user can archive", () => {
      setArchiveState(true);

      const archiveLink = queryByTestId("archive-link");

      expect(archiveLink?.nativeElement.getAttribute("routerLink")).toBe("/archive");
    });

    it("routes to archive when user has archived items but cannot archive", async () => {
      setArchiveState(false, [{ id: "cipher1" } as CipherView]);

      const premiumArchiveLink = queryByTestId("premium-archive-link");

      premiumArchiveLink?.nativeElement.click();
      await fixture.whenStable();

      expect(router.navigate).toHaveBeenCalledWith(["/archive"]);
    });

    it("prompts for premium when user cannot archive and has no archived items", async () => {
      setArchiveState(false, []);
      const badge = component["premiumBadgeComponent"]();
      jest.spyOn(badge!, "promptForPremium");

      const premiumArchiveLink = queryByTestId("premium-archive-link");

      premiumArchiveLink?.nativeElement.click();
      await fixture.whenStable();

      expect(badge!.promptForPremium).toHaveBeenCalled();
      expect(
        mockArchiveUpgradeNudgeNavigationService.openArchiveWithUpgradeNudge,
      ).not.toHaveBeenCalled();
    });

    describe("with feature-based upgrade paths on", () => {
      beforeEach(() => {
        // Only the rollout flag is on, so gating on any other flag would fail these tests.
        jest
          .spyOn(TestBed.inject(ConfigService), "getFeatureFlag")
          .mockImplementation(
            async (flag: FeatureFlag) => flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths,
          );
      });

      it("opens the archive with the upgrade nudge when user cannot archive and has no archived items", async () => {
        setArchiveState(false, []);
        const badge = component["premiumBadgeComponent"]();
        jest.spyOn(badge!, "promptForPremium");

        queryByTestId("premium-archive-link")?.nativeElement.click();
        await fixture.whenStable();

        expect(
          mockArchiveUpgradeNudgeNavigationService.openArchiveWithUpgradeNudge,
        ).toHaveBeenCalledTimes(1);
        expect(badge!.promptForPremium).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalled();
      });

      it("routes to archive without the nudge when user has archived items but cannot archive", async () => {
        setArchiveState(false, [{ id: "cipher1" } as CipherView]);

        queryByTestId("premium-archive-link")?.nativeElement.click();
        await fixture.whenStable();

        expect(router.navigate).toHaveBeenCalledWith(["/archive"]);
        expect(
          mockArchiveUpgradeNudgeNavigationService.openArchiveWithUpgradeNudge,
        ).not.toHaveBeenCalled();
      });
    });
  });

  describe("archive visibility", () => {
    it("displays archive link when user can archive", () => {
      setArchiveState(true);

      const archiveLink = queryByTestId("archive-link");

      expect(archiveLink).toBeTruthy();
      expect(component["userCanArchive"]()).toBe(true);
    });

    it("shows premium badge when user has no archived items and cannot archive", () => {
      setArchiveState(false, []);

      expect(component["premiumBadgeComponent"]()).toBeTruthy();
      expect(component["userHasArchivedItems"]()).toBe(false);
    });

    it("shows premium badge when user has archived items but cannot archive", () => {
      setArchiveState(false, [{ id: "cipher1" } as CipherView]);

      expect(component["premiumBadgeComponent"]()).toBeTruthy();
      expect(component["userHasArchivedItems"]()).toBe(true);
    });
  });

  describe("import", () => {
    it("navigates to the internal import route when the import upgrade flag is off", async () => {
      const configService = TestBed.inject(ConfigService);
      jest.spyOn(configService, "getFeatureFlag").mockResolvedValue(false);
      (router.navigate as jest.Mock).mockResolvedValue(true);

      await component["import"]();

      expect(router.navigate).toHaveBeenCalledWith(["/import"]);
    });

    it("opens the import picker's own extension tab immediately, with no confirmation, when the import upgrade flag is on", async () => {
      const configService = TestBed.inject(ConfigService);
      jest.spyOn(configService, "getFeatureFlag").mockResolvedValue(true);

      await component["import"]();

      expect(mockImportUpgradeNavigationService.openImportSourceSelectTab).toHaveBeenCalled();
      expect(router.navigate).not.toHaveBeenCalledWith(["/import"]);
    });
  });
});
