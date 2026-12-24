import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of, Subject } from "rxjs";

import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { I18nPipe } from "@bitwarden/ui-common";
import { CipherRowMenuService, VaultScopeType, VaultCopyButtonsService } from "@bitwarden/vault";

import { VaultListTableComponent } from "./vault-list-table.component";

function cipherView(overrides: Partial<CipherView> = {}): CipherView {
  const cipher = new CipherView();
  cipher.id = "cipher-1";
  cipher.name = "Test";
  cipher.edit = true;
  cipher.favorite = false;
  Object.assign(cipher, overrides);
  return cipher;
}

describe("VaultListTableComponent", () => {
  let fixture: ComponentFixture<VaultListTableComponent<CipherViewLike>>;
  let component: VaultListTableComponent<CipherViewLike>;
  let mockGetRowActions: jest.Mock;
  let cipherArchiveService: MockProxy<CipherArchiveService>;
  let showSubscriptionEndedMessaging$: Subject<boolean>;
  let premiumTrial$: BehaviorSubject<PremiumTrial | null>;
  let configService: MockProxy<ConfigService>;

  async function setup(extraProviders: unknown[] = []) {
    mockGetRowActions = jest.fn(() => []);
    showSubscriptionEndedMessaging$ = new Subject<boolean>();
    premiumTrial$ = new BehaviorSubject<PremiumTrial | null>(null);
    cipherArchiveService = mock<CipherArchiveService>();
    cipherArchiveService.showSubscriptionEndedMessaging$.mockReturnValue(
      showSubscriptionEndedMessaging$,
    );

    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: "user-1" as UserId } as Account);
    configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(true));

    await TestBed.configureTestingModule({
      imports: [VaultListTableComponent],
      providers: [
        { provide: AccountService, useValue: accountService },
        {
          provide: BillingAccountProfileStateService,
          useValue: { premiumTrial$: () => premiumTrial$ },
        },
        { provide: CipherArchiveService, useValue: cipherArchiveService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: PremiumUpgradePromptService, useValue: mock<PremiumUpgradePromptService>() },
        { provide: CipherRowMenuService, useValue: { getRowActions: mockGetRowActions } },
        { provide: ConfigService, useValue: configService },
        {
          provide: VaultCopyButtonsService,
          useValue: { showQuickCopyActions$: of(false) },
        },
        ...extraProviders,
      ],
    })
      .overrideComponent(VaultListTableComponent, {
        set: { imports: [I18nPipe], schemas: [NO_ERRORS_SCHEMA] },
      })
      .compileComponents();

    fixture = TestBed.createComponent(VaultListTableComponent) as ComponentFixture<
      VaultListTableComponent<CipherViewLike>
    >;
    component = fixture.componentInstance;
    fixture.componentRef.setInput("ciphers", []);
  }

  beforeEach(async () => {
    await setup();
  });

  describe("itemAction", () => {
    it("emits a viewCipher event for any cipher", () => {
      const cipher = cipherView();
      const emitted: unknown[] = [];
      component.onEvent.subscribe((e) => emitted.push(e));
      component["itemAction"](cipher);
      expect(emitted).toEqual([{ type: "viewCipher", item: cipher }]);
    });
  });

  describe("copyPresentation", () => {
    // The outer `beforeEach` already stood a component up, so these cases have to tear the module
    // down before re-configuring it with their own setting value.
    const setupWith = async (settingEnabled: boolean) => {
      TestBed.resetTestingModule();
      await setup([
        {
          provide: VaultCopyButtonsService,
          useValue: { showQuickCopyActions$: of(settingEnabled) },
        },
      ]);
    };

    it("expands the copy actions when the setting is on", async () => {
      await setupWith(true);

      expect(component["copyPresentation"]()).toBe("expanded");
    });

    it("stays collapsed when the setting is off", async () => {
      await setupWith(false);

      expect(component["copyPresentation"]()).toBe("collapsed");
    });
  });

  describe("rowActions", () => {
    it("passes the unscoped allCollections input to CipherRowMenuService.getRowActions", () => {
      const scoped = { id: "col-1" } as CollectionView;
      const unscoped = { id: "col-2" } as CollectionView;
      fixture.componentRef.setInput("collections", [scoped]);
      fixture.componentRef.setInput("allCollections", [scoped, unscoped]);

      component["rowActions"]();

      expect(mockGetRowActions).toHaveBeenCalledWith(
        [scoped, unscoped],
        expect.objectContaining({
          edit: expect.any(Function),
          clone: expect.any(Function),
          assignToCollections: expect.any(Function),
        }),
      );
    });
  });

  describe("premium callout", () => {
    it("renders when scope is Archive and subscription has ended", () => {
      fixture.componentRef.setInput("scope", { type: VaultScopeType.Archive });
      showSubscriptionEndedMessaging$.next(true);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css("bit-callout"))).not.toBeNull();
    });

    it("says the subscription ended and offers to restart it for a user with no trial", () => {
      fixture.componentRef.setInput("scope", { type: VaultScopeType.Archive });
      showSubscriptionEndedMessaging$.next(true);
      fixture.detectChanges();

      const callout = fixture.debugElement.query(By.css("bit-callout"));
      expect(callout.nativeElement.title).toBe("premiumSubscriptionEnded");
      expect(callout.nativeElement.textContent).toContain("premiumSubscriptionEndedDesc");
      expect(callout.nativeElement.textContent).toContain("restartPremium");
    });

    it("says the trial ended and offers an upgrade when a reverse Premium trial has ended", () => {
      premiumTrial$.next({
        endDate: new Date(0),
        status: PremiumTrialStatus.Ended,
        daysRemaining: 0,
        lengthDays: 30,
      });
      fixture.componentRef.setInput("scope", { type: VaultScopeType.Archive });
      showSubscriptionEndedMessaging$.next(true);
      fixture.detectChanges();

      const callout = fixture.debugElement.query(By.css("bit-callout"));
      expect(callout.nativeElement.title).toBe("premiumTrialEndedArchiveTitle");
      expect(callout.nativeElement.textContent).toContain("premiumTrialEndedArchiveDesc");
      expect(callout.nativeElement.textContent).toContain("upgradeToPremium");
      expect(callout.nativeElement.textContent).not.toContain("premiumSubscriptionEndedDesc");
      expect(callout.nativeElement.textContent).not.toContain("restartPremium");
    });

    it("is absent when scope is not Archive", () => {
      fixture.componentRef.setInput("scope", { type: VaultScopeType.Trash });
      showSubscriptionEndedMessaging$.next(true);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css("bit-callout"))).toBeNull();
    });

    it("is absent when scope is Archive but subscription is active", () => {
      fixture.componentRef.setInput("scope", { type: VaultScopeType.Archive });
      showSubscriptionEndedMessaging$.next(false);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css("bit-callout"))).toBeNull();
    });
  });

  describe("add cipher button", () => {
    it("renders vault-new-cipher-menu when showAddCipherBtn is true", () => {
      fixture.componentRef.setInput("showAddCipherBtn", true);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css("vault-new-cipher-menu"))).not.toBeNull();
    });

    it("is absent when showAddCipherBtn is false", () => {
      fixture.componentRef.setInput("showAddCipherBtn", false);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css("vault-new-cipher-menu"))).toBeNull();
    });
  });

  describe("import button", () => {
    it("emits onImport when clicked", () => {
      const emit = jest.fn();
      component.onImport.subscribe(emit);
      fixture.componentRef.setInput("showAddCipherBtn", true);
      fixture.detectChanges();

      fixture.debugElement
        .query(By.css("#vault-list-table_button_import"))
        .triggerEventHandler("click", {});

      expect(emit).toHaveBeenCalled();
    });
  });
});
