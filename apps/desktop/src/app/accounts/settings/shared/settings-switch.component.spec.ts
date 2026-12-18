import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FormFieldModule } from "@bitwarden/components";

import { SettingDeclaration } from "../definitions/setting-definition";
import { SETTINGS_STATE_PAGES, SettingsStateService } from "../definitions/settings-state.service";

import { SettingsSwitchComponent } from "./settings-switch.component";

const SETTINGS = {
  declared: { id: "declared", labelKey: "declaredLabel", descriptionKey: "declaredDesc" },
  overridden: { id: "overridden", labelKey: "overriddenLabel", descriptionKey: "overriddenDesc" },
  projected: { id: "projected", labelKey: "projectedLabel", descriptionKey: "projectedDesc" },
  hidden: { id: "hidden", labelKey: "hiddenLabel" },
} satisfies Record<string, SettingDeclaration>;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldModule, ReactiveFormsModule, SettingsSwitchComponent],
  template: `
    <app-settings-switch [setting]="settings.declared" [control]="form.controls.enabled" />
    <app-settings-switch [setting]="settings.overridden" [control]="form.controls.overridden" />
    <app-settings-switch
      [setting]="settings.projected"
      hideDescription
      [control]="form.controls.projected"
    >
      <span slot="label-end">Projected label end</span>
      <bit-hint>Projected hint</bit-hint>
    </app-settings-switch>
    <app-settings-switch [setting]="settings.hidden" [control]="form.controls.hidden" />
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

describe("SettingsSwitchComponent", () => {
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
                  setup: () => ({
                    overridden: {
                      labelKey: signal("stateLabel"),
                      descriptionKey: signal("stateDesc"),
                    },
                    hidden: { visible: signal(false) },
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
    fixture.detectChanges();
  });

  const query = <T extends Element>(selector: string): T =>
    fixture.nativeElement.querySelector(selector);
  const switchInput = () => query<HTMLInputElement>("#setting-declared input[role='switch']");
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

  it("gives the element its setting's id and shows the declared label and description", () => {
    expect(query("#setting-declared bit-label").textContent!.trim()).toBe("declaredLabel");
    expect(texts("#setting-declared bit-hint")).toEqual(["declaredDesc"]);
  });

  it("shows the label and description that the setting's overrides supply", () => {
    expect(query("#setting-overridden bit-label").textContent!.trim()).toBe("stateLabel");
    expect(texts("#setting-overridden bit-hint")).toEqual(["stateDesc"]);
  });

  it("shows content after the label, and only the projected hint when the description is hidden", () => {
    expect(query("#setting-projected bit-label").textContent).toContain("projectedLabel");
    expect(query("#setting-projected bit-label").textContent).toContain("Projected label end");
    expect(texts("#setting-projected bit-hint")).toEqual(["Projected hint"]);
  });

  it("hides the setting while its overrides hide it", () => {
    expect(query("#setting-hidden").classList).toContain("tw-hidden");
    expect(query("#setting-declared").classList).not.toContain("tw-hidden");
  });
});
