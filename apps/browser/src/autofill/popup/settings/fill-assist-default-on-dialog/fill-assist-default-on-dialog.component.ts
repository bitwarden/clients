import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import { FILL_ASSIST_HELP_URL } from "@bitwarden/common/autofill/constants";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { UnionOfValues } from "@bitwarden/common/vault/types/union-of-values";
import {
  ButtonModule,
  CenterPositionStrategy,
  DialogModule,
  DialogRef,
  DialogService,
  IconModule,
  LinkModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

export const FillAssistDefaultOnDialogResult = Object.freeze({
  Dismissed: "dismissed",
  GoToSettings: "go-to-settings",
} as const);

export type FillAssistDefaultOnDialogResultType = UnionOfValues<
  typeof FillAssistDefaultOnDialogResult
>;

@Component({
  templateUrl: "./fill-assist-default-on-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, DialogModule, IconModule, LinkModule, TypographyModule, I18nPipe],
})
export class FillAssistDefaultOnDialogComponent {
  private readonly dialogRef = inject(DialogRef<FillAssistDefaultOnDialogResultType>);
  private readonly platformUtilsService = inject(PlatformUtilsService);

  protected dismiss() {
    void this.dialogRef.close(FillAssistDefaultOnDialogResult.Dismissed);
  }

  protected goToSettings() {
    void this.dialogRef.close(FillAssistDefaultOnDialogResult.GoToSettings);
  }

  protected openLearnMore(e: Event) {
    e.preventDefault();
    this.platformUtilsService.launchUri(FILL_ASSIST_HELP_URL);
  }

  static open(dialogService: DialogService) {
    return dialogService.open<FillAssistDefaultOnDialogResultType>(
      FillAssistDefaultOnDialogComponent,
      {
        positionStrategy: new CenterPositionStrategy(),
      },
    );
  }
}
