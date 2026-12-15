import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  input,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  ControlValueAccessor,
  FormControl,
  NG_VALUE_ACCESSOR,
  ReactiveFormsModule,
} from "@angular/forms";

import { FormFieldModule, Option, SelectModule } from "@bitwarden/components";

import { SettingDeclaration, settingsRowId } from "../definitions/setting-definition";

import { settingText } from "./setting-text";
import { SettingsSelectCardComponent } from "./settings-select-card.component";

/**
 * The card of `setting`, with its label and description and a select that they label and describe.
 * Bind it with `formControlName`.
 */
@Component({
  selector: "app-settings-select-row",
  templateUrl: "settings-select-row.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldModule, ReactiveFormsModule, SelectModule, SettingsSelectCardComponent],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: SettingsSelectRowComponent, multi: true }],
  host: {
    class: "tw-block",
    "[class]": "indent() ? '[&_bit-control-card]:tw-ps-8' : ''",
    "[id]": "rowId()",
    "(focusout)": "notifyOnTouched()()",
  },
})
export class SettingsSelectRowComponent<T> implements ControlValueAccessor {
  readonly setting = input.required<SettingDeclaration>();
  readonly items = input.required<Option<T>[]>();
  /** Indents the text, for a row that refines the row above it. */
  readonly indent = input(false, { transform: booleanAttribute });

  protected readonly rowId = computed(() => settingsRowId(this.setting().id));
  protected readonly text = settingText(this.setting);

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
