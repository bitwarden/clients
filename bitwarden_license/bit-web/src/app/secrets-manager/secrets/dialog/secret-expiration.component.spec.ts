import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormControl, ReactiveFormsModule } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { toLocalInputValue } from "./secret-expiration-date";
import { SecretExpirationComponent } from "./secret-expiration.component";

@Component({
  template: `<sm-secret-expiration [formControl]="control" [touched]="control.touched" />`,
  imports: [ReactiveFormsModule, SecretExpirationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class HostComponent {
  readonly control = new FormControl<string | null>(null);
}

describe("SecretExpirationComponent", () => {
  // 3:30 in the afternoon, local time, on 15 January 2027.
  const NOW = new Date(2027, 0, 15, 15, 30, 0, 0);
  const FUTURE = new Date(2027, 5, 1, 16, 45, 12, 345).toISOString();
  const PAST = new Date(2026, 5, 1, 16, 45, 12, 345).toISOString();

  let fixture: ComponentFixture<HostComponent>;
  let control: FormControl<string | null>;

  function setup(initial: string | null = null) {
    fixture = TestBed.createComponent(HostComponent);
    control = fixture.componentInstance.control;
    control.setValue(initial);
    fixture.detectChanges();
  }

  function element<T extends HTMLElement>(testId: string): T | null {
    return (
      (fixture.debugElement.query(By.css(`[data-testid="${testId}"]`))?.nativeElement as T) ?? null
    );
  }

  function choose(label: string) {
    const select = element<HTMLSelectElement>("secret-expiration-choice")!;
    const option = Array.from(select.options).find((o) => o.textContent?.trim() === label);
    if (option == null) {
      throw new Error(`No option labelled ${label}`);
    }
    select.value = option.value;
    select.dispatchEvent(new Event("change"));
    fixture.detectChanges();
  }

  function typeCustomDate(value: string) {
    const input = element<HTMLInputElement>("secret-expiration-custom-date")!;
    input.value = value;
    input.dispatchEvent(new Event("input"));
    fixture.detectChanges();
  }

  beforeEach(async () => {
    jest.useFakeTimers({ doNotFake: ["queueMicrotask", "nextTick"] }).setSystemTime(NOW);

    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string, p1?: string | number) =>
      p1 == null ? key : `${key}:${p1}`,
    );

    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: I18nService, useValue: i18nService }],
    }).compileComponents();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("starts on no expiration with a valid, empty value", () => {
    setup();

    expect(
      element<HTMLSelectElement>("secret-expiration-choice")!.selectedOptions[0].text,
    ).toContain("never");
    expect(element("secret-expiration-custom-date")).toBeNull();
    expect(control.value).toBeNull();
    expect(control.valid).toBe(true);
  });

  it("lists the 30, 60, 90, 180 and 365 day choices", () => {
    setup();

    const labels = Array.from(element<HTMLSelectElement>("secret-expiration-choice")!.options).map(
      (o) => o.textContent?.trim(),
    );
    expect(labels).toEqual([
      "never",
      "days:30",
      "days:60",
      "days:90",
      "days:180",
      "days:365",
      "custom",
    ]);
  });

  it.each([30, 60, 90, 180, 365])(
    "sets a UTC date %i days from today when that choice is picked",
    (days) => {
      setup();

      choose(`days:${days}`);

      const expected = new Date(NOW);
      expected.setDate(expected.getDate() + days);
      expect(control.value).toBe(expected.toISOString());
      expect(control.valid).toBe(true);
      expect(element("secret-expiration-preset-date")).not.toBeNull();
    },
  );

  it("sends a custom date as UTC", () => {
    setup();

    choose("custom");
    typeCustomDate("2027-03-01T15:05");

    expect(control.value).toBe(new Date(2027, 2, 1, 15, 5).toISOString());
    expect(control.valid).toBe(true);
  });

  it("is not valid while the custom date is empty", () => {
    setup();

    choose("custom");

    expect(control.value).toBeNull();
    expect(control.invalid).toBe(true);
  });

  it("blocks a custom date in the past with a message", () => {
    setup();

    choose("custom");
    typeCustomDate("2027-01-15T15:29");

    expect(control.invalid).toBe(true);
    expect(control.errors).toEqual({ expirationInPast: { message: "expirationDateError" } });
  });

  it("loads a saved date as a custom date in local 24-hour time", () => {
    setup(FUTURE);

    expect(element<HTMLInputElement>("secret-expiration-custom-date")!.value).toBe(
      "2027-06-01T16:45",
    );
    expect(control.value).toBe(FUTURE);
    expect(control.valid).toBe(true);
  });

  it("opens an expired secret with a valid form and marks it as expired", () => {
    setup(PAST);

    expect(element<HTMLInputElement>("secret-expiration-custom-date")!.value).toBe(
      toLocalInputValue(PAST),
    );
    expect(control.valid).toBe(true);
    expect(control.value).toBe(PAST);
    expect(element("secret-expiration-expired")).not.toBeNull();
  });

  it("blocks moving an expired secret to a different past date", () => {
    setup(PAST);

    typeCustomDate("2026-07-01T10:00");

    expect(control.invalid).toBe(true);
  });

  it("gives back the saved date untouched when the user returns to it", () => {
    setup(FUTURE);

    choose("days:30");
    expect(control.value).not.toBe(FUTURE);
    choose("custom");

    // Seconds are not shown in the input, so the exact saved text must come back.
    expect(control.value).toBe(FUTURE);
  });

  it("clears the date when no expiration is picked", () => {
    setup(FUTURE);

    choose("never");

    expect(control.value).toBeNull();
    expect(control.valid).toBe(true);
    expect(element("secret-expiration-custom-date")).toBeNull();
  });

  it("cannot be changed when disabled", () => {
    setup(FUTURE);

    control.disable();
    fixture.detectChanges();

    expect(element<HTMLSelectElement>("secret-expiration-choice")!.disabled).toBe(true);
    expect(element<HTMLInputElement>("secret-expiration-custom-date")!.disabled).toBe(true);
  });
});
