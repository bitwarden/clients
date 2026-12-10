import { ChangeDetectionStrategy, Component, input } from "@angular/core";

import { I18nPipe } from "@bitwarden/ui-common";

/**
 * On/Off text shown next to a switch, so its state does not rely on colour alone. Hidden from
 * assistive technology, since the switch itself carries the accessible state.
 */
@Component({
  selector: "app-settings-switch-state",
  template: `{{ (on() ? "turnedOn" : "turnedOff") | i18n }}`,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe],
  host: {
    "aria-hidden": "true",
    class: "tw-min-w-8 tw-text-sm tw-font-semibold",
    "[class.tw-text-fg-brand]": "on()",
    "[class.tw-text-fg-body-subtle]": "!on()",
    "data-testid": "settings-switch-state",
  },
})
export class SettingsSwitchStateComponent {
  readonly on = input.required<boolean | undefined>();
}
