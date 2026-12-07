import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";

import { LinkModule, PopoverModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { hasWebauthnCredentialNotice } from "./webauthn-credential-notice";

/**
 * Shows an icon with a popover next to a WebAuthn credential when the credential has a notice. Shows nothing
 * otherwise.
 */
@Component({
  selector: "app-webauthn-credential-notice",
  templateUrl: "webauthn-credential-notice.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, LinkModule, PopoverModule],
})
export class WebauthnCredentialNoticeComponent {
  /** The COSE algorithm identifier of the credential public key. */
  readonly algorithm = input<number | null | undefined>();

  /** The credential name, for the accessible label of the icon button. */
  readonly credentialName = input<string>("");

  protected readonly showNotice = computed(() => hasWebauthnCredentialNotice(this.algorithm()));

  protected readonly helpUrl = "https://bitwarden.com/help/";
}
