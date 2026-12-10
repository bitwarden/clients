import { ChangeDetectionStrategy, Component, booleanAttribute, input } from "@angular/core";

import { TypographyModule } from "@bitwarden/components";

/**
 * A setting row with its label and description on the left and the projected `bit-form-field` on
 * the right. The visible text is `aria-hidden`, so the projected field must carry the same label
 * and description as visually hidden `bit-label` and `bit-hint`.
 */
@Component({
  selector: "app-settings-select-row",
  templateUrl: "settings-select-row.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TypographyModule],
  host: { class: "tw-block tw-p-4" },
})
export class SettingsSelectRowComponent {
  readonly label = input.required<string>();
  readonly description = input.required<string>();
  /** Indents the text, for a row that refines the row above it. */
  readonly indent = input(false, { transform: booleanAttribute });
}
