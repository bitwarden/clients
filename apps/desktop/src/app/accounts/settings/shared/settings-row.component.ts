import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  input,
} from "@angular/core";

import { TypographyModule } from "@bitwarden/components";

import { SettingDeclaration, settingsRowId } from "../definitions/setting-definition";

import { settingText } from "./setting-text";

/**
 * The card of `setting`, with its label and description on the left and the projected control on
 * the right. Content with `slot="label-end"` renders after the label. Reference `labelId()` and
 * `descriptionId()` to label or describe the control.
 */
@Component({
  selector: "app-settings-row",
  templateUrl: "settings-row.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TypographyModule],
  host: {
    class: "tw-block tw-rounded-xl tw-border tw-border-solid tw-border-border-base tw-p-4",
    "[id]": "rowId()",
  },
})
export class SettingsRowComponent {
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

  protected readonly text = settingText(this.setting);
  protected readonly descriptionText = computed(
    () => this.description() ?? this.text.description(),
  );
}
