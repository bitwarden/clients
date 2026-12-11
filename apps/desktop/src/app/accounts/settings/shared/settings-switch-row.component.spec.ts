import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FormFieldModule } from "@bitwarden/components";

import { SettingsSwitchRowComponent } from "./settings-switch-row.component";

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldModule, ReactiveFormsModule, SettingsSwitchRowComponent],
  template: `
    <form [formGroup]="form">
      <app-settings-switch-row
        id="plain"
        formControlName="enabled"
        label="Plain label"
        hint="Plain hint"
        (changed)="onChanged($event)"
      />
      <app-settings-switch-row id="projected" formControlName="other">
        <span slot="label">Projected label</span>
        <bit-hint>Projected hint</bit-hint>
      </app-settings-switch-row>
    </form>
  `,
})
class TestHostComponent {
  readonly form = new FormBuilder().nonNullable.group({ enabled: false, other: false });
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
      providers: [{ provide: I18nService, useValue: i18nService }],
    }).compileComponents();

    fixture = TestBed.createComponent(TestHostComponent);
    host = fixture.componentInstance;
  });

  const query = <T extends Element>(selector: string): T =>
    fixture.nativeElement.querySelector(selector);
  const switchInput = () => query<HTMLInputElement>("#plain input[role='switch']");
  const stateText = () => query("#plain [data-testid='settings-switch-state']").textContent!.trim();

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

  it.each([
    ["plain", "Plain label", "Plain hint"],
    ["projected", "Projected label", "Projected hint"],
  ])("renders the %s label and hint", (row, label, hint) => {
    fixture.detectChanges();

    expect(query(`#${row} bit-label`).textContent).toContain(label);
    expect(query(`#${row} bit-hint`).textContent).toContain(hint);
  });
});
