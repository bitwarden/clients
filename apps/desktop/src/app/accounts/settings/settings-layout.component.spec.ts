import { Location } from "@angular/common";
import { ChangeDetectionStrategy, Component, Type, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { Route, Router, provideRouter } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { mock } from "jest-mock-extended";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { PageComponent } from "@bitwarden/components";

import { DesktopHeaderComponent } from "../../layout/header/desktop-header.component";

import { SETTINGS_ROW_WAIT_MS } from "./search/reveal-settings-row";
import { SettingsSearchRefresh } from "./search/settings-search-refresh";
import { SettingsSearchStateService } from "./search/settings-search-state.service";
import { SettingsSearchComponent } from "./search/settings-search.component";
import { SettingsSearchEntry } from "./search/settings-search.registry";
import { SettingsLayoutComponent } from "./settings-layout.component";
import { SETTINGS_PAGE_ROUTE_DATA_KEY } from "./settings-pages";
import { SETTINGS_ROUTES } from "./settings.routes";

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

/** Shows its row only once `vaultRowShown` is set, like a page still loading its settings. */
const vaultRowShown = signal(true);

@Component({
  template: `@if (shown()) {
    <div id="settings-row-clearClipboard"><button type="button">Clear</button></div>
  }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubVaultPageComponent {
  protected readonly shown = vaultRowShown;
}

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class StubPageComponent {}

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class StubVaultViewComponent {}

const STUB_PAGES: Record<string, Type<unknown>> = {
  security: StubSecurityPageComponent,
  vault: StubVaultPageComponent,
};

/** The real settings routes, with each page swapped for a stub. */
const STUB_SETTINGS_ROUTES: Route[] = SETTINGS_ROUTES.map((route) =>
  route.component == null
    ? route
    : {
        ...route,
        component: STUB_PAGES[route.data?.[SETTINGS_PAGE_ROUTE_DATA_KEY]] ?? StubPageComponent,
      },
);

const ENTRIES: SettingsSearchEntry[] = [
  { id: "sessionTimeout", page: "security", labelKey: "sessionTimeoutHeader" },
  { id: "clearClipboard", page: "vault", labelKey: "clearClipboard" },
  { id: "hardwareAcceleration", page: "advanced", labelKey: "enableHardwareAcceleration" },
];

function entry(id: string): SettingsSearchEntry {
  return ENTRIES.find((e) => e.id === id)!;
}

describe("SettingsLayoutComponent", () => {
  const accountService = mockAccountServiceWith("user-id" as UserId, {
    email: "user@example.com",
  });
  const searchState = {
    entries: signal(ENTRIES),
    isVisible: signal(() => true),
  };
  const searchRefresh = { refresh: jest.fn() };

  let harness: RouterTestingHarness;

  beforeEach(async () => {
    jest.clearAllMocks();
    vaultRowShown.set(true);
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: "vault", component: StubVaultViewComponent },
          { path: "settings", component: SettingsLayoutComponent, children: STUB_SETTINGS_ROUTES },
        ]),
        { provide: AccountService, useValue: accountService },
        { provide: I18nService, useValue: i18nService },
      ],
    });
    TestBed.overrideComponent(SettingsLayoutComponent, {
      set: {
        providers: [
          { provide: SettingsSearchStateService, useValue: searchState },
          { provide: SettingsSearchRefresh, useValue: searchRefresh },
        ],
      },
    });
    TestBed.overrideComponent(SettingsLayoutComponent, {
      remove: { imports: [PageComponent, DesktopHeaderComponent] },
      add: { imports: [MockPageComponent, MockHeaderComponent] },
    });

    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    jest.useRealTimers();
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
  /** Renders until `element()` has focus or 2s pass; reveal waits on navigation and rows. */
  const waitForFocus = async (element: () => Element | null) => {
    const deadline = Date.now() + 2000;
    while (document.activeElement !== element() && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      harness.detectChanges();
    }
  };
  const rowButton = (id: string) => query(`#settings-row-${id} button`);

  describe("navigation", () => {
    it("opens the first page by default", async () => {
      await open();

      expect(TestBed.inject(Router).url).toBe("/settings/security");
      expect(heading().textContent?.trim()).toBe("security");
    });

    it("marks only the active page with aria-current", async () => {
      await open();
      expect(navLink("security").getAttribute("aria-current")).toBe("page");
      expect(navLink("vault").getAttribute("aria-current")).toBeNull();

      navLink("vault").click();
      await settle();

      expect(TestBed.inject(Router).url).toBe("/settings/vault");
      expect(navLink("vault").getAttribute("aria-current")).toBe("page");
      expect(navLink("security").getAttribute("aria-current")).toBeNull();
    });

    it("moves focus to the new page heading when a page is selected", async () => {
      await open();
      attach();
      expect(document.activeElement).not.toBe(heading());

      navLink("vault").click();
      await settle();

      expect(heading().textContent?.trim()).toBe("vault");
      expect(heading().nextElementSibling?.textContent?.trim()).toBe("settingsScopeAccountDesc");
      expect(document.activeElement).toBe(heading());
    });

    it("names nav groups, including the active account in the account group's name", async () => {
      await open();

      expect(query("[aria-labelledby='settings-nav-account']")).not.toBeNull();
      const accountName = query("#settings-nav-account").textContent;
      expect(accountName).toContain("settingsNavAccount");
      expect(accountName).toContain("user@example.com");

      const appGroup = query("[aria-labelledby='settings-nav-app']");
      expect(query("#settings-nav-app").textContent?.trim()).toBe("settingsNavDevice");
      expect(appGroup.querySelector("[data-testid='settings-nav-group-sublabel']")).toBeNull();
    });
  });

  describe("search", () => {
    const search = () =>
      harness.fixture.debugElement.query(
        (el) => el.componentInstance instanceof SettingsSearchComponent,
      ).componentInstance as SettingsSearchComponent;

    it("refreshes the search state when the search box gets focus", async () => {
      await open();
      expect(searchRefresh.refresh).not.toHaveBeenCalled();

      query<HTMLInputElement>("[data-testid='settings-search-input']").dispatchEvent(
        new FocusEvent("focusin", { bubbles: true }),
      );

      expect(searchRefresh.refresh).toHaveBeenCalledTimes(1);
    });

    it("opens the page of the chosen result and focuses its row", async () => {
      await open();
      attach();

      search().selected.emit({ entry: entry("clearClipboard"), viaKeyboard: true });
      await waitForFocus(() => rowButton("clearClipboard"));

      expect(TestBed.inject(Router).url).toBe("/settings/vault");
      expect(document.activeElement).toBe(rowButton("clearClipboard"));
    });

    it("waits for a row the page shows after loading, then focuses it", async () => {
      vaultRowShown.set(false);
      await open();
      attach();

      search().selected.emit({ entry: entry("clearClipboard"), viaKeyboard: false });
      await settle();
      expect(rowButton("clearClipboard")).toBeNull();

      vaultRowShown.set(true);
      await waitForFocus(() => rowButton("clearClipboard"));

      expect(document.activeElement).toBe(rowButton("clearClipboard"));
    });

    it("focuses the row of a result on the page already shown", async () => {
      await open();
      attach();

      search().selected.emit({ entry: entry("sessionTimeout"), viaKeyboard: false });
      await waitForFocus(() => rowButton("sessionTimeout"));

      expect(document.activeElement).toBe(rowButton("sessionTimeout"));
    });

    it("focuses the page heading when the result's row is not shown", async () => {
      await open();
      attach();

      jest.useFakeTimers();
      search().selected.emit({ entry: entry("hardwareAcceleration"), viaKeyboard: false });
      await jest.advanceTimersByTimeAsync(SETTINGS_ROW_WAIT_MS);
      harness.detectChanges();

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
