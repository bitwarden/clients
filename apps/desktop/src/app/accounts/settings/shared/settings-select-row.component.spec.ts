import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormControl, FormGroup } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { NgSelectComponent } from "@ng-select/ng-select";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Option } from "@bitwarden/components";

import { SettingDeclaration } from "../definitions/setting-definition";
import { SETTINGS_SECTIONS, SettingsStateService } from "../definitions/settings-state.service";

import { SettingsSelectRowComponent } from "./settings-select-row.component";

const SETTINGS = {
  fruit: { id: "fruit", labelKey: "fruit", descriptionKey: "pickOne" },
  hidden: { id: "hidden", labelKey: "hidden", setup: () => ({ visible: signal(false) }) },
} satisfies Record<string, SettingDeclaration>;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsSelectRowComponent],
  template: `
    <app-settings-select-row
      [setting]="settings.fruit"
      [control]="form.controls.fruit"
      [items]="items"
    />
    <app-settings-select-row
      [setting]="settings.hidden"
      [control]="form.controls.hidden"
      [items]="items"
    />
  `,
})
class TestHostComponent {
  readonly settings = SETTINGS;
  readonly items: Option<string>[] = [
    { label: "Apple", value: "apple" },
    { label: "Pear", value: "pear" },
  ];
  readonly form = new FormGroup({
    fruit: new FormControl<string | null>("apple"),
    hidden: new FormControl<string | null>("apple"),
  });
}

describe("SettingsSelectRowComponent", () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let host: TestHostComponent;

  beforeEach(async () => {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [
        SettingsStateService,
        {
          provide: SETTINGS_SECTIONS,
          useValue: [
            {
              id: "test",
              headingKey: "testHeader",
              component: class {},
              settings: Object.values(SETTINGS),
            },
          ],
        },
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TestHostComponent);
    host = fixture.componentInstance;
    await settle();
  });

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const row = (): HTMLElement => fixture.nativeElement.querySelector("#settings-row-fruit");
  const selectedLabel = () =>
    row().querySelector("[data-testid='bit-select-value']")?.textContent?.trim();

  it("shows the bound value", async () => {
    host.form.controls.fruit.setValue("pear");
    await settle();

    expect(selectedLabel()).toBe("Pear");
  });

  it("updates the bound control when the user selects an item", async () => {
    const ngSelect: NgSelectComponent = fixture.debugElement
      .query(By.css("#settings-row-fruit"))
      .query(By.directive(NgSelectComponent)).componentInstance;

    ngSelect.select(ngSelect.itemsList.items.find((item) => item.label === "Pear")!);
    await settle();

    expect(host.form.controls.fruit.value).toBe("pear");
  });

  it("labels and describes the select with the setting's label and description", () => {
    const input = row().querySelector<HTMLInputElement>("bit-select input")!;
    const label = row().querySelector(`label[for='${input.id}']`)!;
    const descriptions = input
      .getAttribute("aria-describedby")!
      .split(" ")
      .map((id) => row().querySelector(`#${id}`)?.textContent?.trim());

    expect(label.textContent!.trim()).toBe("fruit");
    expect(descriptions).toContain("pickOne");
  });

  it("disables the select with the bound control", async () => {
    host.form.controls.fruit.disable();
    await settle();

    expect(row().querySelector("bit-select")!.getAttribute("disabled")).not.toBeNull();
  });

  it("hides the row while the setting's binding hides it", () => {
    expect(fixture.nativeElement.querySelector("#settings-row-hidden").classList).toContain(
      "tw-hidden",
    );
    expect(row().classList).not.toContain("tw-hidden");
  });
});
