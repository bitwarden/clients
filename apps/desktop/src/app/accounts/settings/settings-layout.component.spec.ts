import { Location } from "@angular/common";
import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { mock } from "jest-mock-extended";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { PageComponent } from "@bitwarden/components";

import { DesktopHeaderComponent } from "../../layout/header/desktop-header.component";

import { SettingsSearchStateService } from "./search/settings-search-state.service";
import { SettingsSearchComponent } from "./search/settings-search.component";
import { SETTINGS_SEARCH_ENTRIES, SettingsSearchEntry } from "./search/settings-search.registry";
import { SettingsLayoutComponent } from "./settings-layout.component";
import { SETTINGS_PAGE_ROUTE_DATA_KEY, SETTINGS_PAGES } from "./settings-pages";

@Component({
  selector: "bit-page",
  template: "<ng-content />",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockPageComponent {}

@Component({
  selector: "app-header",
  template: "<ng-content />",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockHeaderComponent {}

@Component({
  template: `<div id="settings-row-sessionTimeout"><button type="button">Timeout</button></div>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubSecurityPageComponent {}

@Component({
  template: `<div id="settings-row-clearClipboard"><button type="button">Clear</button></div>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubVaultPageComponent {}

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class StubPageComponent {}

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class StubVaultViewComponent {}

const pageIds = SETTINGS_PAGES.map((p) => p.id);

function entry(id: SettingsSearchEntry["id"]): SettingsSearchEntry {
  return SETTINGS_SEARCH_ENTRIES.find((e) => e.id === id)!;
}

describe("SettingsLayoutComponent", () => {
  const userId = "user-id" as UserId;
  const accountService = mockAccountServiceWith(userId, { email: "user@example.com" });
  const searchState = {
    entries: signal(SETTINGS_SEARCH_ENTRIES),
    isVisible: signal(() => true),
    refresh: jest.fn().mockResolvedValue(undefined),
  };

  let harness: RouterTestingHarness;

  beforeEach(async () => {
    jest.clearAllMocks();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: "vault", component: StubVaultViewComponent },
          {
            path: "settings",
            component: SettingsLayoutComponent,
            children: [
              { path: "", pathMatch: "full", redirectTo: "security" },
              ...pageIds.map((id) => ({
                path: id,
                component:
                  id === "security"
                    ? StubSecurityPageComponent
                    : id === "vault"
                      ? StubVaultPageComponent
                      : StubPageComponent,
                data: { [SETTINGS_PAGE_ROUTE_DATA_KEY]: id },
              })),
            ],
          },
        ]),
        { provide: AccountService, useValue: accountService },
        { provide: I18nService, useValue: i18nService },
      ],
    });
    TestBed.overrideComponent(SettingsLayoutComponent, {
      set: { providers: [{ provide: SettingsSearchStateService, useValue: searchState }] },
    });
    TestBed.overrideComponent(SettingsLayoutComponent, {
      remove: { imports: [PageComponent, DesktopHeaderComponent] },
      add: { imports: [MockPageComponent, MockHeaderComponent] },
    });

    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    harness?.fixture.nativeElement.remove();
  });

  const open = async (url = "/settings") => {
    await harness.navigateByUrl(url);
    harness.detectChanges();
  };
  const query = <T extends HTMLElement>(selector: string): T =>
    harness.routeNativeElement!.querySelector(selector) as T;
  const navLink = (id: string) => query<HTMLAnchorElement>(`#settings_button_nav-${id}`);
  const heading = () => query<HTMLElement>("[data-testid='settings-heading']");
  const settle = async () => {
    await harness.fixture.whenStable();
    harness.detectChanges();
    TestBed.tick();
  };
  const attach = () => document.body.appendChild(harness.fixture.nativeElement);

  describe("navigation", () => {
    it("opens the first page by default", async () => {
      await open();

      expect(TestBed.inject(Router).url).toBe("/settings/security");
      expect(heading().textContent?.trim()).toBe("security");
    });

    it("lists the account scope pages first, in order, then the device pages", async () => {
      await open();

      const ids = Array.from(query("nav").querySelectorAll("a")).map((a) =>
        a.id.replace("settings_button_nav-", ""),
      );
      expect(ids).toEqual(["security", "vault", "general", "integrations", "advanced"]);
      const accountGroup = query("[aria-labelledby~='settings-nav-account']");
      expect(
        Array.from(accountGroup.querySelectorAll("a")).map((a) =>
          a.id.replace("settings_button_nav-", ""),
        ),
      ).toEqual(["security", "vault"]);
    });

    it("marks only the active page with aria-current", async () => {
      await open();
      expect(navLink("security").getAttribute("aria-current")).toBe("page");
      pageIds
        .filter((id) => id !== "security")
        .forEach((id) => expect(navLink(id).getAttribute("aria-current")).toBeNull());

      navLink("vault").click();
      await settle();

      expect(navLink("vault").getAttribute("aria-current")).toBe("page");
      expect(navLink("security").getAttribute("aria-current")).toBeNull();
    });

    it("routes each nav item to its page without adding history entries", async () => {
      await open();
      const router = TestBed.inject(Router);
      const navigateByUrl = jest.spyOn(router, "navigateByUrl");

      navLink("integrations").click();
      await settle();

      expect(router.url).toBe("/settings/integrations");
      expect(navigateByUrl).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ replaceUrl: true }),
      );
    });

    it("shows the page heading and its scope line", async () => {
      await open("/settings/vault");

      expect(heading().tagName).toBe("H2");
      expect(heading().getAttribute("tabindex")).toBe("-1");
      expect(heading().textContent?.trim()).toBe("vault");
      expect(heading().nextElementSibling?.textContent?.trim()).toBe("settingsScopeVaultDesc");
    });

    it("moves focus to the new page heading when a page is selected", async () => {
      await open();
      attach();
      expect(document.activeElement).not.toBe(heading());

      navLink("vault").click();
      await settle();

      expect(heading().textContent?.trim()).toBe("vault");
      expect(document.activeElement).toBe(heading());
    });

    it("names the active account under the account pages", async () => {
      await open();

      expect(query("[data-testid='settings-nav-account-email']").textContent?.trim()).toBe(
        "user@example.com",
      );
    });
  });

  describe("search", () => {
    const search = () =>
      harness.fixture.debugElement.query(
        (el) => el.componentInstance instanceof SettingsSearchComponent,
      ).componentInstance as SettingsSearchComponent;

    it("refreshes the search state when Settings opens and when the search box gets focus", async () => {
      await open();
      expect(searchState.refresh).toHaveBeenCalledTimes(1);

      query<HTMLInputElement>("[data-testid='settings-search-input']").dispatchEvent(
        new FocusEvent("focusin", { bubbles: true }),
      );

      expect(searchState.refresh).toHaveBeenCalledTimes(2);
    });

    it("opens the page of the chosen result and focuses its row", async () => {
      await open();
      attach();

      search().selected.emit({ entry: entry("clearClipboard"), viaKeyboard: true });
      await settle();

      expect(TestBed.inject(Router).url).toBe("/settings/vault");
      expect(document.activeElement?.textContent).toBe("Clear");
    });

    it("focuses the row of a result on the page already shown", async () => {
      await open();
      attach();

      search().selected.emit({ entry: entry("sessionTimeout"), viaKeyboard: false });
      await settle();

      expect(document.activeElement?.textContent).toBe("Timeout");
    });

    it("focuses the page heading when the result's row is not shown", async () => {
      await open();
      attach();

      search().selected.emit({ entry: entry("hardwareAcceleration"), viaKeyboard: false });
      await settle();

      expect(TestBed.inject(Router).url).toBe("/settings/advanced");
      expect(document.activeElement).toBe(heading());
    });
  });

  describe("close", () => {
    const close = () => query<HTMLButtonElement>("[data-testid='settings-close']").click();

    it("goes back when the user came from another page in the app", async () => {
      await open("/vault");
      await open("/settings/general");
      const back = jest.spyOn(TestBed.inject(Location), "back").mockImplementation();

      close();

      expect(back).toHaveBeenCalled();
    });

    it("falls back to the vault when settings was the first navigation", async () => {
      await open();
      const back = jest.spyOn(TestBed.inject(Location), "back");

      close();
      await settle();

      expect(TestBed.inject(Router).url).toBe("/vault");
      expect(back).not.toHaveBeenCalled();
    });
  });
});
