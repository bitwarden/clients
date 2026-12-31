import { DatePipe } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  AbstractControl,
  ControlValueAccessor,
  FormControl,
  FormGroup,
  NG_VALIDATORS,
  NG_VALUE_ACCESSOR,
  ReactiveFormsModule,
  ValidationErrors,
  Validator,
} from "@angular/forms";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FormFieldModule } from "@bitwarden/components";

import {
  expirationFromPreset,
  fromLocalInputValue,
  SECRET_EXPIRATION_PRESET_DAYS,
  toLocalInputValue,
} from "./secret-expiration-date";

const NO_EXPIRATION = "none";
const CUSTOM_DATE = "custom";

/** "none", "custom", or a number of days from today. */
type ExpirationChoice = typeof NO_EXPIRATION | typeof CUSTOM_DATE | number;

/**
 * Lets the user pick when a secret expires: never, a number of days from today, or a
 * date of their own. Its value is a UTC date string, or null for "never".
 *
 * A date that was already saved on the secret is always accepted, even if it is in the
 * past, so an expired secret can still be opened and saved. Only a newly picked date
 * has to be in the future.
 */
@Component({
  selector: "sm-secret-expiration",
  templateUrl: "./secret-expiration.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, FormFieldModule, JslibModule, DatePipe],
  providers: [
    { provide: NG_VALUE_ACCESSOR, multi: true, useExisting: SecretExpirationComponent },
    { provide: NG_VALIDATORS, multi: true, useExisting: SecretExpirationComponent },
  ],
})
export class SecretExpirationComponent implements ControlValueAccessor, Validator {
  private readonly i18nService = inject(I18nService);

  /** Pass true once the surrounding form was submitted, so errors show up. */
  readonly touched = input(false);

  protected readonly noExpiration = NO_EXPIRATION;
  protected readonly customDate = CUSTOM_DATE;
  protected readonly presetDays = SECRET_EXPIRATION_PRESET_DAYS;
  protected readonly minCustomDate = toLocalInputValue(new Date().toISOString());

  /** The date saved on the secret when the dialog opened, exactly as the server sent it. */
  private readonly loadedDate = signal<string | null>(null);
  /** The same date as the text shown in the date input. */
  private readonly loadedInputValue = computed(() => toLocalInputValue(this.loadedDate()));

  private readonly choice = signal<ExpirationChoice>(NO_EXPIRATION);
  private readonly customInputValue = signal("");
  /** The date worked out for the chosen number of days, fixed at the moment it was chosen. */
  protected readonly presetDate = signal<string | null>(null);

  protected readonly form = new FormGroup({
    choice: new FormControl<ExpirationChoice>(NO_EXPIRATION, { nonNullable: true }),
    customDate: new FormControl("", {
      nonNullable: true,
      validators: [(control) => this.validateCustomDate(control)],
    }),
  });

  protected readonly showCustomDate = computed(() => this.choice() === CUSTOM_DATE);
  protected readonly loadedDateIsExpired = computed(() => {
    const loaded = this.loadedDate();
    return (
      loaded != null &&
      this.customInputValue() === this.loadedInputValue() &&
      new Date(loaded) <= new Date()
    );
  });

  /** Set by the surrounding form so this control can report its value and that it was used. */
  private readonly callbacks = {
    onChange: (_value: string | null): void => undefined,
    onTouched: (): void => undefined,
  };

  constructor() {
    this.form.controls.choice.valueChanges.pipe(takeUntilDestroyed()).subscribe((choice) => {
      this.choice.set(choice);
      this.presetDate.set(typeof choice === "number" ? expirationFromPreset(choice) : null);
      this.emit();
    });
    this.form.controls.customDate.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      this.customInputValue.set(value);
      this.emit();
    });

    effect(() => {
      if (this.touched()) {
        this.form.markAllAsTouched();
      }
    });
  }

  writeValue(value: string | null): void {
    const inputValue = toLocalInputValue(value);
    const hasDate = inputValue !== "";

    this.loadedDate.set(hasDate ? value : null);
    this.choice.set(hasDate ? CUSTOM_DATE : NO_EXPIRATION);
    this.customInputValue.set(inputValue);
    this.presetDate.set(null);
    this.form.setValue(
      { choice: hasDate ? CUSTOM_DATE : NO_EXPIRATION, customDate: inputValue },
      { emitEvent: false },
    );
  }

  registerOnChange(fn: (value: string | null) => void): void {
    this.callbacks.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.callbacks.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    if (isDisabled) {
      this.form.disable({ emitEvent: false });
    } else {
      this.form.enable({ emitEvent: false });
    }
  }

  validate(_control: AbstractControl): ValidationErrors | null {
    if (this.form.controls.choice.value !== CUSTOM_DATE) {
      return null;
    }
    return this.form.controls.customDate.errors;
  }

  private emit() {
    this.callbacks.onChange(this.currentValue());
    this.callbacks.onTouched();
  }

  private currentValue(): string | null {
    const { choice, customDate } = this.form.getRawValue();
    if (choice === NO_EXPIRATION) {
      return null;
    }
    if (choice === CUSTOM_DATE) {
      // An untouched date goes back exactly as it was loaded, so it does not count as a change.
      return customDate === this.loadedInputValue()
        ? this.loadedDate()
        : fromLocalInputValue(customDate);
    }
    return this.presetDate();
  }

  private validateCustomDate(control: AbstractControl<string>): ValidationErrors | null {
    const value = control.value;
    const date = fromLocalInputValue(value);
    if (date == null) {
      return { required: true };
    }
    // The date already saved on the secret is allowed to be in the past.
    if (value === this.loadedInputValue()) {
      return null;
    }
    if (new Date(date) > new Date()) {
      return null;
    }
    return { expirationInPast: { message: this.i18nService.t("expirationDateError") } };
  }
}
