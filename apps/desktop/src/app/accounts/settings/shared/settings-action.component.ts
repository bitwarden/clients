import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  viewChild,
} from "@angular/core";

import { ControlCardComponent, FormFieldModule } from "@bitwarden/components";

import { SettingDeclaration, settingElementId } from "../definitions/setting-definition";
import { SettingsStateService } from "../definitions/settings-state.service";

import { settingText } from "./setting-text";

/**
 * Renders `setting` as a card, with its label and description and the projected action, such as
 * a button. Content with `slot="label-end"` renders after the label. Describe the action with
 * `describedBy()`. Hidden while its overrides hide it.
 */
@Component({
  selector: "app-settings-action",
  templateUrl: "settings-action.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ControlCardComponent, FormFieldModule],
  host: {
    "[class.tw-block]": "visible()",
    "[class.tw-hidden]": "!visible()",
    "[id]": "elementId()",
  },
})
export class SettingsActionComponent {
  readonly setting = input.required<SettingDeclaration>();
  /** Replaces the setting's description, for text that depends on state. */
  readonly description = input<string>();

  private readonly settingsState = inject(SettingsStateService);
  private readonly card = viewChild.required(ControlCardComponent);

  protected readonly elementId = computed(() => settingElementId(this.setting().id));
  protected readonly visible = computed(() => this.settingsState.isVisible()(this.setting().id));
  protected readonly text = settingText(this.setting);
  protected readonly descriptionText = computed(
    () => this.description() ?? this.text.description(),
  );

  /** The ids of the label and description, for the action's `aria-describedby`. */
  readonly describedBy = computed(() => this.card().describedBy());
}
