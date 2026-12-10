import { ChangeDetectionStrategy, Component, signal, viewChild } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { BitTableV2Component, defineTable, TableDef } from "@bitwarden/components";

import { ARCHIVE_NUDGE_OPTIONS } from "../../premium-upgrade-nudge-options";
import { CopyCipherFieldService } from "../../services/copy-cipher-field.service";

import { VaultItemsTableActionsColumnComponent } from "./vault-items-table-actions-column.component";
import {
  DEFAULT_COPY_PRESENTATION,
  VaultItemsTableCopyPresentation,
} from "./vault-items-table-copy-presentation";
import { VaultItemsTableRowAction } from "./vault-items-table-row-action";
import { VaultItemsTableColumn } from "./vault-items-table.component";

/**
 * The column registers with its table by DI, so it needs a real `bit-table-v2` around it to
 * render at all. This host supplies one.
 */
@Component({
  template: `
    <bit-table-v2 [tableDef]="table">
      <vault-items-table-actions-column
        [table]="table"
        [rowActions]="rowActions()"
        [copyPresentation]="copyPresentation()"
      />
    </bit-table-v2>
  `,
  imports: [BitTableV2Component, VaultItemsTableActionsColumnComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class HostComponent {
  readonly ciphers = signal<CipherView[]>([]);
  readonly table: TableDef<CipherView, VaultItemsTableColumn> = defineTable<
    CipherView,
    VaultItemsTableColumn
  >(this.ciphers);
  readonly rowActions = signal<VaultItemsTableRowAction<CipherView>[]>([]);
  readonly copyPresentation = signal<VaultItemsTableCopyPresentation>(DEFAULT_COPY_PRESENTATION);

  /**
   * The column's host element matches none of `bit-table-v2`'s `ng-content` selectors, so it is
   * instantiated (registering its `bit-column`, whose cell template the table then stamps into
   * its own rows) but never attached to the DOM. A view query is the only way to reach it.
   */
  readonly actionsColumn = viewChild.required(VaultItemsTableActionsColumnComponent);
}

function loginCipher(overrides: Partial<CipherView> = {}): CipherView {
  const cipher = new CipherView();
  cipher.id = "cipher-1";
  cipher.name = "Amazon";
  cipher.type = CipherType.Login;
  cipher.login.username = "derek@example.com";
  Object.assign(cipher, overrides);
  return cipher;
}

function withUri(uri: string): CipherView {
  const cipher = loginCipher();
  const loginUri = new LoginUriView();
  loginUri.uri = uri;
  cipher.login.uris = [loginUri];
  return cipher;
}

describe("VaultItemsTableActionsColumnComponent", () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let cipherService: CipherService;
  let platformUtilsService: PlatformUtilsService;
  let premiumUpgradePromptService: PremiumUpgradePromptService;
  let premiumUpgradeNudgeService: MockProxy<PremiumUpgradeNudgeService>;
  let configService: MockProxy<ConfigService>;

  beforeEach(async () => {
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: "user-1" } as Account);

    const environmentService = mock<EnvironmentService>();
    environmentService.environment$ = of({
      getIconsUrl: () => "https://icons.example.com",
    } as never);

    const domainSettingsService = mock<DomainSettingsService>();
    domainSettingsService.showFavicons$ = of(false);

    configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(false));

    cipherService = mock<CipherService>();
    platformUtilsService = mock<PlatformUtilsService>();
    premiumUpgradePromptService = mock<PremiumUpgradePromptService>();
    premiumUpgradeNudgeService = mock<PremiumUpgradeNudgeService>();

    // Drives `*appNotPremium` inside the Upgrade badge — a free user, so the badge renders.
    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(false));

    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: AccountService, useValue: accountService },
        { provide: EnvironmentService, useValue: environmentService },
        { provide: DomainSettingsService, useValue: domainSettingsService },
        { provide: ConfigService, useValue: configService },
        { provide: CipherService, useValue: cipherService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: CopyCipherFieldService, useValue: mock<CopyCipherFieldService>() },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: PremiumUpgradePromptService, useValue: premiumUpgradePromptService },
        { provide: PremiumUpgradeNudgeService, useValue: premiumUpgradeNudgeService },
        {
          provide: BillingAccountProfileStateService,
          useValue: billingAccountProfileStateService,
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
  });

  /** The column instance, for exercising its protected surface directly. */
  function column(): VaultItemsTableActionsColumnComponent<CipherView> {
    // The column isn't instantiated until the host renders.
    fixture.detectChanges();
    return host.actionsColumn();
  }

  /** Overflow menu triggers, one per rendered row. */
  function menuTriggers(): HTMLButtonElement[] {
    return Array.from(fixture.nativeElement.querySelectorAll("[bitIconButton='bwi-ellipsis-v']"));
  }

  /**
   * Opens a row's overflow menu and returns its items. `bit-menu` renders into a CDK overlay
   * attached outside the fixture, so the items only exist once opened and must be queried from
   * the document.
   */
  function openMenu(rowIndex: number): HTMLButtonElement[] {
    menuTriggers()[rowIndex].click();
    fixture.detectChanges();
    return Array.from(document.querySelectorAll("[bitMenuItem]"));
  }

  describe("the run callback contract", () => {
    it("calls the action's run callback with the row's item when the menu item is clicked", () => {
      const cipher = loginCipher();
      const run = jest.fn();

      host.ciphers.set([cipher]);
      host.rowActions.set([{ id: "edit", label: "Edit", icon: "bwi-pencil-square", run }]);
      fixture.detectChanges();

      openMenu(0)[0].click();

      expect(run).toHaveBeenCalledWith(cipher);
    });

    it("gives each row's callback that row's own item", () => {
      const cipherA = loginCipher({ id: "a", name: "Amazon" });
      const cipherB = loginCipher({ id: "b", name: "Apple" });
      const run = jest.fn();

      host.ciphers.set([cipherA, cipherB]);
      host.rowActions.set([{ id: "edit", label: "Edit", icon: "bwi-pencil-square", run }]);
      fixture.detectChanges();

      openMenu(1)[0].click();

      expect(run).toHaveBeenCalledWith(cipherB);
    });
  });

  describe("per-row action visibility", () => {
    it("hides an action whose show predicate rejects the row", () => {
      const organizationOwned = loginCipher({ id: "a", organizationId: "org-1" as never });
      const personal = loginCipher({ id: "b", organizationId: undefined });

      host.ciphers.set([organizationOwned, personal]);
      host.rowActions.set([
        {
          id: "events",
          label: "Event logs",
          icon: "bwi-file-text",
          run: jest.fn(),
          show: (item) => item.organizationId != null,
        },
      ]);
      fixture.detectChanges();

      expect(column()["visibleActions"](organizationOwned)).toHaveLength(1);
      expect(column()["visibleActions"](personal)).toHaveLength(0);
    });

    it("shows actions with no predicate", () => {
      const cipher = loginCipher();
      host.rowActions.set([
        {
          id: "edit",
          label: "Edit",
          icon: "bwi-pencil-square",
          run: jest.fn(),
        },
      ]);
      fixture.detectChanges();

      expect(column()["visibleActions"](cipher)).toHaveLength(1);
    });

    it("renders no overflow trigger when a row has no visible actions", () => {
      host.ciphers.set([loginCipher()]);
      host.rowActions.set([
        {
          id: "edit",
          label: "Edit",
          icon: "bwi-pencil-square",
          run: jest.fn(),
          show: () => false,
        },
      ]);
      fixture.detectChanges();

      expect(menuTriggers()).toHaveLength(0);
    });
  });

  describe("an action whose show reads a signal snapshot", () => {
    it("appears once the signal changes, with no manual change detection", async () => {
      const allowed = signal(false);
      host.ciphers.set([loginCipher()]);
      host.rowActions.set([
        {
          id: "cancelRequest",
          label: "Cancel request",
          icon: "bwi-close",
          run: jest.fn(),
          show: () => allowed(),
        },
      ]);
      // Ticks as the app does: only when Angular schedules change detection.
      fixture.autoDetectChanges();
      await fixture.whenStable();
      expect(menuTriggers()).toHaveLength(0);

      allowed.set(true);
      await fixture.whenStable();

      expect(menuTriggers()).toHaveLength(1);
      expect(openMenu(0).map((item) => item.textContent?.trim())).toEqual(["Cancel request"]);
    });
  });

  describe("premium-gated actions", () => {
    it("prompts for premium instead of running the action", async () => {
      const run = jest.fn();
      host.ciphers.set([loginCipher()]);
      host.rowActions.set([
        { id: "archive", label: "Archive", icon: "bwi-archive", premiumGated: () => true, run },
      ]);
      fixture.detectChanges();

      openMenu(0)[0].click();
      await fixture.whenStable();

      expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalled();
      expect(run).not.toHaveBeenCalled();
    });

    it("badges the menu item so a free user sees why it is gated", () => {
      host.ciphers.set([loginCipher()]);
      host.rowActions.set([
        {
          id: "archive",
          label: "Archive",
          icon: "bwi-archive",
          premiumGated: () => true,
          run: jest.fn(),
        },
      ]);
      fixture.detectChanges();

      const menuItem = openMenu(0)[0];

      expect(menuItem.querySelector("app-premium-badge")).not.toBeNull();
      // The badge is a button of its own, so the menu item hides it from assistive tech.
      expect(menuItem.querySelector("[aria-hidden]")).not.toBeNull();
    });

    it("runs the action and shows no badge when not gated", () => {
      const run = jest.fn();
      const cipher = loginCipher();
      host.ciphers.set([cipher]);
      host.rowActions.set([
        { id: "archive", label: "Archive", icon: "bwi-archive", premiumGated: () => false, run },
      ]);
      fixture.detectChanges();

      const menuItem = openMenu(0)[0];
      menuItem.click();

      expect(menuItem.querySelector("app-premium-badge")).toBeNull();
      expect(run).toHaveBeenCalledWith(cipher);
      expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
    });
  });

  describe("premium-gated actions with feature-based upgrade paths", () => {
    beforeEach(() => {
      configService.getFeatureFlag$.mockImplementation((flag) =>
        of(flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths),
      );
      // The column reads the flag when the host is created, so recreate the host with it on.
      fixture = TestBed.createComponent(HostComponent);
      host = fixture.componentInstance;
    });

    it.each([true, false])(
      "asks the nudge service with the archive options and never runs the action when it resolves %s",
      async (hasPremium) => {
        premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(hasPremium);
        const run = jest.fn();
        host.ciphers.set([loginCipher()]);
        host.rowActions.set([
          { id: "archive", label: "Archive", icon: "bwi-archive", premiumGated: () => true, run },
        ]);
        fixture.detectChanges();

        openMenu(0)[0].click();
        await fixture.whenStable();

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
          ARCHIVE_NUDGE_OPTIONS,
        );
        expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
        expect(run).not.toHaveBeenCalled();
        expect(document.querySelectorAll("[bitMenuItem]")).toHaveLength(0);
      },
    );

    it("opens the action's own upgrade nudge instead of the archive one when it has one", async () => {
      const run = jest.fn();
      const upgrade = jest.fn();
      const cipher = loginCipher();
      host.ciphers.set([cipher]);
      host.rowActions.set([
        {
          id: "shareViaLink",
          label: "Share via link",
          icon: "bwi-share-link",
          premiumGated: () => true,
          run,
          upgrade,
        },
      ]);
      fixture.detectChanges();

      openMenu(0)[0].click();
      await fixture.whenStable();

      expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ id: cipher.id }));
      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
      expect(run).not.toHaveBeenCalled();
    });
  });

  describe("disabled actions", () => {
    it("disables the menu item when disabled returns true for the row", () => {
      const run = jest.fn();
      host.ciphers.set([loginCipher()]);
      host.rowActions.set([
        { id: "disabled", label: "Disabled", icon: "bwi-lock", disabled: () => true, run },
        { id: "enabled", label: "Enabled", icon: "bwi-lock", run },
      ]);
      fixture.detectChanges();

      const [disabled, enabled] = openMenu(0);

      expect(disabled.disabled).toBe(true);
      expect(enabled.disabled).toBe(false);
    });
  });

  describe("the launch button", () => {
    it("offers Launch for a cipher with a launchable uri", () => {
      host.ciphers.set([withUri("https://example.com")]);
      fixture.detectChanges();

      expect(
        fixture.nativeElement.querySelector("[bitIconButton='bwi-external-link']"),
      ).not.toBeNull();
    });

    it("omits Launch when the cipher has no uri", () => {
      host.ciphers.set([loginCipher()]);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector("[bitIconButton='bwi-external-link']")).toBeNull();
    });
  });

  describe("a cipher that failed to decrypt", () => {
    it("offers neither Launch nor Copy", () => {
      // The healthy row offers both, so a count of one means the failed row offers neither.
      host.ciphers.set([
        withUri("https://example.com"),
        loginCipher({ id: "failed", decryptionFailure: true }),
      ]);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelectorAll("vault-item-copy-actions")).toHaveLength(1);
      expect(
        fixture.nativeElement.querySelectorAll("[bitIconButton='bwi-external-link']"),
      ).toHaveLength(1);
    });

    it("still offers the overflow menu", () => {
      host.ciphers.set([loginCipher({ decryptionFailure: true })]);
      host.rowActions.set([
        { id: "delete", label: "Delete", icon: "bwi-trash", run: jest.fn(), variant: "danger" },
      ]);
      fixture.detectChanges();

      expect(menuTriggers()).toHaveLength(1);
    });
  });

  describe("copy presentation", () => {
    /** Copy buttons for the row, excluding Launch and the overflow trigger. */
    function copyButtons(): HTMLButtonElement[] {
      const host = fixture.nativeElement.querySelector("vault-item-copy-actions");
      return host ? Array.from(host.querySelectorAll("button")) : [];
    }

    it("collapses to a single button when a login has several copyable fields", () => {
      const cipher = loginCipher();
      cipher.login.password = "pw";
      cipher.login.totp = "otpauth://totp/x";
      host.ciphers.set([cipher]);
      host.copyPresentation.set("collapsed");
      fixture.detectChanges();

      expect(copyButtons()).toHaveLength(1);
    });

    it("gives each copyable field its own button when expanded", () => {
      const cipher = loginCipher();
      cipher.login.password = "pw";
      cipher.login.totp = "otpauth://totp/x";
      host.ciphers.set([cipher]);
      host.copyPresentation.set("expanded");
      fixture.detectChanges();

      // username, password, TOTP
      expect(copyButtons()).toHaveLength(3);
    });

    it("widens the column for the expanded set so the overflow trigger stays aligned", () => {
      host.copyPresentation.set("collapsed");
      expect(column()["columnWidth"]()).toBe("160px");

      host.copyPresentation.set("expanded");
      expect(column()["columnWidth"]()).toBe("240px");
    });
  });

  describe("launching", () => {
    it("records the launch before opening, so last-launched ordering stays accurate", async () => {
      const cipher = withUri("https://example.com");

      await column()["launch"](cipher);

      expect(cipherService.updateLastLaunchedDate).toHaveBeenCalledWith("cipher-1", "user-1");
      expect(platformUtilsService.launchUri).toHaveBeenCalledWith("https://example.com");
    });

    it("does nothing for a cipher with no launch uri", async () => {
      await column()["launch"](loginCipher());

      expect(platformUtilsService.launchUri).not.toHaveBeenCalled();
      expect(cipherService.updateLastLaunchedDate).not.toHaveBeenCalled();
    });
  });

  describe("right-click context menu", () => {
    /** The rendered data rows, which are what the context menu listener binds to. */
    function rows(): HTMLElement[] {
      return Array.from(fixture.nativeElement.querySelectorAll('bit-row[role="row"]'));
    }

    /**
     * Right-clicks a row at a point well away from the actions cell, so a menu that opens proves
     * the listener covers the whole row rather than just the trigger button.
     */
    function rightClickRow(rowIndex: number, init: MouseEventInit = {}): MouseEvent {
      const event = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 10,
        clientY: 10,
        ...init,
      });
      rows()[rowIndex].dispatchEvent(event);
      fixture.detectChanges();
      return event;
    }

    function openMenuItems(): HTMLButtonElement[] {
      return Array.from(document.querySelectorAll("[bitMenuItem]"));
    }

    beforeEach(() => {
      host.ciphers.set([loginCipher({ id: "a" }), loginCipher({ id: "b", name: "Apple" })]);
      host.rowActions.set([
        { id: "edit", label: "Edit", icon: "bwi-pencil-square", run: jest.fn() },
      ]);
      fixture.detectChanges();
    });

    it("opens the row's overflow menu when the row is right-clicked", () => {
      rightClickRow(0);

      expect(openMenuItems().length).toBeGreaterThan(0);
    });

    it("suppresses the native menu so the row menu replaces it", () => {
      const event = rightClickRow(0);

      expect(event.defaultPrevented).toBe(true);
    });

    it("gives each row's menu that row's own item", () => {
      const run = jest.fn();
      host.rowActions.set([{ id: "edit", label: "Edit", icon: "bwi-pencil-square", run }]);
      fixture.detectChanges();

      rightClickRow(1);
      openMenuItems()[0].click();

      expect(run).toHaveBeenCalledWith(expect.objectContaining({ id: "b" }));
    });

    it("lets shift+ctrl through to the native browser menu", () => {
      const event = rightClickRow(0, { shiftKey: true, ctrlKey: true });

      expect(event.defaultPrevented).toBe(false);
      expect(openMenuItems()).toHaveLength(0);
    });
  });
});
