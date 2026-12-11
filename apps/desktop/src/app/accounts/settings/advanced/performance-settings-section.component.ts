import { ChangeDetectionStrategy, Component, OnInit, inject } from "@angular/core";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { firstValueFrom } from "rxjs";

import { SegmentedCardComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

/** The Performance card: hardware acceleration. */
@Component({
  selector: "app-performance-settings-section",
  templateUrl: "performance-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, ReactiveFormsModule, SegmentedCardComponent, SettingsSwitchRowComponent],
})
export class PerformanceSettingsSectionComponent implements OnInit {
  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly formBuilder = inject(FormBuilder);

  protected readonly form = this.formBuilder.nonNullable.group({
    enableHardwareAcceleration: true,
  });

  async ngOnInit() {
    const enabled = await firstValueFrom(this.desktopSettingsService.hardwareAcceleration$);
    this.form.setValue({ enableHardwareAcceleration: enabled }, { emitEvent: false });
  }

  protected async saveHardwareAcceleration() {
    await this.desktopSettingsService.setHardwareAcceleration(
      this.form.controls.enableHardwareAcceleration.value,
    );
  }
}
