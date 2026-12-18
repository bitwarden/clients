import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder } from "@angular/forms";
import { firstValueFrom } from "rxjs";
import { concatMap, timeout } from "rxjs/operators";

import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DialogService } from "@bitwarden/components";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

import { showAllowScreenshots } from "./advanced-settings";

export const PRIVACY_SETTINGS = {
  allowScreenshots: {
    id: "allowScreenshots",
    labelKey: "allowScreenshots",
    descriptionKey: "allowScreenshotsDescVfo1",
    keywords: ["settingsSearchKeywordsScreenshotsVfo1"],
    setup: () => ({
      visible: signal(showAllowScreenshots(inject(PlatformUtilsService).getDevice())),
    }),
  },
} satisfies Record<string, SettingDeclaration>;

/** The Privacy card: whether other apps can capture the window. The section is hidden on Linux. */
@Component({
  selector: "app-privacy-settings-section",
  templateUrl: "privacy-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsSwitchRowComponent],
})
export class PrivacySettingsSectionComponent implements OnInit {
  protected readonly settings = PRIVACY_SETTINGS;

  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogService = inject(DialogService);
  private readonly formBuilder = inject(FormBuilder);

  protected readonly form = this.formBuilder.nonNullable.group({ allowScreenshots: false });

  async ngOnInit() {
    const preventScreenshots = await firstValueFrom(
      this.desktopSettingsService.preventScreenshots$,
    );
    this.form.setValue({ allowScreenshots: !preventScreenshots }, { emitEvent: false });

    this.form.controls.allowScreenshots.valueChanges
      .pipe(
        concatMap((allowed) => this.saveAllowScreenshots(allowed)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  private async saveAllowScreenshots(allowed: boolean) {
    await this.desktopSettingsService.setPreventScreenshots(!allowed);

    if (!allowed) {
      const dialogRef = this.dialogService.openSimpleDialogRef({
        title: { key: "confirmWindowStillVisibleTitle" },
        content: { key: "confirmWindowStillVisibleContent" },
        acceptButtonText: { key: "ok" },
        cancelButtonText: null,
        type: "info",
      });
      let confirmed: boolean;
      try {
        confirmed = !!(await firstValueFrom(dialogRef.closed.pipe(timeout(10000))));
      } catch {
        confirmed = false;
      } finally {
        await dialogRef.close();
      }

      if (!confirmed) {
        await this.desktopSettingsService.setPreventScreenshots(false);
        this.form.controls.allowScreenshots.setValue(true, { emitEvent: false });
      }
    }
  }
}
