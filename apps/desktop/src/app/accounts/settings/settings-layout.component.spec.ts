import { ChangeDetectionStrategy, Component, Type, output, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { Route, Router, provideRouter } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";

import { SETTINGS_ROW_WAIT_MS } from "./search/reveal-settings-row";
import { SettingsSearchSelection } from "./search/settings-search.component";
import { SettingsSearchEntry } from "./search/settings-search.registry";
import { SettingsLayoutComponent } from "./settings-layout.component";
import { SETTINGS_PAGE_ROUTE_DATA_KEY, SettingsPage } from "./settings-pages";
import { SETTINGS_ROUTES } from "./settings.routes";

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class StubPageComponent {
  readonly focus = jest.fn();
  readonly searchSelected = output<SettingsSearchSelection>();
}

@Component({
  template: `<div id="settings-row-sessionTimeout"><button type="button">Timeout</button></div>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubSecurityPageComponent extends StubPageComponent {}

/** Shows its row only once `vaultRowShown` is set, like a page still loading its settings. */
const vaultRowShown = signal(true);

@Component({
  template: `@if (shown()) {
    <div id="settings-row-clearClipboard"><button type="button">Clear</button></div>
  }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubVaultPageComponent extends StubPageComponent {
  protected readonly shown = vaultRowShown;
}

const STUB_PAGES: Record<string, Type<StubPageComponent>> = {
  security: StubSecurityPageComponent,
  vault: StubVaultPageComponent,
};

/** The real settings routes, with each page swapped for a stub. */
const STUB_SETTINGS_ROUTES: Route[] = SETTINGS_ROUTES.map((route) => {
  const page = route.data?.[SETTINGS_PAGE_ROUTE_DATA_KEY] as SettingsPage | undefined;
  return page == null ? route : { ...route, component: STUB_PAGES[page.id] ?? StubPageComponent };
});

const ENTRIES: SettingsSearchEntry[] = [
  { id: "sessionTimeout", page: "security", labelKey: "sessionTimeoutHeader" },
  { id: "clearClipboard", page: "vault", labelKey: "clearClipboard" },
  { id: "hardwareAcceleration", page: "advanced", labelKey: "enableHardwareAcceleration" },
];

function entry(id: string): SettingsSearchEntry {
  return ENTRIES.find((e) => e.id === id)!;
}

describe("SettingsLayoutComponent", () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    vaultRowShown.set(true);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: "settings", component: SettingsLayoutComponent, children: STUB_SETTINGS_ROUTES },
        ]),
      ],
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
    await harness.fixture.whenStable();
  };
  const shownPage = () =>
    harness.fixture.debugElement.query((el) => el.componentInstance instanceof StubPageComponent)
      .componentInstance as StubPageComponent;
  const attach = () => document.body.appendChild(harness.fixture.nativeElement);
  const rowButton = (id: string): HTMLElement | null =>
    harness.fixture.nativeElement.querySelector(`#settings-row-${id} button`);
  /** Renders until `element()` has focus or 2s pass; reveal waits on navigation and rows. */
  const waitForFocus = async (element: () => Element | null) => {
    const deadline = Date.now() + 2000;
    while (document.activeElement !== element() && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      harness.detectChanges();
    }
  };

  describe("navigation", () => {
    it("opens the first page by default", async () => {
      await open();

      expect(TestBed.inject(Router).url).toBe("/settings/security");
    });

    it("leaves focus alone when settings opens", async () => {
      await open();

      expect(shownPage().focus).not.toHaveBeenCalled();
    });

    it("moves focus to the new page on a page switch", async () => {
      await open();
      await open("/settings/vault");

      expect(shownPage().focus).toHaveBeenCalled();
    });
  });

  describe("search", () => {
    it("opens the page of the chosen result and focuses its row", async () => {
      await open();
      attach();

      shownPage().searchSelected.emit({ entry: entry("clearClipboard"), viaKeyboard: true });
      await waitForFocus(() => rowButton("clearClipboard"));

      expect(TestBed.inject(Router).url).toBe("/settings/vault");
      expect(document.activeElement).toBe(rowButton("clearClipboard"));
      expect(shownPage().focus).not.toHaveBeenCalled();
    });

    it("waits for a row the page shows after loading, then focuses it", async () => {
      vaultRowShown.set(false);
      await open();
      attach();

      shownPage().searchSelected.emit({ entry: entry("clearClipboard"), viaKeyboard: false });
      await harness.fixture.whenStable();
      harness.detectChanges();
      expect(rowButton("clearClipboard")).toBeNull();

      vaultRowShown.set(true);
      await waitForFocus(() => rowButton("clearClipboard"));

      expect(document.activeElement).toBe(rowButton("clearClipboard"));
    });

    it("focuses the row of a result on the page already shown", async () => {
      await open();
      attach();

      shownPage().searchSelected.emit({ entry: entry("sessionTimeout"), viaKeyboard: false });
      await waitForFocus(() => rowButton("sessionTimeout"));

      expect(document.activeElement).toBe(rowButton("sessionTimeout"));
    });

    it("focuses the page when the result's row is not shown", async () => {
      await open();
      attach();

      jest.useFakeTimers();
      shownPage().searchSelected.emit({ entry: entry("hardwareAcceleration"), viaKeyboard: false });
      await jest.advanceTimersByTimeAsync(SETTINGS_ROW_WAIT_MS);
      harness.detectChanges();

      expect(TestBed.inject(Router).url).toBe("/settings/advanced");
      expect(shownPage().focus).toHaveBeenCalled();
    });
  });
});
