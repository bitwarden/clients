import { BaseResponse } from "../../../models/response/base.response";
import { CoseAlgorithm, isCoseAlgorithm } from "../../enums/cose-algorithm";
import { TwoFactorProviderType } from "../../enums/two-factor-provider-type";

export class TwoFactorProviderResponse extends BaseResponse {
  enabled: boolean;
  type: TwoFactorProviderType;
  /** The known algorithms of the provider's WebAuthn keys. Empty for providers other than WebAuthn. */
  webAuthnKeyAlgorithms: CoseAlgorithm[];

  constructor(response: any) {
    super(response);
    this.enabled = this.getResponseProperty("Enabled");
    this.type = this.getResponseProperty("Type");
    const algorithms = this.getResponseProperty("WebAuthnKeyAlgorithms");
    this.webAuthnKeyAlgorithms = Array.isArray(algorithms)
      ? algorithms.filter(isCoseAlgorithm)
      : [];
  }
}
