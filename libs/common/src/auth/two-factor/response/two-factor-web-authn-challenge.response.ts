import { BaseResponse } from "../../../models/response/base.response";
import { WebAuthnChallengeResponse } from "../../models/response/web-authn-challenge.response";

/**
 * Response from requesting a WebAuthn (FIDO2) credential creation challenge for two factor setup.
 */
export class TwoFactorWebAuthnChallengeResponse extends BaseResponse {
  options: WebAuthnChallengeResponse | null;

  /**
   * Whether the server leaves out at least one key algorithm that it normally accepts. When true, a failed
   * credential creation can be caused by an authenticator that supports none of the offered algorithms.
   */
  hasExcludedAlgorithms: boolean;

  constructor(response: any) {
    super(response);
    const options = this.getResponseProperty("Options");
    this.options = options == null ? null : new WebAuthnChallengeResponse(options);
    this.hasExcludedAlgorithms = this.getResponseProperty("HasExcludedAlgorithms") ?? false;
  }
}
