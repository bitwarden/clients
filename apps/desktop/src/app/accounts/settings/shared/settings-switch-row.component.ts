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

import { SettingDeclaration, settingsRowId } from "../definitions/setting-definition";
import { SettingsStateService } from "../definitions/settings-state.service";

import { settingText } from "./setting-text";

/**
 * The card of `setting`, with a switch bound to `control` and the setting's label and description.
 * Content with `slot="label-end"` renders after the label, a projected `bit-hint` after the hint,
 * and other projected content below the card. Hidden while the setting's binding hides it.
 */
@Component({
  selector: "app-settings-switch-row",
  templateUrl: "settings-switch-row.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldModule, ReactiveFormsModule, SwitchComponent],
  host: {
    "[class.tw-block]": "visible()",
    "[class.tw-hidden]": "!visible()",
    "[id]": "rowId()",
  },
})
export class SettingsSwitchRowComponent {
  readonly setting = input.required<SettingDeclaration>();
  readonly control = input.required<FormControl<boolean>>();
  /** Hides the setting's description, e.g. when the row projects its own `bit-hint`. */
  readonly hideDescription = input(false, { transform: booleanAttribute });

  private readonly settingsState = inject(SettingsStateService);

  protected readonly rowId = computed(() => settingsRowId(this.setting().id));
  protected readonly visible = computed(() => this.settingsState.isVisible()(this.setting().id));
  protected readonly text = settingText(this.setting);
  protected readonly hintText = computed(() =>
    this.hideDescription() ? undefined : this.text.description(),
  );
}
