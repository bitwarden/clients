import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { SettingsSearchStateService } from "../search/settings-search-state.service";

import { SettingsSection } from "./setting-definition";
import { SettingsSectionsComponent } from "./settings-sections.component";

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

const SECTIONS: SettingsSection[] = [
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

describe("SettingsSectionsComponent", () => {
  let fixture: ComponentFixture<SettingsSectionsComponent>;
  const hidden = signal<ReadonlySet<string>>(new Set());

  beforeEach(() => {
    hidden.set(new Set());
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    TestBed.configureTestingModule({
      providers: [
        { provide: I18nService, useValue: i18nService },
        {
          provide: SettingsSearchStateService,
          useValue: { isVisible: () => (id: string) => !hidden().has(id) },
        },
      ],
    });
    fixture = TestBed.createComponent(SettingsSectionsComponent);
    fixture.componentRef.setInput("sections", SECTIONS);
    fixture.detectChanges();
  });

  const section = (id: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid='settings-section-${id}']`);

  it("draws each section's heading above its component, as a labelled group", () => {
    const first = section("first")!;
    const heading = first.querySelector("h3")!;

    expect(heading.textContent?.trim()).toBe("firstHeader");
    expect(first.getAttribute("role")).toBe("group");
    expect(first.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(heading.nextElementSibling?.querySelector("#settings-row-first")).not.toBeNull();
  });

  it("renders the sections in order", () => {
    const parts = Array.from(
      fixture.nativeElement.querySelectorAll(
        "h3, [id^='settings-row-']",
      ) as NodeListOf<HTMLElement>,
    ).map((el) => el.textContent?.trim());

    expect(parts).toEqual(["firstHeader", "first", "secondHeader", "second"]);
  });

  it("hides a section, heading included, when none of its settings are shown", () => {
    hidden.set(new Set(["first"]));
    fixture.detectChanges();

    expect(section("first")).toBeNull();
    expect(fixture.nativeElement.querySelector("#settings-row-first")).toBeNull();
  });

  it("keeps a section while any of its settings is shown", () => {
    hidden.set(new Set(["secondChild"]));
    fixture.detectChanges();

    expect(section("second")).not.toBeNull();
  });
});
