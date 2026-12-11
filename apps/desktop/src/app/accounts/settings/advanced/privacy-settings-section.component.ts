import { ChangeDetectionStrategy, Component, OnInit, inject } from "@angular/core";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { firstValueFrom } from "rxjs";
import { timeout } from "rxjs/operators";

import { DialogService, SegmentedCardComponent } from "@bitwarden/components";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

export const PRIVACY_SETTINGS = {
  allowScreenshots: {
    id: "allowScreenshots",
    labelKey: "allowScreenshots",
    descriptionKey: "allowScreenshotsDescVfo1",
    keywords: ["settingsSearchKeywordsScreenshotsVfo1"],
  },
} satisfies Record<string, SettingDeclaration>;

/** The Privacy card: whether other apps can capture the window. The section is hidden on Linux. */
@Component({
  selector: "app-privacy-settings-section",
  templateUrl: "privacy-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, SegmentedCardComponent, SettingsSwitchRowComponent],
})
export class PrivacySettingsSectionComponent implements OnInit {
  protected readonly settings = PRIVACY_SETTINGS;

  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly dialogService = inject(DialogService);
  private readonly formBuilder = inject(FormBuilder);

  protected readonly form = this.formBuilder.nonNullable.group({ allowScreenshots: false });

  async ngOnInit() {
    const preventScreenshots = await firstValueFrom(
      this.desktopSettingsService.preventScreenshots$,
    );
    this.form.setValue({ allowScreenshots: !preventScreenshots }, { emitEvent: false });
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
      }
    }
  }
}
