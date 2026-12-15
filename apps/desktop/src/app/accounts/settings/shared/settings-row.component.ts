import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  input,
  viewChild,
} from "@angular/core";

import { ControlCardComponent, FormFieldModule } from "@bitwarden/components";

import { SettingDeclaration, settingsRowId } from "../definitions/setting-definition";

import { settingText } from "./setting-text";

/**
 * The `bit-control-card` of `setting`, with its label and description and the projected control
 * at the end. Content with `slot="label-end"` renders after the label. Reference `labelId()`,
 * `descriptionId()` or `describedBy()` to label or describe the control.
 */
@Component({
  selector: "app-settings-row",
  templateUrl: "settings-row.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ControlCardComponent, FormFieldModule],
  host: {
    class: "tw-block",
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

  private readonly card = viewChild.required(ControlCardComponent);
  /** The label and description ids, for an action's `aria-describedby`. */
  readonly describedBy = computed(() => this.card().describedBy());

  protected readonly text = settingText(this.setting);
  protected readonly descriptionText = computed(
    () => this.description() ?? this.text.description(),
  );
}
