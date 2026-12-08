import { WebAuthnChallengeResponse } from "@bitwarden/common/auth/models/response/web-authn-challenge.response";

export class CredentialCreateOptionsView {
  constructor(
    readonly options: WebAuthnChallengeResponse,
    readonly token: string,
    /** Whether the server leaves out at least one key algorithm that it normally accepts. */
    readonly hasExcludedAlgorithms = false,
  ) {}
}
