import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { firstValueFrom } from "rxjs";

import { FormFieldModule, SegmentedCardComponent, SwitchComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingsSwitchStateComponent } from "../shared/settings-switch-state.component";

/** The Performance card: hardware acceleration. */
@Component({
  selector: "app-performance-settings-section",
  templateUrl: "performance-settings-section.component.html",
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
export class PerformanceSettingsSectionComponent implements OnInit {
  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly formBuilder = inject(FormBuilder);

  protected readonly form = this.formBuilder.nonNullable.group({
    enableHardwareAcceleration: true,
  });
  protected readonly formValue = signal(this.form.value);

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((value) => this.formValue.set(value));
  }

  async ngOnInit() {
    const enabled = await firstValueFrom(this.desktopSettingsService.hardwareAcceleration$);
    this.form.setValue({ enableHardwareAcceleration: enabled }, { emitEvent: false });
    this.formValue.set(this.form.value);
  }

  protected async saveHardwareAcceleration() {
    await this.desktopSettingsService.setHardwareAcceleration(
      this.form.controls.enableHardwareAcceleration.value,
    );
  }
}
