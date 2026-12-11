import { ChangeDetectionStrategy, Component, booleanAttribute, input, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  ControlValueAccessor,
  FormControl,
  NG_VALUE_ACCESSOR,
  ReactiveFormsModule,
} from "@angular/forms";

import { FormFieldModule, Option, SelectModule, TypographyModule } from "@bitwarden/components";

/**
 * A setting row with its label and description on the left and a select on the right. Bind it
 * with `formControlName`.
 */
@Component({
  selector: "app-settings-select-row",
  templateUrl: "settings-select-row.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldModule, ReactiveFormsModule, SelectModule, TypographyModule],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: SettingsSelectRowComponent, multi: true }],
  host: {
    class: "tw-block tw-p-4",
    "(focusout)": "notifyOnTouched()()",
  },
})
export class SettingsSelectRowComponent<T> implements ControlValueAccessor {
  readonly label = input.required<string>();
  readonly description = input.required<string>();
  readonly items = input.required<Option<T>[]>();
  /** Indents the text, for a row that refines the row above it. */
  readonly indent = input(false, { transform: booleanAttribute });

  protected readonly selectControl = new FormControl<T | null>(null);

  private readonly notifyOnChange = signal<(value: T | null) => void>(() => {});
  protected readonly notifyOnTouched = signal<() => void>(() => {});

  constructor() {
    this.selectControl.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((value) => this.notifyOnChange()(value));
  }

  writeValue(value: T | null): void {
    this.selectControl.setValue(value, { emitEvent: false });
  }

  registerOnChange(fn: (value: T | null) => void): void {
    this.notifyOnChange.set(fn);
  }

  registerOnTouched(fn: () => void): void {
    this.notifyOnTouched.set(fn);
  }

  setDisabledState(disabled: boolean): void {
    if (disabled) {
      this.selectControl.disable({ emitEvent: false });
    } else {
      this.selectControl.enable({ emitEvent: false });
    }
  }
}
