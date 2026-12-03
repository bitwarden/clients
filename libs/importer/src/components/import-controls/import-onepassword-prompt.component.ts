import { ChangeDetectionStrategy, Component, inject, input } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { map } from "rxjs";

import { AbstractThemingService } from "@bitwarden/angular/platform/services/theming/theming.service.abstraction";
import { ThemeTypes } from "@bitwarden/common/platform/enums";
import { SvgModule, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { pickerIconFor } from "../import-source-select/import-source-picker-metadata";
import { pickerDisplayNameFor } from "../import-source-select/picker-vendor-data";

import {
  OnePasswordInlineAuthUi,
  OnePasswordInlineScreen,
} from "./direct/onepassword/onepassword-inline-auth-ui";
import { ImportControlsOnePasswordLoginComponent } from "./import-controls-onepassword-login.component";

/** A 1Password prompt with the card header above it, for the location step, which has no direct
 *  import card of its own to show it in. */
@Component({
  selector: "importer-onepassword-prompt",
  templateUrl: "./import-onepassword-prompt.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, ImportControlsOnePasswordLoginComponent, SvgModule, TypographyModule],
  host: { class: "tw-contents" },
})
export class ImportOnePasswordPromptComponent {
  readonly stage = input.required<OnePasswordInlineScreen>();

  protected readonly vendorName = pickerDisplayNameFor("1password");
  protected readonly subtitleKey = inject(OnePasswordInlineAuthUi).subtitleKey;

  private readonly isDarkTheme = toSignal(
    inject(AbstractThemingService).theme$.pipe(map((theme) => theme === ThemeTypes.Dark)),
    { initialValue: false },
  );

  protected icon() {
    return pickerIconFor("1password", this.isDarkTheme());
  }
}
