import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { combineLatest, firstValueFrom } from "rxjs";

import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { FormFieldModule, SegmentedCardComponent, SwitchComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingsSwitchStateComponent } from "../shared/settings-switch-state.component";

import { runInBackgroundDescriptionKey, showOpenAtLogin } from "./startup-settings";

/** The Startup card: run in the background and open at login. */
@Component({
  selector: "app-startup-settings-section",
  templateUrl: "startup-settings-section.component.html",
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
export class StartupSettingsSectionComponent implements OnInit {
  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly messagingService = inject(MessagingService);

  protected readonly showOpenAtLoginOption = showOpenAtLogin();
  protected readonly runInBackgroundDescKey = runInBackgroundDescriptionKey(
    inject(PlatformUtilsService).getDevice(),
  );

  protected readonly form = this.formBuilder.nonNullable.group({
    runInBackground: false,
    openAtLogin: false,
  });
  protected readonly formValue = signal(this.form.value);

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((value) => this.formValue.set(value));
  }

  async ngOnInit() {
    const values = await firstValueFrom(
      combineLatest({
        runInBackground: this.desktopSettingsService.runInBackground$,
        openAtLogin: this.desktopSettingsService.openAtLogin$,
      }),
    );
    this.form.setValue(values, { emitEvent: false });
    this.formValue.set(this.form.value);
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
