import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from "@angular/forms";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { FormControlModule } from "../form-control/form-control.module";
import { I18nMockService } from "../utils/i18n-mock.service";

import { SelectModule } from "./select.module";

describe("SelectCardComponent", () => {
  @Component({
    selector: "test-select-host",
    imports: [ReactiveFormsModule, FormControlModule, SelectModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
      <form [formGroup]="formObj">
        <bit-select-card>
          <bit-select formControlName="theme" [items]="items" />
          <bit-label>Theme</bit-label>
          <bit-hint>Choose how the app looks</bit-hint>
        </bit-select-card>
      </form>
    `,
  })
  class TestSelectHostComponent {
    readonly items = [
      { label: "Light", value: "light" },
      { label: "Dark", value: "dark" },
    ];
    readonly formObj = new FormGroup({
      theme: new FormControl<string | null>(null, Validators.required),
    });

    get control() {
      return this.formObj.controls.theme;
    }
  }

  let fixture: ComponentFixture<TestSelectHostComponent>;
  let host: TestSelectHostComponent;

  const query = <T extends Element>(selector: string): T =>
    fixture.nativeElement.querySelector(selector);
  const searchInput = () => query<HTMLInputElement>("bit-select input");

  async function render() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestSelectHostComponent],
      providers: [
        {
          provide: I18nService,
          useValue: new I18nMockService({
            required: "required",
            inputRequired: "Input is required.",
            selectPlaceholder: "-- Select --",
          }),
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TestSelectHostComponent);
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
    const hint = query("bit-hint");

    expect(searchInput().getAttribute("aria-describedby")).toContain(hint.id);
  });

  it("shows the error and describes the select's input with it when touched and invalid", async () => {
    host.control.markAsTouched();
    host.control.updateValueAndValidity();
    await render();

    const error = query("bit-error");
    expect(error.textContent).toContain("Input is required.");
    expect(searchInput().getAttribute("aria-describedby")).toContain(error.id);
  });

  it("shows the label as inactive when the control is disabled", async () => {
    host.control.disable();
    await render();

    expect(query("label").parentElement!.classList).toContain("tw-text-fg-inactive");
  });
});
