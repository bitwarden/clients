import { ChangeDetectionStrategy, Component, output, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { Route, Router, provideRouter } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";

import { SETTINGS_ROW_WAIT_MS } from "./search/reveal-settings-row";
import { SettingsSearchEntry } from "./search/settings-search-entry";
import { SettingsSearchSelection } from "./search/settings-search.component";
import { SettingsLayoutComponent } from "./settings-layout.component";
import { SETTINGS_ROUTES } from "./settings.routes";

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class StubPageComponent {
  readonly focus = jest.fn();
  readonly searchSelected = output<SettingsSearchSelection>();
}

/** Shows its setting only once `themeShown` is set, like a page still loading its settings. */
const themeShown = signal(true);

@Component({
  template: `@if (shown()) {
    <div id="setting-theme"><button type="button">Theme</button></div>
  }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubGeneralPageComponent extends StubPageComponent {
  protected readonly shown = themeShown;
}

/** The real settings routes, with each page swapped for a stub, plus a second page to switch to. */
const STUB_SETTINGS_ROUTES: Route[] = [
  ...SETTINGS_ROUTES.map((route) =>
    route.component == null ? route : { ...route, component: StubGeneralPageComponent },
  ),
  { path: "other", component: StubPageComponent },
];

const THEME: SettingsSearchEntry = { id: "theme", page: "general", labelKey: "theme" };

describe("SettingsLayoutComponent", () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    themeShown.set(true);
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
  const themeButton = (): HTMLElement | null =>
    harness.fixture.nativeElement.querySelector("#setting-theme button");
  /** Renders until `element()` has focus or 2s pass; reveal waits on navigation and settings. */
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
      await open("/settings/other");

      expect(shownPage().focus).toHaveBeenCalled();
    });
  });

  describe("search", () => {
    it("opens the page of the chosen result and focuses its setting", async () => {
      await open("/settings/other");
      attach();

      shownPage().searchSelected.emit({ entry: THEME, viaKeyboard: true });
      await waitForFocus(themeButton);

      expect(TestBed.inject(Router).url).toBe("/settings/general");
      expect(document.activeElement).toBe(themeButton());
      expect(shownPage().focus).not.toHaveBeenCalled();
    });

    it("waits for a setting the page shows after loading, then focuses it", async () => {
      themeShown.set(false);
      await open("/settings/other");
      attach();

      shownPage().searchSelected.emit({ entry: THEME, viaKeyboard: false });
      await harness.fixture.whenStable();
      harness.detectChanges();
      expect(themeButton()).toBeNull();

      themeShown.set(true);
      await waitForFocus(themeButton);

      expect(document.activeElement).toBe(themeButton());
    });

    it("focuses the setting of a result on the page already shown", async () => {
      await open("/settings/general");
      attach();

      shownPage().searchSelected.emit({ entry: THEME, viaKeyboard: false });
      await waitForFocus(themeButton);

      expect(document.activeElement).toBe(themeButton());
    });

    it("focuses the page when the result's setting is not shown", async () => {
      themeShown.set(false);
      await open("/settings/general");
      attach();

      jest.useFakeTimers();
      shownPage().searchSelected.emit({ entry: THEME, viaKeyboard: false });
      await jest.advanceTimersByTimeAsync(SETTINGS_ROW_WAIT_MS);
      harness.detectChanges();

      expect(shownPage().focus).toHaveBeenCalled();
    });
  });
});
