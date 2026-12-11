import { ChangeDetectionStrategy, Component, input, output, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  ControlValueAccessor,
  FormControl,
  NG_VALUE_ACCESSOR,
  ReactiveFormsModule,
} from "@angular/forms";

import { FormFieldModule, SwitchComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/**
 * A setting row with a switch, its On/Off text, a label and a hint. Bind it with
 * `formControlName`. Pass plain text through `label` and `hint`; for richer content, project an
 * element with `slot="label"` and/or a `bit-hint`. Other projected content renders below the
 * switch.
 */
@Component({
  selector: "app-settings-switch-row",
  templateUrl: "settings-switch-row.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldModule, I18nPipe, ReactiveFormsModule, SwitchComponent],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: SettingsSwitchRowComponent, multi: true }],
  host: {
    class: "tw-block tw-p-4",
    "(focusout)": "notifyOnTouched()()",
  },
})
export class SettingsSwitchRowComponent implements ControlValueAccessor {
  readonly label = input<string>();
  readonly hint = input<string>();
  /** Emits the new value when the user toggles the switch, after the bound control is updated. */
  readonly changed = output<boolean>();

  protected readonly switchControl = new FormControl(false, { nonNullable: true });
  protected readonly on = signal(false);

  private readonly notifyOnChange = signal<(value: boolean) => void>(() => {});
  protected readonly notifyOnTouched = signal<() => void>(() => {});

  constructor() {
    this.switchControl.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      this.on.set(value);
      this.notifyOnChange()(value);
      this.changed.emit(value);
    });
  }

  writeValue(value: boolean): void {
    this.switchControl.setValue(value, { emitEvent: false });
    this.on.set(value);
  }

  registerOnChange(fn: (value: boolean) => void): void {
    this.notifyOnChange.set(fn);
  }

  registerOnTouched(fn: () => void): void {
    this.notifyOnTouched.set(fn);
  }

  setDisabledState(disabled: boolean): void {
    if (disabled) {
      this.switchControl.disable({ emitEvent: false });
    } else {
      this.switchControl.enable({ emitEvent: false });
    }
  }
}
