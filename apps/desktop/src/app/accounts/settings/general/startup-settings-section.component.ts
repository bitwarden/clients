import { ChangeDetectionStrategy, Component, OnInit, inject } from "@angular/core";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { combineLatest, firstValueFrom } from "rxjs";

import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { SegmentedCardComponent } from "@bitwarden/components";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

import { showOpenAtLogin } from "./startup-settings";

/** The run in background description depends on the device; the section's setup supplies it. */
export const STARTUP_SETTINGS = {
  runInBackground: {
    id: "runInBackground",
    labelKey: "runInBackground",
    descriptionKey: "runInBackgroundDesc",
  },
  openAtLogin: { id: "openAtLogin", labelKey: "openAtLogin", descriptionKey: "openAtLoginDesc" },
} satisfies Record<string, SettingDeclaration>;

/** The Startup card: run in the background and open at login. */
@Component({
  selector: "app-startup-settings-section",
  templateUrl: "startup-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, SegmentedCardComponent, SettingsSwitchRowComponent],
})
export class StartupSettingsSectionComponent implements OnInit {
  protected readonly settings = STARTUP_SETTINGS;

  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly messagingService = inject(MessagingService);

  protected readonly showOpenAtLoginOption = showOpenAtLogin();
  protected readonly form = this.formBuilder.nonNullable.group({
    runInBackground: false,
    openAtLogin: false,
  });

  async ngOnInit() {
    const values = await firstValueFrom(
      combineLatest({
        runInBackground: this.desktopSettingsService.runInBackground$,
        openAtLogin: this.desktopSettingsService.openAtLogin$,
      }),
    );
    this.form.setValue(values, { emitEvent: false });
  }

  protected async saveRunInBackground() {
    await this.desktopSettingsService.setRunInBackground(this.form.controls.runInBackground.value);
  }

  protected async saveOpenAtLogin() {
    await this.desktopSettingsService.setOpenAtLogin(this.form.controls.openAtLogin.value);
    // TODO: Ideally DesktopSettingsService.openAtLogin$ could be subscribed to directly rather than sending a message
    this.messagingService.send(
      this.form.controls.openAtLogin.value ? "addOpenAtLogin" : "removeOpenAtLogin",
    );
  }
}
