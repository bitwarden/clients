import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { combineLatest, firstValueFrom } from "rxjs";
import { timeout } from "rxjs/operators";

import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DialogService, FormFieldModule, SwitchComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingsGroupComponent } from "../shared/settings-group.component";
import { SettingsSwitchStateComponent } from "../shared/settings-switch-state.component";

import { showAllowScreenshots } from "./advanced-settings";

@Component({
  templateUrl: "advanced-settings.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormFieldModule,
    I18nPipe,
    ReactiveFormsModule,
    SettingsGroupComponent,
    SettingsSwitchStateComponent,
    SwitchComponent,
  ],
})
export class AdvancedSettingsComponent implements OnInit {
  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly dialogService = inject(DialogService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly platformUtilsService = inject(PlatformUtilsService);

  protected readonly showAllowScreenshots = showAllowScreenshots(
    this.platformUtilsService.getDevice(),
  );

  protected readonly form = this.formBuilder.nonNullable.group({
    allowScreenshots: false,
    enableHardwareAcceleration: true,
  });
  /** `form.value` as a signal. `emitEvent: false` writes skip it, so update it after them. */
  protected readonly formValue = signal(this.form.value);

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((value) => this.formValue.set(value));
  }

  async ngOnInit() {
    const { preventScreenshots, enableHardwareAcceleration } = await firstValueFrom(
      combineLatest({
        preventScreenshots: this.desktopSettingsService.preventScreenshots$,
        enableHardwareAcceleration: this.desktopSettingsService.hardwareAcceleration$,
      }),
    );
    this.form.setValue(
      { allowScreenshots: !preventScreenshots, enableHardwareAcceleration },
      { emitEvent: false },
    );
    this.formValue.set(this.form.value);
  }

  protected async savePreventScreenshots() {
    await this.desktopSettingsService.setPreventScreenshots(
      !this.form.controls.allowScreenshots.value,
    );

    if (!this.form.controls.allowScreenshots.value) {
      const dialogRef = this.dialogService.openSimpleDialogRef({
        title: { key: "confirmWindowStillVisibleTitle" },
        content: { key: "confirmWindowStillVisibleContent" },
        acceptButtonText: { key: "ok" },
        cancelButtonText: null,
        type: "info",
      });
      let enabled = true;
      try {
        enabled = !!(await firstValueFrom(dialogRef.closed.pipe(timeout(10000))));
      } catch {
        enabled = false;
      } finally {
        await dialogRef.close();
      }

      if (!enabled) {
        await this.desktopSettingsService.setPreventScreenshots(false);
        this.form.controls.allowScreenshots.setValue(true, { emitEvent: false });
        this.formValue.set(this.form.value);
      }
    }
  }

  protected async saveHardwareAcceleration() {
    await this.desktopSettingsService.setHardwareAcceleration(
      this.form.controls.enableHardwareAcceleration.value,
    );
  }
}
