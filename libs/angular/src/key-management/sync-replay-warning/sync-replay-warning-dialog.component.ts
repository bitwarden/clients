import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import {
  AutofocusDirective,
  ButtonModule,
  CenterPositionStrategy,
  DialogModule,
  DialogRef,
  DialogService,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

export const SyncReplayWarningResult = Object.freeze({
  LogOut: "logOut",
  Ignore: "ignore",
} as const);
export type SyncReplayWarningResult =
  (typeof SyncReplayWarningResult)[keyof typeof SyncReplayWarningResult];

/**
 * Warns that the server tried to downgrade the account's encryption, and asks whether to log out
 * or ignore it. Escape and the backdrop do not close it.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "sync-replay-warning-dialog.component.html",
  imports: [AutofocusDirective, ButtonModule, DialogModule, I18nPipe],
})
export class SyncReplayWarningDialogComponent {
  private readonly dialogRef = inject<DialogRef<SyncReplayWarningResult>>(DialogRef);

  protected readonly Result = SyncReplayWarningResult;

  static open(dialogService: DialogService): DialogRef<SyncReplayWarningResult> {
    return dialogService.open<SyncReplayWarningResult>(SyncReplayWarningDialogComponent, {
      disableClose: true,
      positionStrategy: new CenterPositionStrategy(),
    });
  }

  protected async close(result: SyncReplayWarningResult): Promise<void> {
    await this.dialogRef.close(result);
  }
}
