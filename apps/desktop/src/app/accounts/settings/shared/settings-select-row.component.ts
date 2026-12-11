import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  inject,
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

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FormFieldModule, Option, SelectModule } from "@bitwarden/components";

import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsStateService } from "../definitions/settings-state.service";

import { SettingsRowComponent } from "./settings-row.component";

/**
 * The row of `setting`, with its label and description on the left and a select on the right.
 * Bind it with `formControlName`.
 */
@Component({
  selector: "app-settings-select-row",
  templateUrl: "settings-select-row.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldModule, ReactiveFormsModule, SelectModule, SettingsRowComponent],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: SettingsSelectRowComponent, multi: true }],
  host: {
    class: "tw-block",
    "(focusout)": "notifyOnTouched()()",
  },
})
export class SettingsSelectRowComponent<T> implements ControlValueAccessor {
  private readonly i18nService = inject(I18nService);
  private readonly settingsState = inject(SettingsStateService);

  readonly setting = input.required<SettingDeclaration>();
  readonly items = input.required<Option<T>[]>();
  /** Indents the text, for a row that refines the row above it. */
  readonly indent = input(false, { transform: booleanAttribute });

  private readonly text = computed(
    () => this.settingsState.text()(this.setting().id) ?? this.setting(),
  );
  protected readonly labelText = computed(() => this.i18nService.t(this.text().labelKey));
  protected readonly descriptionText = computed(() => {
    const key = this.text().descriptionKey;
    return key == null ? undefined : this.i18nService.t(key);
  });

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
