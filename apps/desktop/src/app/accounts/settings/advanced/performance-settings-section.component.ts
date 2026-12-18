import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder } from "@angular/forms";
import { firstValueFrom } from "rxjs";
import { concatMap } from "rxjs/operators";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

export const PERFORMANCE_SETTINGS = {
  hardwareAcceleration: {
    id: "hardwareAcceleration",
    labelKey: "enableHardwareAcceleration",
    descriptionKey: "enableHardwareAccelerationDescVfo1",
    keywords: ["settingsSearchKeywordsHardwareAccelerationVfo1"],
  },
} satisfies Record<string, SettingDeclaration>;

/** The Performance card: hardware acceleration. */
@Component({
  selector: "app-performance-settings-section",
  templateUrl: "performance-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsSwitchRowComponent],
})
export class PerformanceSettingsSectionComponent implements OnInit {
  protected readonly settings = PERFORMANCE_SETTINGS;

  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);

  protected readonly form = this.formBuilder.nonNullable.group({
    hardwareAcceleration: true,
  });

  async ngOnInit() {
    const enabled = await firstValueFrom(this.desktopSettingsService.hardwareAcceleration$);
    this.form.setValue({ hardwareAcceleration: enabled }, { emitEvent: false });

    this.form.controls.hardwareAcceleration.valueChanges
      .pipe(
        concatMap((value) => this.desktopSettingsService.setHardwareAcceleration(value)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }
}
