import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder } from "@angular/forms";
import { firstValueFrom } from "rxjs";
import { concatMap } from "rxjs/operators";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { StateService } from "@bitwarden/common/platform/abstractions/state.service";

import { DesktopAutofillSettingsService } from "../../../../autofill/services/desktop-autofill-settings.service";
import { NativeMessagingManifestService } from "../../../services/native-messaging-manifest.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

import { showDuckDuckGoIntegration } from "./integration-settings";

export const BROWSER_SETTINGS = {
  duckDuckGoBrowserIntegration: {
    id: "duckDuckGoBrowserIntegration",
    labelKey: "enableDuckDuckGoBrowserIntegration",
    descriptionKey: "enableDuckDuckGoBrowserIntegrationDesc",
    setup: () => ({
      visible: signal(showDuckDuckGoIntegration(inject(PlatformUtilsService).getDevice())),
    }),
  },
} satisfies Record<string, SettingDeclaration>;

/** The Browsers card: the DuckDuckGo browser integration. The section is shown on macOS only. */
@Component({
  selector: "app-browser-integration-settings-section",
  templateUrl: "browser-integration-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsSwitchRowComponent],
})
export class BrowserIntegrationSettingsSectionComponent implements OnInit {
  protected readonly settings = BROWSER_SETTINGS;

  private readonly desktopAutofillSettingsService = inject(DesktopAutofillSettingsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly logService = inject(LogService);
  private readonly nativeMessagingManifestService = inject(NativeMessagingManifestService);
  private readonly stateService = inject(StateService);

  protected readonly form = this.formBuilder.nonNullable.group({
    duckDuckGoBrowserIntegration: false,
  });

  async ngOnInit() {
    const enabled = await firstValueFrom(
      this.desktopAutofillSettingsService.enableDuckDuckGoBrowserIntegration$,
    );
    this.form.setValue({ duckDuckGoBrowserIntegration: enabled }, { emitEvent: false });

    this.form.controls.duckDuckGoBrowserIntegration.valueChanges
      .pipe(
        concatMap((value) => this.saveDdgBrowserIntegration(value)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  private async saveDdgBrowserIntegration(enabled: boolean) {
    await this.desktopAutofillSettingsService.setEnableDuckDuckGoBrowserIntegration(enabled);

    // Adding to cover users on a previous version of DDG
    await this.stateService.setEnableDuckDuckGoBrowserIntegration(enabled);

    const errorResult = await this.nativeMessagingManifestService.generateDuckDuckGo(enabled);
    if (errorResult !== null) {
      this.logService.error("Error in DDG browser integration: " + errorResult);
    }
  }
}
