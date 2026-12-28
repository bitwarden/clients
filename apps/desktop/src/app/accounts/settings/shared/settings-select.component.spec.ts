import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormControl, FormGroup } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { NgSelectComponent } from "@ng-select/ng-select";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Option } from "@bitwarden/components";

import { SettingDeclaration } from "../definitions/setting-definition";
import { SETTINGS_STATE_PAGES, SettingsStateService } from "../definitions/settings-state.service";

import { SettingsSelectComponent } from "./settings-select.component";

const SETTINGS = {
  fruit: { id: "fruit", labelKey: "fruit", descriptionKey: "pickOne" },
  hidden: { id: "hidden", labelKey: "hidden" },
} satisfies Record<string, SettingDeclaration>;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsSelectComponent],
  template: `
    <app-settings-select
      [setting]="settings.fruit"
      [control]="form.controls.fruit"
      [items]="items"
    />
    <app-settings-select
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

describe("SettingsSelectComponent", () => {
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
          provide: SETTINGS_STATE_PAGES,
          useValue: [
            {
              id: "general",
              sections: [
                {
                  id: "test",
                  headingKey: "testHeader",
                  component: class {},
                  settings: SETTINGS,
                  setup: () => ({ hidden: { visible: signal(false) } }),
                },
              ],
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

  const fruitSetting = (): HTMLElement => fixture.nativeElement.querySelector("#setting-fruit");
  const selectedLabel = () =>
    fruitSetting().querySelector("[data-testid='bit-select-value']")?.textContent?.trim();

  it("shows the bound value", async () => {
    host.form.controls.fruit.setValue("pear");
    await settle();

    expect(selectedLabel()).toBe("Pear");
  });

  it("updates the bound control when the user selects an item", async () => {
    const ngSelect: NgSelectComponent = fixture.debugElement
      .query(By.css("#setting-fruit"))
      .query(By.directive(NgSelectComponent)).componentInstance;

    ngSelect.select(ngSelect.itemsList.items.find((item) => item.label === "Pear")!);
    await settle();

    expect(host.form.controls.fruit.value).toBe("pear");
  });

  it("labels and describes the select with the setting's label and description", () => {
    const input = fruitSetting().querySelector<HTMLInputElement>("bit-select input")!;
    const label = fruitSetting().querySelector(`label[for='${input.id}']`)!;
    const descriptions = input
      .getAttribute("aria-describedby")!
      .split(" ")
      .map((id) => fruitSetting().querySelector(`#${id}`)?.textContent?.trim());

    expect(label.textContent!.trim()).toBe("fruit");
    expect(descriptions).toContain("pickOne");
  });

  it("disables the select with the bound control", async () => {
    host.form.controls.fruit.disable();
    await settle();

    expect(fruitSetting().querySelector("bit-select")!.getAttribute("disabled")).not.toBeNull();
  });

  it("hides the setting while its overrides hide it", () => {
    expect(fixture.nativeElement.querySelector("#setting-hidden").classList).toContain("tw-hidden");
    expect(fruitSetting().classList).not.toContain("tw-hidden");
  });
});
