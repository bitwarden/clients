import { CoseAlgorithm } from "@bitwarden/common/auth/enums/cose-algorithm";

import { WebauthnLoginCredentialPrfStatus } from "../enums/webauthn-login-credential-prf-status.enum";

export class WebauthnLoginCredentialView {
  constructor(
    readonly id: string,
    readonly name: string,
    readonly prfStatus: WebauthnLoginCredentialPrfStatus,
    /** The algorithm of the credential public key, or `null` when it is not known. */
    readonly algorithm: CoseAlgorithm | null = null,
  ) {}
}
