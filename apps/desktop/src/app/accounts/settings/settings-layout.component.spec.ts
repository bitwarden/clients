import { ChangeDetectionStrategy, Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { Route, Router, provideRouter } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";

import { SettingsLayoutComponent } from "./settings-layout.component";
import { SETTINGS_ROUTES } from "./settings.routes";

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class StubPageComponent {
  readonly focus = jest.fn();
}

/** The real settings routes, with each page swapped for a stub, plus a second page to switch to. */
const STUB_SETTINGS_ROUTES: Route[] = [
  ...SETTINGS_ROUTES.map((route) =>
    route.component == null ? route : { ...route, component: StubPageComponent },
  ),
  { path: "other", component: StubPageComponent },
];

describe("SettingsLayoutComponent", () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: "settings", component: SettingsLayoutComponent, children: STUB_SETTINGS_ROUTES },
        ]),
      ],
    });

    harness = await RouterTestingHarness.create();
  });

  const open = async (url: string) => {
    await harness.navigateByUrl(url);
    harness.detectChanges();
    await harness.fixture.whenStable();
  };
  const shownPage = () =>
    harness.fixture.debugElement.query((el) => el.componentInstance instanceof StubPageComponent)
      .componentInstance as StubPageComponent;

  it("opens the first page by default", async () => {
    await open("/settings");

    expect(TestBed.inject(Router).url).toBe("/settings/general");
  });

  it("leaves focus alone when settings opens", async () => {
    await open("/settings");

    expect(shownPage().focus).not.toHaveBeenCalled();
  });

  it("moves focus to the new page on a page switch", async () => {
    await open("/settings");
    await open("/settings/other");

    expect(shownPage().focus).toHaveBeenCalled();
  });
});
