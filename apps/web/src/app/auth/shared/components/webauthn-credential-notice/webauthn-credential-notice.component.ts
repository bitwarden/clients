import { ChangeDetectionStrategy, Component, input } from "@angular/core";

import { LinkModule, PopoverModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/**
 * Shows a warning link button next to a WebAuthn credential that needs review. The button opens a popover. Shows
 * nothing for a credential that does not need review.
 */
@Component({
  selector: "app-webauthn-credential-notice",
  templateUrl: "webauthn-credential-notice.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, LinkModule, PopoverModule],
})
export class WebauthnCredentialNoticeComponent {
  /** Whether the user should review the credential. */
  readonly needsReview = input<boolean | undefined>(false);

  /** The credential name, for the accessible name of the button. */
  readonly credentialName = input<string>("");

  protected readonly helpUrl = "https://bitwarden.com/help/";
}
