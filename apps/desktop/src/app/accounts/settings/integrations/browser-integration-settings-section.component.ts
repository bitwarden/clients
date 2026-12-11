import { ChangeDetectionStrategy, Component, OnInit, inject } from "@angular/core";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { firstValueFrom } from "rxjs";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { StateService } from "@bitwarden/common/platform/abstractions/state.service";
import { SegmentedCardComponent } from "@bitwarden/components";

import { DesktopAutofillSettingsService } from "../../../../autofill/services/desktop-autofill-settings.service";
import { NativeMessagingManifestService } from "../../../services/native-messaging-manifest.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

export const BROWSER_SETTINGS = {
  duckDuckGoBrowserIntegration: {
    id: "duckDuckGoBrowserIntegration",
    labelKey: "enableDuckDuckGoBrowserIntegration",
    descriptionKey: "enableDuckDuckGoBrowserIntegrationDesc",
  },
} satisfies Record<string, SettingDeclaration>;

/** The Browsers card: the DuckDuckGo browser integration. The section is shown on macOS only. */
@Component({
  selector: "app-browser-integration-settings-section",
  templateUrl: "browser-integration-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, SegmentedCardComponent, SettingsSwitchRowComponent],
})
export class BrowserIntegrationSettingsSectionComponent implements OnInit {
  protected readonly settings = BROWSER_SETTINGS;

  private readonly desktopAutofillSettingsService = inject(DesktopAutofillSettingsService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly logService = inject(LogService);
  private readonly nativeMessagingManifestService = inject(NativeMessagingManifestService);
  private readonly stateService = inject(StateService);

  protected readonly form = this.formBuilder.nonNullable.group({
    enableDuckDuckGoBrowserIntegration: false,
  });

  async ngOnInit() {
    const enabled = await firstValueFrom(
      this.desktopAutofillSettingsService.enableDuckDuckGoBrowserIntegration$,
    );
    this.form.setValue({ enableDuckDuckGoBrowserIntegration: enabled }, { emitEvent: false });
  }

  protected async saveDdgBrowserIntegration() {
    const enabled = this.form.controls.enableDuckDuckGoBrowserIntegration.value;
    await this.desktopAutofillSettingsService.setEnableDuckDuckGoBrowserIntegration(enabled);

    // Adding to cover users on a previous version of DDG
    await this.stateService.setEnableDuckDuckGoBrowserIntegration(enabled);

    const errorResult = await this.nativeMessagingManifestService.generateDuckDuckGo(enabled);
    if (errorResult !== null) {
      this.logService.error("Error in DDG browser integration: " + errorResult);
    }
  }
}
