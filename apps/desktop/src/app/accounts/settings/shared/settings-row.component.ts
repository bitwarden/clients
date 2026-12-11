import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  inject,
  input,
} from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { TypographyModule } from "@bitwarden/components";

import { SettingDeclaration, settingsRowId } from "../definitions/setting-definition";
import { SettingsStateService } from "../definitions/settings-state.service";

/**
 * The row of `setting`, with its label and description on the left and the projected control on
 * the right. Content with `slot="label-end"` renders after the label. Reference `labelId()` and
 * `descriptionId()` to label or describe the control.
 */
@Component({
  selector: "app-settings-row",
  templateUrl: "settings-row.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TypographyModule],
  host: {
    class: "tw-block tw-p-4",
    "[id]": "rowId()",
  },
})
export class SettingsRowComponent {
  private readonly i18nService = inject(I18nService);
  private readonly settingsState = inject(SettingsStateService);

  readonly setting = input.required<SettingDeclaration>();
  /** Replaces the declared description, for text that depends on state. */
  readonly description = input<string>();
  /** Indents the text, for a row that refines the row above it. */
  readonly indent = input(false, { transform: booleanAttribute });
  /** Hides the text from assistive technology, for a control that carries the same text. */
  readonly decorative = input(false, { transform: booleanAttribute });

  protected readonly rowId = computed(() => settingsRowId(this.setting().id));
  readonly labelId = computed(() => `${this.rowId()}-label`);
  readonly descriptionId = computed(() => `${this.rowId()}-description`);

  private readonly text = computed(
    () => this.settingsState.text()(this.setting().id) ?? this.setting(),
  );
  protected readonly labelText = computed(() => this.i18nService.t(this.text().labelKey));
  protected readonly descriptionText = computed(() => {
    const key = this.text().descriptionKey;
    return this.description() ?? (key == null ? undefined : this.i18nService.t(key));
  });
}
