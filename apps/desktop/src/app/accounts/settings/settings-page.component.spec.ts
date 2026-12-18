import { ChangeDetectionStrategy, Component, computed, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideRouter } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PageComponent, SectionComponent } from "@bitwarden/components";

import { DesktopHeaderComponent } from "../../layout/header/desktop-header.component";

import { SettingsSection } from "./definitions/setting-definition";
import { SettingsStateService } from "./definitions/settings-state.service";
import { SettingsSearchRefresh } from "./search/settings-search-refresh";
import { SettingsSearchComponent } from "./search/settings-search.component";
import { SettingsSearchEntry } from "./search/settings-search.registry";
import { SettingsPageComponent } from "./settings-page.component";
import { SettingsPage } from "./settings-pages";

// Keeps the real pages, whose sections need the app's services, out of the test.
jest.mock("./settings-pages", () => ({ SETTINGS_PAGE_ROUTE_DATA_KEY: "settingsPage" }));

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
  template: `<div id="setting-first">first</div>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class FirstSectionComponent {}

@Component({
  template: `<div id="setting-second">second</div>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class SecondSectionComponent {}

const mockSections: SettingsSection[] = [
  {
    id: "first",
    headingKey: "firstHeader",
    component: FirstSectionComponent,
    settings: { first: { id: "first", labelKey: "firstLabel" } },
  },
  {
    id: "second",
    headingKey: "secondHeader",
    component: SecondSectionComponent,
    settings: {
      second: { id: "second", labelKey: "secondLabel" },
      secondChild: { id: "secondChild", labelKey: "secondChildLabel" },
    },
  },
];

const mockPage: SettingsPage = {
  id: "general",
  labelKey: "pageLabel",
  descriptionKey: "pageDescription",
  sections: mockSections,
};

describe("SettingsPageComponent", () => {
  let harness: RouterTestingHarness;
  let component: SettingsPageComponent;
  const hidden = signal<ReadonlySet<string>>(new Set());
  const searchRefresh = mock<SettingsSearchRefresh>();

  beforeEach(async () => {
    hidden.set(new Set());
    jest.clearAllMocks();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: "settings/general",
            component: SettingsPageComponent,
            data: { settingsPage: mockPage },
          },
        ]),
        { provide: I18nService, useValue: i18nService },
        {
          provide: SettingsStateService,
          useValue: {
            isVisible: computed(() => (id: string) => !hidden().has(id)),
            entries: signal([]),
          } satisfies Partial<SettingsStateService>,
        },
        { provide: SettingsSearchRefresh, useValue: searchRefresh },
      ],
    });
    TestBed.overrideComponent(SettingsPageComponent, {
      remove: { imports: [PageComponent, DesktopHeaderComponent] },
      add: { imports: [MockPageComponent, MockHeaderComponent] },
    });

    harness = await RouterTestingHarness.create();
    component = await harness.navigateByUrl("/settings/general", SettingsPageComponent);
    harness.detectChanges();
  });

  afterEach(() => {
    harness?.fixture.nativeElement.remove();
  });

  const query = <T extends HTMLElement>(selector: string): T | null =>
    harness.routeNativeElement!.querySelector<T>(selector);
  const section = (id: string) => query(`[data-testid='settings-section-${id}']`);
  const pageContent = () => query("#settings-page")!;
  const crumbs = () =>
    Array.from(
      harness.routeNativeElement!.querySelectorAll<HTMLElement>(
        "bit-breadcrumbs a, bit-breadcrumbs [aria-current='page']",
      ),
    );

  it("shows the page as a breadcrumb after a Settings crumb that links to /settings", () => {
    expect(crumbs().map((crumb) => crumb.textContent?.trim())).toEqual(["settings", "pageLabel"]);
    expect(crumbs()[0].getAttribute("href")).toBe("/settings");
  });

  it("names the page region and describes it with the page description", () => {
    expect(pageContent().getAttribute("aria-label")).toBe("pageLabel");
    expect(query("#settings-page-description")?.textContent?.trim()).toBe("pageDescription");
    expect(pageContent().getAttribute("aria-describedby")).toBe("settings-page-description");
  });

  it("moves focus to the page region on focus()", () => {
    document.body.appendChild(harness.fixture.nativeElement);

    component.focus();

    expect(document.activeElement).toBe(pageContent());
  });

  it("draws each section's heading above its component, as a labelled group", () => {
    const first = section("first")!;
    const heading = first.querySelector("h2")!;

    expect(heading.textContent?.trim()).toBe("firstHeader");
    expect(first.getAttribute("role")).toBe("group");
    expect(first.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(heading.nextElementSibling?.querySelector("#setting-first")).not.toBeNull();
  });

  it("hides a section, heading included, when none of its settings are shown", () => {
    hidden.set(new Set(["first"]));
    harness.detectChanges();

    expect(section("first")).toBeNull();
    expect(query("#setting-first")).toBeNull();
  });

  it("leaves the bottom margin off only the last shown section", () => {
    const marginsDisabled = () =>
      harness
        .routeDebugElement!.queryAll(By.directive(SectionComponent))
        .map((el) => (el.componentInstance as SectionComponent).disableMargin());

    expect(marginsDisabled()).toEqual([false, true]);

    hidden.set(new Set(["second", "secondChild"]));
    harness.detectChanges();

    expect(marginsDisabled()).toEqual([true]);
  });

  it("keeps a section while any of its settings is shown", () => {
    hidden.set(new Set(["secondChild"]));
    harness.detectChanges();

    expect(section("second")).not.toBeNull();
  });

  describe("search", () => {
    const search = () =>
      harness.routeDebugElement!.query(By.directive(SettingsSearchComponent))
        .componentInstance as SettingsSearchComponent;

    it("refreshes the search state when the search box gets focus", () => {
      query<HTMLInputElement>("app-settings-search input")!.dispatchEvent(
        new FocusEvent("focusin", { bubbles: true }),
      );

      expect(searchRefresh.refresh).toHaveBeenCalledTimes(1);
    });

    it("reports the search result the user chooses", () => {
      const entry: SettingsSearchEntry = { id: "first", page: "general", labelKey: "firstLabel" };
      const selections: unknown[] = [];
      component.searchSelected.subscribe((selection) => selections.push(selection));

      search().selected.emit({ entry, viaKeyboard: true });

      expect(selections).toEqual([{ entry, viaKeyboard: true }]);
    });
  });
});
