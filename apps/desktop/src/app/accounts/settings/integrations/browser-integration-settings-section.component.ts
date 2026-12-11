import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { firstValueFrom } from "rxjs";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { StateService } from "@bitwarden/common/platform/abstractions/state.service";
import { FormFieldModule, SegmentedCardComponent, SwitchComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopAutofillSettingsService } from "../../../../autofill/services/desktop-autofill-settings.service";
import { NativeMessagingManifestService } from "../../../services/native-messaging-manifest.service";
import { SettingsSwitchStateComponent } from "../shared/settings-switch-state.component";

/** The Browsers card: the DuckDuckGo browser integration. The section is shown on macOS only. */
@Component({
  selector: "app-browser-integration-settings-section",
  templateUrl: "browser-integration-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormFieldModule,
    I18nPipe,
    ReactiveFormsModule,
    SegmentedCardComponent,
    SettingsSwitchStateComponent,
    SwitchComponent,
  ],
})
export class BrowserIntegrationSettingsSectionComponent implements OnInit {
  private readonly desktopAutofillSettingsService = inject(DesktopAutofillSettingsService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly logService = inject(LogService);
  private readonly nativeMessagingManifestService = inject(NativeMessagingManifestService);
  private readonly stateService = inject(StateService);

  protected readonly form = this.formBuilder.nonNullable.group({
    enableDuckDuckGoBrowserIntegration: false,
  });
  protected readonly formValue = signal(this.form.value);

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((value) => this.formValue.set(value));
  }

  async ngOnInit() {
    const enabled = await firstValueFrom(
      this.desktopAutofillSettingsService.enableDuckDuckGoBrowserIntegration$,
    );
    this.form.setValue({ enableDuckDuckGoBrowserIntegration: enabled }, { emitEvent: false });
    this.formValue.set(this.form.value);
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
