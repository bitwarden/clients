import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FormFieldModule } from "@bitwarden/components";

import { SettingDeclaration } from "../definitions/setting-definition";
import {
  SETTINGS_SEARCH_SECTIONS,
  SettingsStateService,
} from "../definitions/settings-state.service";

import { SettingsSwitchRowComponent } from "./settings-switch-row.component";

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldModule, ReactiveFormsModule, SettingsSwitchRowComponent],
  template: `
    <form [formGroup]="form">
      <app-settings-switch-row
        [setting]="settings.declared"
        formControlName="enabled"
        (changed)="onChanged($event)"
      />
      <app-settings-switch-row [setting]="settings.overridden" formControlName="overridden" />
      <app-settings-switch-row
        [setting]="settings.projected"
        [hint]="null"
        formControlName="projected"
      >
        <span slot="label-end">Projected label end</span>
        <bit-hint>Projected hint</bit-hint>
      </app-settings-switch-row>
    </form>
  `,
})
class TestHostComponent {
  readonly settings = {
    declared: { id: "declared", labelKey: "declaredLabel", descriptionKey: "declaredDesc" },
    overridden: { id: "overridden", labelKey: "overriddenLabel", descriptionKey: "overriddenDesc" },
    projected: { id: "projected", labelKey: "projectedLabel", descriptionKey: "projectedDesc" },
  } satisfies Record<string, SettingDeclaration>;
  readonly form = new FormBuilder().nonNullable.group({
    enabled: false,
    overridden: false,
    projected: false,
  });
  /** Each `changed` emission, with the bound control's value at that moment. */
  readonly changes: { emitted: boolean; control: boolean }[] = [];

  onChanged(value: boolean) {
    this.changes.push({ emitted: value, control: this.form.controls.enabled.value });
  }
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
          provide: SETTINGS_SEARCH_SECTIONS,
          useValue: [
            {
              entries: [{ id: "overridden", page: "general", labelKey: "overriddenLabel" }],
              setup: () => ({
                overridden: {
                  labelKey: signal("stateLabel"),
                  descriptionKey: signal("stateDesc"),
                },
              }),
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
  const stateText = () =>
    query("#settings-row-declared [data-testid='settings-switch-state']").textContent!.trim();
  const texts = (selector: string) =>
    Array.from(fixture.nativeElement.querySelectorAll(selector), (el: Element) =>
      el.textContent!.trim(),
    );

  it.each([
    [true, "turnedOn"],
    [false, "turnedOff"],
  ])("shows a bound value of %s on the switch and as %s text", (value, text) => {
    host.form.controls.enabled.setValue(value);
    fixture.detectChanges();

    expect(switchInput().checked).toBe(value);
    expect(stateText()).toBe(text);
  });

  it("follows a programmatic write to the bound control without emitting changed", () => {
    fixture.detectChanges();

    host.form.controls.enabled.setValue(true);
    fixture.detectChanges();

    expect(switchInput().checked).toBe(true);
    expect(stateText()).toBe("turnedOn");
    expect(host.changes).toEqual([]);
  });

  it("updates the bound control, then emits changed once, when the user toggles the switch", () => {
    fixture.detectChanges();

    switchInput().click();
    fixture.detectChanges();

    expect(host.form.controls.enabled.value).toBe(true);
    expect(host.changes).toEqual([{ emitted: true, control: true }]);
    expect(stateText()).toBe("turnedOn");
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

  it("shows content after the label, and only the projected hint when the hint is null", () => {
    fixture.detectChanges();

    expect(query("#settings-row-projected bit-label").textContent).toContain("projectedLabel");
    expect(query("#settings-row-projected bit-label").textContent).toContain("Projected label end");
    expect(texts("#settings-row-projected bit-hint")).toEqual(["Projected hint"]);
  });
});
