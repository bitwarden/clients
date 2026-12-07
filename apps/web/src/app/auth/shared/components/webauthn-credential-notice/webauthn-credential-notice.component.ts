import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";

import { CoseAlgorithm } from "@bitwarden/common/auth/enums/cose-algorithm";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LinkModule, PopoverModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { hasWebauthnCredentialNotice } from "./webauthn-credential-notice";

/**
 * Shows a warning link button next to a WebAuthn credential when the credential has a notice. The button opens a
 * popover. Shows nothing otherwise, and shows nothing while the notice feature flag is off.
 */
@Component({
  selector: "app-webauthn-credential-notice",
  templateUrl: "webauthn-credential-notice.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, LinkModule, PopoverModule],
})
export class WebauthnCredentialNoticeComponent {
  /** The algorithm of the credential public key. */
  readonly algorithm = input<CoseAlgorithm | null | undefined>();

  /** The credential name, for the accessible name of the button. */
  readonly credentialName = input<string>("");

  private readonly noticeEnabled = toSignal(
    inject(ConfigService).getFeatureFlag$(FeatureFlag.PM48413_WebAuthnCredentialNotice),
    { initialValue: false },
  );

  protected readonly showNotice = computed(
    () => this.noticeEnabled() && hasWebauthnCredentialNotice(this.algorithm()),
  );

  protected readonly helpUrl = "https://bitwarden.com/help/";
}
