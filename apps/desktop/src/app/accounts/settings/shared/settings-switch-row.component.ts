import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  ControlValueAccessor,
  FormControl,
  NG_VALUE_ACCESSOR,
  ReactiveFormsModule,
} from "@angular/forms";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FormFieldModule, SwitchComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SettingDeclaration, settingsRowId } from "../definitions/setting-definition";
import { SettingsStateService } from "../definitions/settings-state.service";

/**
 * The row of `setting`, with a switch, its On/Off text, and the setting's label and description.
 * Bind it with `formControlName`. Content with `slot="label-end"` renders after the label, a
 * projected `bit-hint` after the hint, and other projected content below the switch.
 */
@Component({
  selector: "app-settings-switch-row",
  templateUrl: "settings-switch-row.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldModule, I18nPipe, ReactiveFormsModule, SwitchComponent],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: SettingsSwitchRowComponent, multi: true }],
  host: {
    class: "tw-block tw-p-4",
    "[id]": "rowId()",
    "(focusout)": "notifyOnTouched()()",
  },
})
export class SettingsSwitchRowComponent implements ControlValueAccessor {
  private readonly i18nService = inject(I18nService);
  private readonly settingsState = inject(SettingsStateService);

  readonly setting = input.required<SettingDeclaration>();
  /**
   * Replaces the setting's description shown as the hint. `null` shows none, e.g. when the row
   * projects its own `bit-hint`.
   */
  readonly hint = input<string | null>();
  /** Emits the new value when the user toggles the switch, after the bound control is updated. */
  readonly changed = output<boolean>();

  protected readonly rowId = computed(() => settingsRowId(this.setting().id));
  private readonly text = computed(
    () => this.settingsState.text()(this.setting().id) ?? this.setting(),
  );
  protected readonly labelText = computed(() => this.i18nService.t(this.text().labelKey));
  protected readonly hintText = computed(() => {
    const hint = this.hint();
    if (hint !== undefined) {
      return hint;
    }
    const key = this.text().descriptionKey;
    return key == null ? null : this.i18nService.t(key);
  });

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
