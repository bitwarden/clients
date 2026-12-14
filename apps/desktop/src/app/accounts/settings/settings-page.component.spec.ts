import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ActivatedRoute } from "@angular/router";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { SettingsSection } from "./definitions/setting-definition";
import { SettingsStateService } from "./definitions/settings-state.service";
import { SettingsPageComponent } from "./settings-page.component";

// Stands in for the real pages, whose sections need the app's services.
jest.mock("./settings-pages", () => ({
  SETTINGS_PAGE_ROUTE_DATA_KEY: "settingsPage",
  getSettingsPage: (id: string) => ({ id, sections: mockSections }),
}));

@Component({
  template: `<div id="settings-row-first">first</div>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class FirstSectionComponent {}

@Component({
  template: `<div id="settings-row-second">second</div>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class SecondSectionComponent {}

const mockSections: SettingsSection[] = [
  {
    id: "first",
    headingKey: "firstHeader",
    component: FirstSectionComponent,
    settings: [{ id: "first", labelKey: "firstLabel" }],
  },
  {
    id: "second",
    headingKey: "secondHeader",
    component: SecondSectionComponent,
    settings: [
      { id: "second", labelKey: "secondLabel" },
      { id: "secondChild", labelKey: "secondChildLabel" },
    ],
  },
];

describe("SettingsPageComponent", () => {
  let fixture: ComponentFixture<SettingsPageComponent>;
  const hidden = signal<ReadonlySet<string>>(new Set());

  beforeEach(() => {
    hidden.set(new Set());
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    TestBed.configureTestingModule({
      providers: [
        { provide: I18nService, useValue: i18nService },
        { provide: ActivatedRoute, useValue: { snapshot: { data: { settingsPage: "general" } } } },
        {
          provide: SettingsStateService,
          useValue: { isVisible: () => (id: string) => !hidden().has(id) },
        },
      ],
    });
    fixture = TestBed.createComponent(SettingsPageComponent);
    fixture.detectChanges();
  });

  const section = (id: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid='settings-section-${id}']`);

  it("draws each section's heading above its component, as a labelled group", () => {
    const first = section("first")!;
    const heading = first.querySelector("h2")!;

    expect(heading.textContent?.trim()).toBe("firstHeader");
    expect(first.getAttribute("role")).toBe("group");
    expect(first.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(heading.nextElementSibling?.querySelector("#settings-row-first")).not.toBeNull();
  });

  it("hides a section, heading included, when none of its settings are shown", () => {
    hidden.set(new Set(["first"]));
    fixture.detectChanges();

    expect(section("first")).toBeNull();
    expect(fixture.nativeElement.querySelector("#settings-row-first")).toBeNull();
  });

  it("leaves the bottom margin off only the last shown section", () => {
    const margin = (id: string) => section(id)!.querySelector("section")!.className;

    expect(margin("first")).not.toBe("");
    expect(margin("second")).toBe("");

    hidden.set(new Set(["second", "secondChild"]));
    fixture.detectChanges();

    expect(margin("first")).toBe("");
  });

  it("keeps a section while any of its settings is shown", () => {
    hidden.set(new Set(["secondChild"]));
    fixture.detectChanges();

    expect(section("second")).not.toBeNull();
  });
});
