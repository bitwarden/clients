import { ChangeDetectionStrategy, Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { Route, Router, provideRouter } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PageComponent } from "@bitwarden/components";

import { DesktopHeaderComponent } from "../../layout/header/desktop-header.component";

import { SettingsLayoutComponent } from "./settings-layout.component";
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

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class StubPageComponent {}

/** The real settings routes, with each page swapped for a stub. */
const STUB_SETTINGS_ROUTES: Route[] = SETTINGS_ROUTES.map((route) =>
  route.component == null ? route : { ...route, component: StubPageComponent },
);

describe("SettingsLayoutComponent", () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: "settings", component: SettingsLayoutComponent, children: STUB_SETTINGS_ROUTES },
        ]),
        { provide: I18nService, useValue: i18nService },
      ],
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
  const pageContent = () => query<HTMLElement>("#settings-page");
  const crumbs = () =>
    Array.from(
      harness.routeNativeElement!.querySelectorAll<HTMLElement>(
        "bit-breadcrumbs a, bit-breadcrumbs [aria-current='page']",
      ),
    );
  const currentCrumb = () => query<HTMLElement>("bit-breadcrumbs [aria-current='page']");
  const settle = async () => {
    await harness.fixture.whenStable();
    harness.detectChanges();
    TestBed.tick();
  };

  describe("navigation", () => {
    it("opens the first page by default", async () => {
      await open();

      expect(TestBed.inject(Router).url).toBe("/settings/general");
      expect(currentCrumb().textContent?.trim()).toBe("general");
    });

    it("shows the page as a breadcrumb after a Settings crumb that links to /settings", async () => {
      await open();

      expect(crumbs().map((crumb) => crumb.textContent?.trim())).toEqual(["settings", "general"]);
      expect(crumbs()[0].getAttribute("href")).toBe("/settings");
      expect(query("#settings-heading")).toBeNull();
    });

    it("names the page region and describes it with the scope line", async () => {
      await open();

      expect(pageContent().getAttribute("aria-label")).toBe("general");
      expect(query("#settings-page-description").textContent?.trim()).toBe(
        "settingsScopeDeviceDesc",
      );
      expect(pageContent().getAttribute("aria-describedby")).toBe("settings-page-description");
    });

    it("leaves focus alone when settings opens", async () => {
      await open();
      document.body.appendChild(harness.fixture.nativeElement);
      await settle();

      expect(document.activeElement).not.toBe(pageContent());
    });
  });
});
