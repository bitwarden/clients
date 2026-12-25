import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { of, Subject } from "rxjs";

import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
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
  let configService: MockProxy<ConfigService>;

  async function setup(extraProviders: unknown[] = []) {
    mockGetRowActions = jest.fn(() => []);
    showSubscriptionEndedMessaging$ = new Subject<boolean>();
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

  describe("Tab from search", () => {
    let input: HTMLInputElement;
    let itemName: HTMLButtonElement;

    // Stands in for the table's rendered search field and first row.
    function renderSearchAndRow({ clearButton = false, row = true } = {}) {
      const host: HTMLElement = fixture.nativeElement;
      const search = document.createElement("bit-search");
      input = document.createElement("input");
      search.appendChild(input);
      if (clearButton) {
        search.appendChild(document.createElement("button"));
      }
      host.appendChild(search);

      if (row) {
        const bitRow = document.createElement("bit-row");
        itemName = document.createElement("button");
        itemName.setAttribute("vaultTableRowName", "");
        bitRow.appendChild(itemName);
        host.appendChild(bitRow);
      }
      fixture.detectChanges();
      return search;
    }

    function pressTab(target: HTMLElement, init: KeyboardEventInit = {}) {
      const event = new KeyboardEvent("keydown", {
        key: "Tab",
        bubbles: true,
        cancelable: true,
        ...init,
      });
      target.focus();
      target.dispatchEvent(event);
      return event;
    }

    it("moves focus from the search input to the first item's name", () => {
      renderSearchAndRow();

      const event = pressTab(input);

      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(itemName);
    });

    it("moves focus from the clear button when the search has text", () => {
      const search = renderSearchAndRow({ clearButton: true });
      const clear = search.querySelector("button") as HTMLButtonElement;

      const event = pressTab(clear);

      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(itemName);
    });

    it("leaves Tab from the input alone while the clear button follows it", () => {
      renderSearchAndRow({ clearButton: true });

      const event = pressTab(input);

      expect(event.defaultPrevented).toBe(false);
    });

    it("leaves Shift+Tab alone", () => {
      renderSearchAndRow();

      const event = pressTab(input, { shiftKey: true });

      expect(event.defaultPrevented).toBe(false);
    });

    it("leaves Tab alone when no items are listed", () => {
      renderSearchAndRow({ row: false });

      const event = pressTab(input);

      expect(event.defaultPrevented).toBe(false);
    });
  });

  describe("Up/Down in item rows", () => {
    // Stands in for rendered item rows: a name cell, then an actions cell with the given buttons.
    function renderRows(actionsPerRow: string[][]) {
      const host: HTMLElement = fixture.nativeElement;
      const rows = actionsPerRow.map((actions, i) => {
        const row = document.createElement("bit-row");

        const nameCell = document.createElement("div");
        nameCell.setAttribute("role", "cell");
        const name = document.createElement("button");
        name.setAttribute("vaultTableRowName", "");
        name.textContent = `item ${i + 1}`;
        nameCell.appendChild(name);
        row.appendChild(nameCell);

        const actionsCell = document.createElement("div");
        actionsCell.setAttribute("role", "cell");
        const buttons = actions.map((label) => {
          const button = document.createElement("button");
          button.textContent = label;
          actionsCell.appendChild(button);
          return button;
        });
        row.appendChild(actionsCell);

        host.appendChild(row);
        return { name, buttons };
      });
      fixture.detectChanges();
      return rows;
    }

    function pressKey(target: HTMLElement, key: string, init: KeyboardEventInit = {}) {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
      target.focus();
      target.dispatchEvent(event);
      return event;
    }

    it("moves from the options button to the same button in the next row", () => {
      const [first, second] = renderRows([
        ["copy", "options"],
        ["copy", "options"],
      ]);

      const event = pressKey(first.buttons[1], "ArrowDown");

      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(second.buttons[1]);
    });

    it("moves from an item's name to the name in the row above", () => {
      const [first, second] = renderRows([["options"], ["options"]]);

      pressKey(second.name, "ArrowUp");

      expect(document.activeElement).toBe(first.name);
    });

    it("falls back to the last button in the cell when the next row has fewer", () => {
      const [first, second] = renderRows([["copy", "copy", "options"], ["options"]]);

      pressKey(first.buttons[2], "ArrowDown");

      expect(document.activeElement).toBe(second.buttons[0]);
    });

    it("falls back to the name when the next row's cell has no buttons", () => {
      const [first, second] = renderRows([["options"], []]);

      pressKey(first.buttons[0], "ArrowDown");

      expect(document.activeElement).toBe(second.name);
    });

    it("does nothing past the last row", () => {
      const [, last] = renderRows([["options"], ["options"]]);

      const event = pressKey(last.buttons[0], "ArrowDown");

      expect(event.defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(last.buttons[0]);
    });

    it("ignores arrows with a modifier key", () => {
      const [first] = renderRows([["options"], ["options"]]);

      const event = pressKey(first.buttons[0], "ArrowDown", { shiftKey: true });

      expect(event.defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(first.buttons[0]);
    });
  });

  describe("focusedItem", () => {
    // Stands in for a rendered item row: the name cell carries the item's id.
    function renderRow(id: string) {
      const row = document.createElement("bit-row");
      const nameCell = document.createElement("span");
      nameCell.dataset.cipherId = id;
      const name = document.createElement("button");
      nameCell.appendChild(name);
      const options = document.createElement("button");
      row.append(nameCell, options);
      (fixture.nativeElement as HTMLElement).appendChild(row);
      return { name, options };
    }

    it("returns the item whose row holds focus, from any control in the row", () => {
      const first = cipherView({ id: "cipher-1" });
      const second = cipherView({ id: "cipher-2" });
      fixture.componentRef.setInput("ciphers", [first, second]);
      renderRow("cipher-1");
      const secondRow = renderRow("cipher-2");

      secondRow.options.focus();

      expect(component.focusedItem()).toBe(second);
    });

    it("is undefined when focus is outside the item rows", () => {
      fixture.componentRef.setInput("ciphers", [cipherView({ id: "cipher-1" })]);
      renderRow("cipher-1");
      const outside = document.createElement("button");
      (fixture.nativeElement as HTMLElement).appendChild(outside);

      outside.focus();

      expect(component.focusedItem()).toBeUndefined();
    });

    it("is undefined when the focused row's item is no longer listed", () => {
      fixture.componentRef.setInput("ciphers", []);
      renderRow("cipher-1").name.focus();

      expect(component.focusedItem()).toBeUndefined();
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
