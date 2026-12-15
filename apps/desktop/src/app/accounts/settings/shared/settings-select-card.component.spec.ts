import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from "@angular/forms";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FormFieldModule, SelectModule } from "@bitwarden/components";

import { SettingsSelectCardComponent } from "./settings-select-card.component";

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, FormFieldModule, SelectModule, SettingsSelectCardComponent],
  template: `
    <form [formGroup]="form">
      <app-settings-select-card>
        <bit-select formControlName="theme" [items]="items" />
        <bit-label>Theme</bit-label>
        <bit-hint>Choose how the app looks</bit-hint>
      </app-settings-select-card>
    </form>
  `,
})
class TestHostComponent {
  readonly items = [
    { label: "Light", value: "light" },
    { label: "Dark", value: "dark" },
  ];
  readonly form = new FormGroup({
    theme: new FormControl<string | null>(null, Validators.required),
  });
}

describe("SettingsSelectCardComponent", () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let host: TestHostComponent;

  const query = <T extends Element>(selector: string): T =>
    fixture.nativeElement.querySelector(selector);
  const searchInput = () => query<HTMLInputElement>("bit-select input");
  const describedByText = () =>
    searchInput()
      .getAttribute("aria-describedby")!
      .split(" ")
      .map((id) => fixture.nativeElement.querySelector(`#${id}`).textContent.trim());

  async function render() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [{ provide: I18nService, useValue: i18nService }],
    }).compileComponents();

    fixture = TestBed.createComponent(TestHostComponent);
    host = fixture.componentInstance;
    await render();
  });

  it("labels the select's input with the card's label", () => {
    const labels = fixture.nativeElement.querySelectorAll("label");

    expect(labels).toHaveLength(1);
    expect(labels[0].htmlFor).toBe(searchInput().id);
    expect(labels[0].textContent).toContain("Theme");
  });

  it("frames the select in a field", () => {
    expect(query("bit-select").closest("[bitFieldContainer]")).not.toBeNull();
  });

  it("describes the select's input with the hint", () => {
    expect(describedByText()).toEqual(["Choose how the app looks"]);
  });

  it("shows the error and describes the select's input with it when touched and invalid", async () => {
    host.form.controls.theme.markAsTouched();
    host.form.controls.theme.updateValueAndValidity();
    await render();

    expect(query("bit-error").textContent).toContain("inputRequired");
    expect(describedByText()).toEqual([
      expect.stringContaining("inputRequired"),
      "Choose how the app looks",
    ]);
  });

  it("shows the label as inactive when the control is disabled", async () => {
    host.form.controls.theme.disable();
    await render();

    expect(query("label").parentElement!.classList).toContain("tw-text-fg-inactive");
  });
});
