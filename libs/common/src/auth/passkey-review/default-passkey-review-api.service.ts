import { ApiService } from "../../abstractions/api.service";

import { PasskeyReviewApiService } from "./passkey-review-api.service";
import { WebAuthnCredentialReviewStatusResponse } from "./webauthn-credential-review-status.response";

export class DefaultPasskeyReviewApiService implements PasskeyReviewApiService {
  constructor(private apiService: ApiService) {}

  async getReviewStatus(): Promise<WebAuthnCredentialReviewStatusResponse> {
    const response = await this.apiService.send("GET", "/webauthn/review-status", null, true, true);
    return new WebAuthnCredentialReviewStatusResponse(response);
  }
}
