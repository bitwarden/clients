import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  inject,
  input,
} from "@angular/core";
import { FormControl, ReactiveFormsModule } from "@angular/forms";

import { FormFieldModule, Option, SelectModule } from "@bitwarden/components";

import { SettingDeclaration, settingElementId } from "../definitions/setting-definition";
import { SettingsStateService } from "../definitions/settings-state.service";

import { settingText } from "./setting-text";
import { SettingsSelectCardComponent } from "./settings-select-card.component";

/**
 * Renders `setting` as a card, with its label and description and a select, bound to `control`,
 * that they label and describe. Hidden while the setting's binding hides it.
 */
@Component({
  selector: "app-settings-select",
  templateUrl: "settings-select.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldModule, ReactiveFormsModule, SelectModule, SettingsSelectCardComponent],
  host: {
    "[class]": "indent() ? '[&_bit-control-card]:tw-ps-8' : ''",
    "[class.tw-block]": "visible()",
    "[class.tw-hidden]": "!visible()",
    "[id]": "elementId()",
  },
})
export class SettingsSelectComponent<T> {
  readonly setting = input.required<SettingDeclaration>();
  readonly control = input.required<FormControl<T | null>>();
  readonly items = input.required<Option<T>[]>();
  /** Indents the text, for a setting that refines the one above it. */
  readonly indent = input(false, { transform: booleanAttribute });

  private readonly settingsState = inject(SettingsStateService);

  protected readonly elementId = computed(() => settingElementId(this.setting().id));
  protected readonly visible = computed(() => this.settingsState.isVisible()(this.setting().id));
  protected readonly text = settingText(this.setting);
}
