import { Location } from "@angular/common";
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

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class StubVaultViewComponent {}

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
          { path: "vault", component: StubVaultViewComponent },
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
  const navLink = (id: string) => query<HTMLAnchorElement>(`#settings_button_nav-${id}`);
  const heading = () => query<HTMLElement>("#settings-heading");
  const settle = async () => {
    await harness.fixture.whenStable();
    harness.detectChanges();
    TestBed.tick();
  };

  describe("navigation", () => {
    it("opens the first page by default, with its heading and scope line", async () => {
      await open();

      expect(TestBed.inject(Router).url).toBe("/settings/general");
      expect(heading().textContent?.trim()).toBe("general");
      expect(heading().nextElementSibling?.textContent?.trim()).toBe("settingsScopeDeviceDesc");
    });

    it("marks the active page with aria-current", async () => {
      await open();

      expect(navLink("general").getAttribute("aria-current")).toBe("page");
    });

    it("moves focus to the page heading when the active page is selected", async () => {
      await open();
      document.body.appendChild(harness.fixture.nativeElement);
      expect(document.activeElement).not.toBe(heading());

      navLink("general").click();
      await settle();

      expect(document.activeElement).toBe(heading());
    });

    it("names each nav group", async () => {
      await open();

      expect(query("[aria-labelledby='settings-nav-app']")).not.toBeNull();
      expect(query("#settings-nav-app").textContent?.trim()).toBe("settingsNavDevice");
    });
  });

  describe("close", () => {
    const close = () => query<HTMLButtonElement>("#settings_button_close").click();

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
