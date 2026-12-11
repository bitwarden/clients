import { ChangeDetectionStrategy, Component, inject, viewChild } from "@angular/core";

import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { ButtonModule, DIALOG_DATA, DialogModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SendSuccessComponent } from "../send-success/send-success.component";

export type SendSuccessDrawerData = {
  // The Send that was successfully created
  send: SendView;
};

/**
 * Displays the Send creation confirmation (see {@link SendSuccessComponent}) inside a dialog.
 * Intended to be opened as a drawer with the created Send passed as the dialog data.
 */
@Component({
  imports: [I18nPipe, ButtonModule, DialogModule, SendSuccessComponent],
  templateUrl: "send-success-drawer.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SendSuccessDrawerComponent {
  protected readonly data = inject<SendSuccessDrawerData>(DIALOG_DATA);

  private readonly sendSuccess = viewChild(SendSuccessComponent);

  copyLink() {
    this.sendSuccess()?.copyLink();
  }
}
