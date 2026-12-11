import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";

import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LinkModule, PopoverModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/**
 * Shows a warning link button next to a WebAuthn credential that needs review. The button opens a popover. Shows
 * nothing for a credential that does not need review, and shows nothing while the notice feature flag is off.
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

  private readonly noticeEnabled = toSignal(
    inject(ConfigService).getFeatureFlag$(FeatureFlag.PM48413_WebAuthnCredentialNotice),
    { initialValue: false },
  );

  protected readonly showNotice = computed(
    () => this.noticeEnabled() && this.needsReview() === true,
  );

  protected readonly helpUrl = "https://bitwarden.com/help/";
}
