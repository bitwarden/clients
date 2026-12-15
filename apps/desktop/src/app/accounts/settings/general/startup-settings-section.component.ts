import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder } from "@angular/forms";
import { combineLatest, firstValueFrom } from "rxjs";
import { concatMap } from "rxjs/operators";

import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsStateService } from "../definitions/settings-state.service";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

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
  imports: [SettingsSwitchRowComponent],
})
export class StartupSettingsSectionComponent implements OnInit {
  protected readonly settings = STARTUP_SETTINGS;

  private readonly destroyRef = inject(DestroyRef);
  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly messagingService = inject(MessagingService);

  protected readonly isVisible = inject(SettingsStateService).isVisible;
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

    this.form.controls.runInBackground.valueChanges
      .pipe(
        concatMap((enabled) => this.saveRunInBackground(enabled)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

    this.form.controls.openAtLogin.valueChanges
      .pipe(
        concatMap((enabled) => this.saveOpenAtLogin(enabled)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  private async saveRunInBackground(enabled: boolean) {
    await this.desktopSettingsService.setRunInBackground(enabled);
  }

  private async saveOpenAtLogin(enabled: boolean) {
    await this.desktopSettingsService.setOpenAtLogin(enabled);
    // TODO: Ideally DesktopSettingsService.openAtLogin$ could be subscribed to directly rather than sending a message
    this.messagingService.send(enabled ? "addOpenAtLogin" : "removeOpenAtLogin");
  }
}
