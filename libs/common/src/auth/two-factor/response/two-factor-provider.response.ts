import { BaseResponse } from "../../../models/response/base.response";
import { TwoFactorProviderType } from "../../enums/two-factor-provider-type";

export class TwoFactorProviderResponse extends BaseResponse {
  enabled: boolean;
  type: TwoFactorProviderType;
  /** Whether the user should review one or more of the provider's WebAuthn keys. `false` for other providers. */
  webAuthnKeysNeedReview: boolean;

  constructor(response: any) {
    super(response);
    this.enabled = this.getResponseProperty("Enabled");
    this.type = this.getResponseProperty("Type");
    this.webAuthnKeysNeedReview = this.getResponseProperty("WebAuthnKeysNeedReview") === true;
  }
}
