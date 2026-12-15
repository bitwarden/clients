import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FormFieldModule } from "@bitwarden/components";

import { SettingDeclaration } from "../definitions/setting-definition";
import { SETTINGS_SECTIONS, SettingsStateService } from "../definitions/settings-state.service";

import { SettingsSwitchRowComponent } from "./settings-switch-row.component";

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
  readonly settings = {
    declared: { id: "declared", labelKey: "declaredLabel", descriptionKey: "declaredDesc" },
    overridden: { id: "overridden", labelKey: "overriddenLabel", descriptionKey: "overriddenDesc" },
    projected: { id: "projected", labelKey: "projectedLabel", descriptionKey: "projectedDesc" },
    hidden: { id: "hidden", labelKey: "hiddenLabel" },
  } satisfies Record<string, SettingDeclaration>;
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
              settings: [
                { id: "declared", labelKey: "declaredLabel", descriptionKey: "declaredDesc" },
                {
                  id: "projected",
                  labelKey: "projectedLabel",
                  descriptionKey: "projectedDesc",
                },
                {
                  id: "hidden",
                  labelKey: "hiddenLabel",
                  setup: () => ({ visible: signal(false) }),
                },
                {
                  id: "overridden",
                  labelKey: "overriddenLabel",
                  setup: () => ({
                    labelKey: signal("stateLabel"),
                    descriptionKey: signal("stateDesc"),
                  }),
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
  });

  const query = <T extends Element>(selector: string): T =>
    fixture.nativeElement.querySelector(selector);
  const switchInput = () => query<HTMLInputElement>("#settings-row-declared input[role='switch']");
  const texts = (selector: string) =>
    Array.from(fixture.nativeElement.querySelectorAll(selector), (el: Element) =>
      el.textContent!.trim(),
    );

  it.each([true, false])("shows a bound value of %s on the switch", (value) => {
    fixture.detectChanges();

    host.form.controls.enabled.setValue(value);
    fixture.detectChanges();

    expect(switchInput().checked).toBe(value);
  });

  it("updates the bound control once when the user toggles the switch", () => {
    fixture.detectChanges();
    const changes: boolean[] = [];
    host.form.controls.enabled.valueChanges.subscribe((value) => changes.push(value));

    switchInput().click();
    fixture.detectChanges();

    expect(changes).toEqual([true]);
    expect(switchInput().checked).toBe(true);
  });

  it("disables the switch with the bound control", () => {
    fixture.detectChanges();

    host.form.controls.enabled.disable();
    fixture.detectChanges();

    expect(switchInput().getAttribute("aria-disabled")).toBe("true");
  });

  it("gives the row its setting's id and shows the declared label and description", () => {
    fixture.detectChanges();

    expect(query("#settings-row-declared bit-label").textContent!.trim()).toBe("declaredLabel");
    expect(texts("#settings-row-declared bit-hint")).toEqual(["declaredDesc"]);
  });

  it("shows the label and description that the setting's binding supplies", () => {
    fixture.detectChanges();

    expect(query("#settings-row-overridden bit-label").textContent!.trim()).toBe("stateLabel");
    expect(texts("#settings-row-overridden bit-hint")).toEqual(["stateDesc"]);
  });

  it("shows content after the label, and only the projected hint when the description is hidden", () => {
    fixture.detectChanges();

    expect(query("#settings-row-projected bit-label").textContent).toContain("projectedLabel");
    expect(query("#settings-row-projected bit-label").textContent).toContain("Projected label end");
    expect(texts("#settings-row-projected bit-hint")).toEqual(["Projected hint"]);
  });

  it("hides the row while the setting's binding hides it", () => {
    fixture.detectChanges();

    expect(query("#settings-row-hidden").classList).toContain("tw-hidden");
    expect(query("#settings-row-declared").classList).not.toContain("tw-hidden");
  });
});
