import { ChangeDetectionStrategy, Component } from "@angular/core";

import {
  ButtonModule,
  DialogModule,
  DialogRef,
  DialogService,
  LinkModule,
} from "@bitwarden/components";

import { JslibModule } from "../../jslib.module";

export const PasskeyReviewPromptResult = Object.freeze({
  Review: "review",
  RemindLater: "remindLater",
} as const);
export type PasskeyReviewPromptResult =
  (typeof PasskeyReviewPromptResult)[keyof typeof PasskeyReviewPromptResult];

/**
 * Tells the user that one or more of their passkeys should be replaced, and lets the user go to
 * the page that manages them or be reminded later.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "passkey-review-prompt.component.html",
  imports: [ButtonModule, DialogModule, JslibModule, LinkModule],
})
export class PasskeyReviewPromptComponent {
  protected readonly PasskeyReviewPromptResult = PasskeyReviewPromptResult;
  // TODO: Replace with the help article about replacing passkeys when it is published.
  protected readonly helpUrl = "https://bitwarden.com/help/";

  static open(dialogService: DialogService): DialogRef<PasskeyReviewPromptResult> {
    return dialogService.open<PasskeyReviewPromptResult>(PasskeyReviewPromptComponent);
  }
}
