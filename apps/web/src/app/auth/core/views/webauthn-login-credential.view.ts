import { WebauthnLoginCredentialPrfStatus } from "../enums/webauthn-login-credential-prf-status.enum";

export class WebauthnLoginCredentialView {
  constructor(
    readonly id: string,
    readonly name: string,
    readonly prfStatus: WebauthnLoginCredentialPrfStatus,
    /** The COSE algorithm identifier of the credential public key. */
    readonly algorithm?: number | null,
  ) {}
}
