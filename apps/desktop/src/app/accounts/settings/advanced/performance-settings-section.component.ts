import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder } from "@angular/forms";
import { firstValueFrom } from "rxjs";
import { concatMap } from "rxjs/operators";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSwitchComponent } from "../shared/settings-switch.component";

export const PERFORMANCE_SETTINGS = {
  hardwareAcceleration: {
    id: "hardwareAcceleration",
    labelKey: "enableHardwareAcceleration",
    descriptionKey: "enableHardwareAccelerationDescVfo1",
    keywords: ["settingsSearchKeywordsHardwareAcceleration"],
  },
} satisfies Record<string, SettingDeclaration>;

/** The Performance section: hardware acceleration. */
@Component({
  selector: "app-performance-settings-section",
  templateUrl: "performance-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsSwitchComponent],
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
        concatMap((enabled) => this.desktopSettingsService.setHardwareAcceleration(enabled)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }
}
