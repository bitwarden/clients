import { TestBed, fakeAsync, tick } from "@angular/core/testing";
import { Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, map, of, Subject } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { SearchTextDebounceInterval } from "@bitwarden/common/vault/services/search.service";
import { CipherViewLikeUtils } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { DialogService } from "@bitwarden/components";
import {
  DecryptionFailureDialogComponent,
  PASSKEY_FILTER,
  type PasskeyFilterValue,
  PasswordRepromptService,
  VaultScopeType,
} from "@bitwarden/vault";

import { BrowserApi } from "../../../platform/browser/browser-api";
import BrowserPopupUtils from "../../../platform/browser/browser-popup-utils";
import { PopupCipherViewLike } from "../views/popup-cipher.view";

import { VaultPopupAutofillService } from "./vault-popup-autofill.service";
import { VaultPopupItemsService } from "./vault-popup-items.service";
import { VaultPopupListTableFiltersService } from "./vault-popup-list-table-filters.service";
import { VaultPopupListTableService } from "./vault-popup-list-table.service";
import { VaultPopupLoadingService } from "./vault-popup-loading.service";

describe("VaultPopupListTableService", () => {
  let service: VaultPopupListTableService;
  let cipherService: MockProxy<CipherService>;
  let vaultPopupAutofillService: MockProxy<VaultPopupAutofillService>;
  let passwordRepromptService: MockProxy<PasswordRepromptService>;
  let router: MockProxy<Router>;

  const autoFillCiphers$ = new BehaviorSubject<PopupCipherViewLike[]>([]);
  const favoriteCiphers$ = new BehaviorSubject<PopupCipherViewLike[]>([]);
  const filteredCiphers$ = new BehaviorSubject<PopupCipherViewLike[]>([]);
  const hasSearchText$ = new BehaviorSubject<boolean>(false);
  const searchText$ = new BehaviorSubject<string>("");
  const emptyVault$ = new BehaviorSubject<boolean>(false);
  const loading$ = new BehaviorSubject<boolean>(false);
  const hasFilterApplied$ = new BehaviorSubject<boolean>(false);
  const autofillAllowed$ = new BehaviorSubject<boolean>(true);
  const applyScopedFilter = jest.fn();

  const currentTabIsOnBlocklist$ = new BehaviorSubject<boolean>(false);
  const clickItemsToAutofillVaultView$ = new BehaviorSubject<boolean>(true);
  const clickItemsToAutofillSettingEnabled$ = new BehaviorSubject<boolean>(true);
  /** The chip selection, as the table's `filterValues` reports it. */
  const selectedFilters$ = new BehaviorSubject<{
    cipherType: CipherType | null;
    passkey?: PasskeyFilterValue | null;
    organization: string[];
    collection: string[];
    folder: string[];
  }>({ cipherType: null, organization: [], collection: [], folder: [] });
  /** The organizations `memberOrganizations$` reports, for the suspended-vault check. */
  const memberOrganizations$ = new BehaviorSubject<{ id: string; enabled: boolean }[]>([]);

  const makeCipher = (overrides: Partial<PopupCipherViewLike> = {}): PopupCipherViewLike =>
    ({ id: "cipher-1", name: "Item", type: CipherType.Login, ...overrides }) as PopupCipherViewLike;

  beforeEach(() => {
    jest.clearAllMocks();
    autoFillCiphers$.next([]);
    favoriteCiphers$.next([]);
    filteredCiphers$.next([]);
    hasSearchText$.next(false);
    searchText$.next("");
    emptyVault$.next(false);
    loading$.next(false);
    hasFilterApplied$.next(false);
    autofillAllowed$.next(true);
    currentTabIsOnBlocklist$.next(false);
    clickItemsToAutofillVaultView$.next(true);
    clickItemsToAutofillSettingEnabled$.next(true);
    selectedFilters$.next({ cipherType: null, organization: [], collection: [], folder: [] });
    memberOrganizations$.next([]);

    cipherService = mock<CipherService>();
    vaultPopupAutofillService = mock<VaultPopupAutofillService>();
    vaultPopupAutofillService.currentTabIsOnBlocklist$ = currentTabIsOnBlocklist$.asObservable();
    vaultPopupAutofillService.autofillAllowed$ = autofillAllowed$.asObservable();
    passwordRepromptService = mock<PasswordRepromptService>();
    router = mock<Router>();

    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: "user-1" } as any);

    TestBed.configureTestingModule({
      providers: [
        VaultPopupListTableService,
        {
          provide: VaultPopupItemsService,
          useValue: {
            autoFillCiphers$: autoFillCiphers$.asObservable(),
            favoriteCiphers$: favoriteCiphers$.asObservable(),
            filteredCiphers$: filteredCiphers$.asObservable(),
            hasSearchText$: hasSearchText$.asObservable(),
            searchText$: searchText$.asObservable(),
            emptyVault$: emptyVault$.asObservable(),
            hasFilterApplied$: hasFilterApplied$.asObservable(),
            applyScopedFilter,
          },
        },
        {
          provide: VaultPopupLoadingService,
          useValue: { loading$: loading$.asObservable() },
        },
        { provide: CipherService, useValue: cipherService },
        { provide: AccountService, useValue: accountService },
        { provide: PasswordRepromptService, useValue: passwordRepromptService },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: Router, useValue: router },
        { provide: VaultPopupAutofillService, useValue: vaultPopupAutofillService },
        {
          provide: VaultSettingsService,
          useValue: { clickItemsToAutofillVaultView$ },
        },
        {
          provide: ConfigService,
          useValue: { getFeatureFlag$: () => clickItemsToAutofillSettingEnabled$ },
        },
        {
          provide: VaultPopupListTableFiltersService,
          useValue: {
            selectedFilters$: selectedFilters$.asObservable(),
            // Mirrors the real predicate, which the table service composes with the route scope.
            suspended$: (ids: string[]) =>
              memberOrganizations$.pipe(
                map((orgs) => {
                  const named = orgs.filter((o) => ids.includes(o.id));
                  return named.length > 0 && named.every((o) => !o.enabled);
                }),
              ),
          },
        },
      ],
    });

    service = TestBed.inject(VaultPopupListTableService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("rows$", () => {
    it("merges autofill, favorites, and all-items sections in order when not searching", async () => {
      autoFillCiphers$.next([makeCipher({ id: "a", name: "Autofill" })]);
      favoriteCiphers$.next([makeCipher({ id: "f", name: "Favorite" })]);
      filteredCiphers$.next([makeCipher({ id: "i", name: "All Items" })]);

      const rows = await firstValueFrom(service.rows$);

      expect(rows.map((r) => r._section)).toEqual(["autofill", "favorites", "allItems"]);
      expect(rows.map((r) => r.cipher.name)).toEqual(["Autofill", "Favorite", "All Items"]);
    });

    /**
     * `setScope` narrows every section, as the web vault does — `cipherInScope` decides both.
     */
    describe("vault scope", () => {
      const ORG_ID = "11111111-1111-4111-8111-111111111111";

      beforeEach(() => {
        filteredCiphers$.next([
          makeCipher({ id: "personal", organizationId: null }),
          makeCipher({ id: "org", organizationId: ORG_ID }),
        ]);
      });

      it("shows every vault's items when unscoped", async () => {
        const rows = await firstValueFrom(service.rows$);

        expect(rows.map((r) => r.cipher.id)).toEqual(["personal", "org"]);
      });

      it("narrows to the personal vault", async () => {
        service.setScope({ type: VaultScopeType.MyVault });

        const rows = await firstValueFrom(service.rows$);

        expect(rows.map((r) => r.cipher.id)).toEqual(["personal"]);
      });

      it("narrows to an organization's vault", async () => {
        service.setScope({
          type: VaultScopeType.Organization,
          organizationId: ORG_ID as OrganizationId,
        });

        const rows = await firstValueFrom(service.rows$);

        expect(rows.map((r) => r.cipher.id)).toEqual(["org"]);
      });

      /** The header reads this, so a scoped page must not report the whole vault's total. */
      it("counts only the items the scope admits", async () => {
        expect(await firstValueFrom(service.itemCount$)).toBe(2);

        service.setScope({ type: VaultScopeType.MyVault });

        expect(await firstValueFrom(service.itemCount$)).toBe(1);
      });

      it("widens again when the scope clears", async () => {
        service.setScope({ type: VaultScopeType.MyVault });
        service.setScope(null);

        const rows = await firstValueFrom(service.rows$);

        expect(rows.map((r) => r.cipher.id)).toEqual(["personal", "org"]);
      });

      /** The rows are withheld, not filtered, so they are still in `rows$`. */
      describe("a suspended organization", () => {
        beforeEach(() => {
          filteredCiphers$.next([
            makeCipher({ id: "org", organizationId: ORG_ID }),
            makeCipher({ id: "org-2", organizationId: ORG_ID }),
          ]);
          memberOrganizations$.next([{ id: ORG_ID, enabled: false }]);
        });

        it("counts zero when named by the chip", async () => {
          selectedFilters$.next({
            cipherType: null,
            organization: [ORG_ID],
            collection: [],
            folder: [],
          });

          expect(await firstValueFrom(service.itemCount$)).toBe(0);
        });

        /** The scoped page renders no chip, so only the route names the organization. */
        it("counts zero when named by the route scope", async () => {
          service.setScope({
            type: VaultScopeType.Organization,
            organizationId: ORG_ID as OrganizationId,
          });

          expect(await firstValueFrom(service.itemCount$)).toBe(0);
        });

        it("counts its items once it is enabled again", async () => {
          service.setScope({
            type: VaultScopeType.Organization,
            organizationId: ORG_ID as OrganizationId,
          });
          memberOrganizations$.next([{ id: ORG_ID, enabled: true }]);

          expect(await firstValueFrom(service.itemCount$)).toBe(2);
        });
      });

      /**
       * Clearing is the switcher's job. The service's part is not inventing a vault selection.
       */
      describe("with a chip selection under a scope", () => {
        const COLLECTION_ID = "33333333-3333-4333-8333-333333333333";

        it("keeps applying a shared-folder selection the chip still offers", async () => {
          filteredCiphers$.next([
            makeCipher({ id: "org", organizationId: ORG_ID, collectionIds: [COLLECTION_ID] }),
            makeCipher({ id: "org-2", organizationId: ORG_ID, collectionIds: [] }),
          ]);
          selectedFilters$.next({
            cipherType: null,
            organization: [],
            collection: [COLLECTION_ID],
            folder: [],
          });
          service.setScope({
            type: VaultScopeType.Organization,
            organizationId: ORG_ID as OrganizationId,
          });

          expect(await firstValueFrom(service.itemCount$)).toBe(1);
        });

        it("keeps applying a type selection, which spans every vault", async () => {
          filteredCiphers$.next([
            makeCipher({ id: "personal", organizationId: null, type: CipherType.Login }),
            makeCipher({ id: "personal-card", organizationId: null, type: CipherType.Card }),
          ]);
          selectedFilters$.next({
            cipherType: CipherType.Card,
            organization: [],
            collection: [],
            folder: [],
          });
          service.setScope({ type: VaultScopeType.MyVault });

          expect(await firstValueFrom(service.itemCount$)).toBe(1);
        });

        /** Publishing a scope is not a switch — it also happens on popup open. */
        it("does not clear the selection", () => {
          selectedFilters$.next({
            cipherType: null,
            organization: [],
            collection: [COLLECTION_ID],
            folder: [],
          });

          service.setScope({ type: VaultScopeType.MyVault });

          expect(selectedFilters$.value.collection).toEqual([COLLECTION_ID]);
        });
      });

      /**
       * A scoped vault drops the chip but keeps the cached selection; applying it would put the
       * count below its own list.
       */
      describe("with a stale vault chip selection", () => {
        beforeEach(() => {
          selectedFilters$.next({
            cipherType: null,
            organization: [ORG_ID],
            collection: [],
            folder: [],
          });
        });

        it("ignores it under a personal-vault scope", async () => {
          service.setScope({ type: VaultScopeType.MyVault });

          const rows = await firstValueFrom(service.rows$);

          expect(rows.map((r) => r.cipher.id)).toEqual(["personal"]);
          expect(await firstValueFrom(service.itemCount$)).toBe(1);
        });

        it("ignores it under a different organization's scope", async () => {
          const OTHER_ORG = "22222222-2222-4222-8222-222222222222";
          filteredCiphers$.next([
            makeCipher({ id: "personal", organizationId: null }),
            makeCipher({ id: "org", organizationId: ORG_ID }),
            makeCipher({ id: "other", organizationId: OTHER_ORG }),
          ]);
          service.setScope({
            type: VaultScopeType.Organization,
            organizationId: OTHER_ORG as OrganizationId,
          });

          const rows = await firstValueFrom(service.rows$);

          expect(rows.map((r) => r.cipher.id)).toEqual(["other"]);
          expect(await firstValueFrom(service.itemCount$)).toBe(1);
        });

        /** Applied again once All items renders the chip that holds it. */
        it("applies it again when the scope widens", async () => {
          service.setScope({ type: VaultScopeType.MyVault });
          service.setScope(null);

          expect(await firstValueFrom(service.itemCount$)).toBe(1);
        });
      });
    });

    /** The table applies the chips, not `rows$`, so a raw count contradicts the list. */
    describe("chip filters", () => {
      beforeEach(() => {
        filteredCiphers$.next([
          makeCipher({ id: "login", name: "Login", type: CipherType.Login }),
          makeCipher({ id: "card", name: "Card", type: CipherType.Card }),
          makeCipher({ id: "note", name: "Note", type: CipherType.SecureNote }),
        ]);
      });

      it("counts every item when no chip is selected", async () => {
        expect(await firstValueFrom(service.itemCount$)).toBe(3);
      });

      it("counts only the items a type chip admits", async () => {
        selectedFilters$.next({
          cipherType: CipherType.Card,
          organization: [],
          collection: [],
          folder: [],
        });

        expect(await firstValueFrom(service.itemCount$)).toBe(1);
      });

      it("counts every item again when the chip clears", async () => {
        selectedFilters$.next({
          cipherType: CipherType.Card,
          organization: [],
          collection: [],
          folder: [],
        });
        selectedFilters$.next({
          cipherType: null,
          organization: [],
          collection: [],
          folder: [],
        });

        expect(await firstValueFrom(service.itemCount$)).toBe(3);
      });

      describe("Passkeys", () => {
        const select = (passkey: PasskeyFilterValue | null, cipherType: CipherType | null = null) =>
          selectedFilters$.next({
            cipherType,
            passkey,
            organization: [],
            collection: [],
            folder: [],
          });

        beforeEach(() => {
          filteredCiphers$.next([
            makeCipher({ id: "login", name: "Login", type: CipherType.Login }),
            makeCipher({
              id: "passkey",
              name: "Passkey",
              type: CipherType.Login,
              login: { fido2Credentials: [{}] },
            } as Partial<PopupCipherViewLike>),
            makeCipher({ id: "card", name: "Card", type: CipherType.Card }),
          ]);
        });

        it("counts only logins with a passkey for Has passkey", async () => {
          select(PASSKEY_FILTER.has);

          expect(await firstValueFrom(service.itemCount$)).toBe(1);
        });

        it("counts only logins without a passkey for No passkey", async () => {
          select(PASSKEY_FILTER.none);

          expect(await firstValueFrom(service.itemCount$)).toBe(1);
        });

        it("counts nothing for Type: Card with Has passkey", async () => {
          select(PASSKEY_FILTER.has, CipherType.Card);

          expect(await firstValueFrom(service.itemCount$)).toBe(0);
        });

        it("counts every item for Any", async () => {
          select(null);

          expect(await firstValueFrom(service.itemCount$)).toBe(3);
        });
      });
    });

    /** A cipher in several sections still counts once — `rows$` holds up to three rows for it. */
    it("counts a cipher once even when it appears in several sections", async () => {
      const cipher = makeCipher({ id: "a", name: "Autofill" });
      autoFillCiphers$.next([cipher]);
      favoriteCiphers$.next([cipher]);
      filteredCiphers$.next([cipher]);

      expect((await firstValueFrom(service.rows$)).length).toBe(3);
      expect(await firstValueFrom(service.itemCount$)).toBe(1);
    });

    it("folds to a single all-items section of filtered ciphers when searching", async () => {
      autoFillCiphers$.next([makeCipher({ id: "a", name: "Autofill" })]);
      favoriteCiphers$.next([makeCipher({ id: "f", name: "Favorite" })]);
      filteredCiphers$.next([
        makeCipher({ id: "m1", name: "Match 1" }),
        makeCipher({ id: "m2", name: "Match 2" }),
      ]);
      hasSearchText$.next(true);

      const rows = await firstValueFrom(service.rows$);

      expect(rows).toHaveLength(2);
      expect(rows.every((r) => r._section === "allItems")).toBe(true);
      expect(rows.map((r) => r.cipher.name)).toEqual(["Match 1", "Match 2"]);
    });

    it("is empty when there are no ciphers", async () => {
      expect(await firstValueFrom(service.rows$)).toEqual([]);
    });

    it("tags rows without mutating the source ciphers", async () => {
      const original = makeCipher({ id: "i", name: "All Items" });
      filteredCiphers$.next([original]);

      const rows = await firstValueFrom(service.rows$);

      expect((original as unknown as { _section?: string })._section).toBeUndefined();
      expect(rows[0]._section).toBe("allItems");
    });
  });

  describe("row actions", () => {
    // The action context stream seeds itself with `startWith`, so `rows$` emits a seeded value
    // before settling. Read the latest synchronous emission (as `toSignal` does), not the first.
    const latestRows = () => {
      let latest: any[] = [];
      service.rows$.subscribe((rows) => (latest = rows)).unsubscribe();
      return latest;
    };
    const autofillRow = () => {
      autoFillCiphers$.next([makeCipher({ id: "a" })]);
      return latestRows()[0].actions;
    };
    const sectionRow = (section: "favorites" | "allItems") => {
      (section === "favorites" ? favoriteCiphers$ : filteredCiphers$).next([
        makeCipher({ id: section }),
      ]);
      return latestRows().find((r) => r._section === section)!.actions;
    };

    describe("resolved actions", () => {
      it("fills autofill-section rows on click and offers View (not Autofill) in the menu", async () => {
        expect(autofillRow()).toMatchObject({
          primaryAutofill: true,
          showFillOnHover: true,
          showLaunch: false,
          showAutofillInMenu: false,
          showViewInMenu: true,
        });
      });

      it("views favorites/all-items rows on click and offers Autofill (not View) in the menu", async () => {
        expect(sectionRow("favorites")).toMatchObject({
          primaryAutofill: false,
          showFillOnHover: false,
          showLaunch: true,
          showAutofillInMenu: true,
          showViewInMenu: false,
        });
      });

      it("views on click and shows the Fill chip when click-to-autofill is off", async () => {
        clickItemsToAutofillVaultView$.next(false);
        expect(autofillRow()).toMatchObject({
          primaryAutofill: false,
          showFillOnHover: false,
          showAutofillBadge: true,
          showLaunch: false,
          showAutofillInMenu: false,
          showViewInMenu: false,
        });
      });

      it("ignores a stored click-to-autofill off and keeps click-to-autofill when the flag is off", async () => {
        clickItemsToAutofillSettingEnabled$.next(false);
        clickItemsToAutofillVaultView$.next(false);
        expect(autofillRow()).toMatchObject({
          primaryAutofill: true,
          showFillOnHover: true,
          showAutofillBadge: false,
          showLaunch: false,
          showAutofillInMenu: false,
          showViewInMenu: true,
        });
      });

      it("honors a stored click-to-autofill off when the flag is on", async () => {
        clickItemsToAutofillSettingEnabled$.next(true);
        clickItemsToAutofillVaultView$.next(false);
        expect(autofillRow()).toMatchObject({ primaryAutofill: false, showAutofillBadge: true });
      });

      it("does not show the Fill chip when click-to-autofill is on", async () => {
        expect(autofillRow()).toMatchObject({ showAutofillBadge: false });
      });

      it("does not change favorites/all-items rows when click-to-autofill is off", async () => {
        clickItemsToAutofillVaultView$.next(false);
        expect(sectionRow("favorites")).toMatchObject({
          primaryAutofill: false,
          showAutofillBadge: false,
          showLaunch: true,
          showAutofillInMenu: true,
        });
      });

      it("shows no Fill chip when the current URI is blocked and click-to-autofill is off", async () => {
        clickItemsToAutofillVaultView$.next(false);
        currentTabIsOnBlocklist$.next(true);
        expect(autofillRow()).toMatchObject({ primaryAutofill: false, showAutofillBadge: false });
      });

      it("never fills on click when the current URI is blocked", async () => {
        currentTabIsOnBlocklist$.next(true);
        expect(autofillRow()).toMatchObject({ primaryAutofill: false, showFillOnHover: false });
      });
    });

    describe("a restricted row", () => {
      const gatedAutofillRow = () => {
        autoFillCiphers$.next([makeCipher({ id: "gated", partial: true })]);
        return latestRows()[0].actions;
      };
      const gatedAllItemsRow = () => {
        filteredCiphers$.next([makeCipher({ id: "gated", partial: true })]);
        return latestRows().find((r) => r._section === "allItems")!.actions;
      };

      it("never autofills, even in the autofill section where a normal row would", async () => {
        currentTabIsOnBlocklist$.next(false);

        expect(autofillRow()).toMatchObject({ primaryAutofill: true });
        expect(gatedAutofillRow()).toMatchObject({
          primaryAutofill: false,
          showFillOnHover: false,
          showAutofillInMenu: false,
          titleKey: expect.stringMatching(/^viewItemTitle/),
        });
      });

      it("offers no copy actions", async () => {
        expect(sectionRow("allItems")).toMatchObject({ showCopyActions: true });
        expect(gatedAllItemsRow()).toMatchObject({ showCopyActions: false });
      });

      it("never offers launch", async () => {
        currentTabIsOnBlocklist$.next(false);

        expect(sectionRow("allItems")).toMatchObject({ showLaunch: true });
        expect(gatedAllItemsRow()).toMatchObject({ showLaunch: false });
      });
    });

    describe("titleKey", () => {
      it("uses the autofill title (named field when a username is present) for fill-on-click rows", async () => {
        jest.spyOn(CipherViewLikeUtils, "getLogin").mockReturnValue({ username: "user" } as any);
        expect(autofillRow().titleKey).toBe("autofillTitleWithField");
      });

      it("uses the view title for view-on-click rows without a username field", async () => {
        jest.spyOn(CipherViewLikeUtils, "getLogin").mockReturnValue({ username: null } as any);
        expect(sectionRow("allItems").titleKey).toBe("viewItemTitle");
      });
    });
  });

  describe("hasSearchText$", () => {
    it("passes through the items service value", async () => {
      hasSearchText$.next(true);
      expect(await firstValueFrom(service.hasSearchText$)).toBe(true);
    });
  });

  describe("hasItems$", () => {
    it("is the negation of the items service's emptyVault$", async () => {
      emptyVault$.next(true);
      expect(await firstValueFrom(service.hasItems$)).toBe(false);

      emptyVault$.next(false);
      expect(await firstValueFrom(service.hasItems$)).toBe(true);
    });
  });

  describe("showEmptyAutofillTip$", () => {
    it("shows the tip when no filter is applied, autofill is allowed, and no login is suggested", async () => {
      autoFillCiphers$.next([]);

      expect(await firstValueFrom(service.showEmptyAutofillTip$)).toBe(true);
    });

    it("shows the tip when only non-login items are suggested", async () => {
      autoFillCiphers$.next([makeCipher({ type: CipherType.Card })]);

      expect(await firstValueFrom(service.showEmptyAutofillTip$)).toBe(true);
    });

    it("hides the tip when a login is suggested", async () => {
      autoFillCiphers$.next([makeCipher({ type: CipherType.Login })]);

      expect(await firstValueFrom(service.showEmptyAutofillTip$)).toBe(false);
    });

    it("hides the tip when a filter is applied", async () => {
      hasFilterApplied$.next(true);

      expect(await firstValueFrom(service.showEmptyAutofillTip$)).toBe(false);
    });

    it("hides the tip when autofill is not allowed", async () => {
      autofillAllowed$.next(false);

      expect(await firstValueFrom(service.showEmptyAutofillTip$)).toBe(false);
    });
  });

  describe("applyFilterOnInput", () => {
    it("applies the search term to the vault after the debounce interval", fakeAsync(() => {
      const input$ = new Subject<string>();
      const sub = service.applyFilterOnInput(input$).subscribe();

      input$.next("git");
      expect(applyScopedFilter).not.toHaveBeenCalled();

      tick(SearchTextDebounceInterval);
      expect(applyScopedFilter).toHaveBeenCalledWith("git");

      sub.unsubscribe();
    }));

    it("applies immediately (no debounce) while the vault is loading", fakeAsync(() => {
      loading$.next(true);
      const input$ = new Subject<string>();
      const sub = service.applyFilterOnInput(input$).subscribe();

      input$.next("git");
      tick(0);
      expect(applyScopedFilter).toHaveBeenCalledWith("git");

      sub.unsubscribe();
    }));
  });

  describe("doAutofill", () => {
    it("autofills a full CipherView directly", async () => {
      jest.spyOn(CipherViewLikeUtils, "isCipherListView").mockReturnValue(false);
      const cipher = makeCipher();

      await service.doAutofill(cipher);

      expect(vaultPopupAutofillService.doAutofill).toHaveBeenCalledWith(cipher);
      expect(cipherService.cipherView$).not.toHaveBeenCalled();
    });

    it("fetches the full cipher view before autofilling a CipherListView", async () => {
      jest.spyOn(CipherViewLikeUtils, "isCipherListView").mockReturnValue(true);
      const fullView = makeCipher({ id: "full" });
      cipherService.cipherView$.mockReturnValue(of(fullView as any));

      await service.doAutofill(makeCipher());

      expect(vaultPopupAutofillService.doAutofill).toHaveBeenCalledWith(fullView);
    });

    it("does not autofill when the full cipher view cannot be resolved", async () => {
      jest.spyOn(CipherViewLikeUtils, "isCipherListView").mockReturnValue(true);
      cipherService.cipherView$.mockReturnValue(of(null as any));

      await service.doAutofill(makeCipher());

      expect(vaultPopupAutofillService.doAutofill).not.toHaveBeenCalled();
    });
  });

  describe("viewCipher", () => {
    beforeEach(() => {
      // Navigate immediately (no double-click launch delay) unless a test overrides it.
      jest.spyOn(CipherViewLikeUtils, "canLaunch").mockReturnValue(false);
    });

    it("navigates to view-cipher when the password reprompt passes", fakeAsync(() => {
      jest.spyOn(CipherViewLikeUtils, "decryptionFailure").mockReturnValue(false);
      passwordRepromptService.passwordRepromptCheck.mockResolvedValue(true);

      void service.viewCipher(makeCipher({ id: "c1", type: CipherType.Login }));
      tick();

      expect(router.navigate).toHaveBeenCalledWith(["/view-cipher"], {
        queryParams: { cipherId: "c1", type: CipherType.Login },
      });
    }));

    it("does not navigate when the password reprompt fails", fakeAsync(() => {
      jest.spyOn(CipherViewLikeUtils, "decryptionFailure").mockReturnValue(false);
      passwordRepromptService.passwordRepromptCheck.mockResolvedValue(false);

      void service.viewCipher(makeCipher());
      tick();

      expect(router.navigate).not.toHaveBeenCalled();
    }));

    it("opens the decryption-failure dialog and skips navigation on decryption failure", fakeAsync(() => {
      jest.spyOn(CipherViewLikeUtils, "decryptionFailure").mockReturnValue(true);
      const openSpy = jest
        .spyOn(DecryptionFailureDialogComponent, "open")
        .mockReturnValue({} as any);

      void service.viewCipher(makeCipher({ id: "c1" }));
      tick();

      expect(openSpy).toHaveBeenCalled();
      expect(router.navigate).not.toHaveBeenCalled();
    }));

    it("ignores a second view request while one is already pending", fakeAsync(() => {
      jest.spyOn(CipherViewLikeUtils, "decryptionFailure").mockReturnValue(false);
      passwordRepromptService.passwordRepromptCheck.mockResolvedValue(true);

      void service.viewCipher(makeCipher({ id: "first" }));
      void service.viewCipher(makeCipher({ id: "second" }));
      tick();

      expect(router.navigate).toHaveBeenCalledTimes(1);
      expect(router.navigate).toHaveBeenCalledWith(["/view-cipher"], {
        queryParams: { cipherId: "first", type: CipherType.Login },
      });
    }));
  });

  describe("launchCipher", () => {
    it("does nothing when the cipher cannot launch", async () => {
      jest.spyOn(CipherViewLikeUtils, "canLaunch").mockReturnValue(false);
      jest.spyOn(CipherViewLikeUtils, "getLaunchUri").mockReturnValue(undefined);

      await service.launchCipher(makeCipher());

      expect(cipherService.updateLastLaunchedDate).not.toHaveBeenCalled();
    });

    it("updates the last-launched date and opens a new tab", async () => {
      jest.spyOn(CipherViewLikeUtils, "canLaunch").mockReturnValue(true);
      jest.spyOn(CipherViewLikeUtils, "getLaunchUri").mockReturnValue("https://example.com");
      const newTab = jest.spyOn(BrowserApi, "createNewTab").mockResolvedValue({} as any);
      jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(false);

      await service.launchCipher(makeCipher({ id: "c1" }));

      expect(cipherService.updateLastLaunchedDate).toHaveBeenCalledWith("c1", "user-1");
      expect(newTab).toHaveBeenCalledWith("https://example.com");
    });

    it("does nothing for a restricted cipher", async () => {
      jest.spyOn(CipherViewLikeUtils, "canLaunch").mockReturnValue(true);
      jest.spyOn(CipherViewLikeUtils, "getLaunchUri").mockReturnValue("https://example.com");
      const newTab = jest.spyOn(BrowserApi, "createNewTab").mockResolvedValue({} as any);

      await service.launchCipher(makeCipher({ id: "c1", partial: true }));

      expect(cipherService.updateLastLaunchedDate).not.toHaveBeenCalled();
      expect(newTab).not.toHaveBeenCalled();
    });
  });
});
