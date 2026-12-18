import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  inject,
  input,
} from "@angular/core";
import { FormControl, ReactiveFormsModule } from "@angular/forms";

import { FormFieldModule, SwitchComponent } from "@bitwarden/components";

import { SettingDeclaration, settingElementId } from "../definitions/setting-definition";
import { SettingsStateService } from "../definitions/settings-state.service";

import { settingText } from "./setting-text";

/**
 * Renders `setting` as a card, with a switch bound to `control` and the setting's label and
 * description. Content with `slot="label-end"` renders after the label, a projected `bit-hint`
 * after the hint, and other projected content below the card. Hidden while the setting's binding
 * hides it.
 */
@Component({
  selector: "app-settings-switch",
  templateUrl: "settings-switch.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldModule, ReactiveFormsModule, SwitchComponent],
  host: {
    "[class.tw-block]": "visible()",
    "[class.tw-hidden]": "!visible()",
    "[id]": "elementId()",
  },
})
export class SettingsSwitchComponent {
  readonly setting = input.required<SettingDeclaration>();
  readonly control = input.required<FormControl<boolean>>();
  /** Hides the setting's description, e.g. when a `bit-hint` is projected in its place. */
  readonly hideDescription = input(false, { transform: booleanAttribute });

  private readonly settingsState = inject(SettingsStateService);

  protected readonly elementId = computed(() => settingElementId(this.setting().id));
  protected readonly visible = computed(() => this.settingsState.isVisible()(this.setting().id));
  protected readonly text = settingText(this.setting);
  protected readonly hintText = computed(() =>
    this.hideDescription() ? undefined : this.text.description(),
  );
}
