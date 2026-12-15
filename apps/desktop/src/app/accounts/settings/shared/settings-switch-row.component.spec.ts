import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FormFieldModule } from "@bitwarden/components";

import { SettingDeclaration } from "../definitions/setting-definition";
import { SETTINGS_SECTIONS, SettingsStateService } from "../definitions/settings-state.service";

import { SettingsSwitchRowComponent } from "./settings-switch-row.component";

const SETTINGS = {
  declared: { id: "declared", labelKey: "declaredLabel", descriptionKey: "declaredDesc" },
  overridden: {
    id: "overridden",
    labelKey: "overriddenLabel",
    descriptionKey: "overriddenDesc",
    setup: () => ({ labelKey: signal("stateLabel"), descriptionKey: signal("stateDesc") }),
  },
  projected: { id: "projected", labelKey: "projectedLabel", descriptionKey: "projectedDesc" },
  hidden: { id: "hidden", labelKey: "hiddenLabel", setup: () => ({ visible: signal(false) }) },
} satisfies Record<string, SettingDeclaration>;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldModule, ReactiveFormsModule, SettingsSwitchRowComponent],
  template: `
    <app-settings-switch-row [setting]="settings.declared" [control]="form.controls.enabled" />
    <app-settings-switch-row [setting]="settings.overridden" [control]="form.controls.overridden" />
    <app-settings-switch-row
      [setting]="settings.projected"
      hideDescription
      [control]="form.controls.projected"
    >
      <span slot="label-end">Projected label end</span>
      <bit-hint>Projected hint</bit-hint>
    </app-settings-switch-row>
    <app-settings-switch-row [setting]="settings.hidden" [control]="form.controls.hidden" />
  `,
})
class TestHostComponent {
  readonly settings = SETTINGS;
  readonly form = new FormBuilder().nonNullable.group({
    enabled: false,
    overridden: false,
    projected: false,
    hidden: false,
  });
}

describe("SettingsSwitchRowComponent", () => {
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
    fixture.detectChanges();
  });

  const query = <T extends Element>(selector: string): T =>
    fixture.nativeElement.querySelector(selector);
  const switchInput = () => query<HTMLInputElement>("#settings-row-declared input[role='switch']");
  const texts = (selector: string) =>
    Array.from(fixture.nativeElement.querySelectorAll(selector), (el: Element) =>
      el.textContent!.trim(),
    );

  it("shows the bound control's value on the switch", () => {
    host.form.controls.enabled.setValue(true);
    fixture.detectChanges();

    expect(switchInput().checked).toBe(true);
  });

  it("updates the bound control once when the user toggles the switch", () => {
    const changes: boolean[] = [];
    host.form.controls.enabled.valueChanges.subscribe((value) => changes.push(value));

    switchInput().click();
    fixture.detectChanges();

    expect(changes).toEqual([true]);
    expect(switchInput().checked).toBe(true);
  });

  it("disables the switch with the bound control", () => {
    host.form.controls.enabled.disable();
    fixture.detectChanges();

    expect(switchInput().getAttribute("aria-disabled")).toBe("true");
  });

  it("gives the row its setting's id and shows the declared label and description", () => {
    expect(query("#settings-row-declared bit-label").textContent!.trim()).toBe("declaredLabel");
    expect(texts("#settings-row-declared bit-hint")).toEqual(["declaredDesc"]);
  });

  it("shows the label and description that the setting's binding supplies", () => {
    expect(query("#settings-row-overridden bit-label").textContent!.trim()).toBe("stateLabel");
    expect(texts("#settings-row-overridden bit-hint")).toEqual(["stateDesc"]);
  });

  it("shows content after the label, and only the projected hint when the description is hidden", () => {
    expect(query("#settings-row-projected bit-label").textContent).toContain("projectedLabel");
    expect(query("#settings-row-projected bit-label").textContent).toContain("Projected label end");
    expect(texts("#settings-row-projected bit-hint")).toEqual(["Projected hint"]);
  });

  it("hides the row while the setting's binding hides it", () => {
    expect(query("#settings-row-hidden").classList).toContain("tw-hidden");
    expect(query("#settings-row-declared").classList).not.toContain("tw-hidden");
  });
});
