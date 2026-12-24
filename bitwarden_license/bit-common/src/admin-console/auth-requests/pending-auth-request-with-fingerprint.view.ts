import { SdkLoadService } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { PureCrypto } from "@bitwarden/sdk-internal";

import { PendingAuthRequestView } from "./pending-auth-request.view";

export class PendingAuthRequestWithFingerprintView extends PendingAuthRequestView {
  fingerprintPhrase: string = "";

  static async fromView(
    view: PendingAuthRequestView,
  ): Promise<PendingAuthRequestWithFingerprintView> {
    const requestWithDetailsView = Object.assign(
      new PendingAuthRequestWithFingerprintView(),
      view,
    ) as PendingAuthRequestWithFingerprintView;

    await SdkLoadService.Ready;
    try {
      requestWithDetailsView.fingerprintPhrase = PureCrypto.calculate_fingerprint(
        requestWithDetailsView.email,
        Utils.fromB64ToArray(requestWithDetailsView.publicKey),
      );
    } catch {
      // The SDK rejects malformed keys. The phrase stays empty so an admin can still deny the request.
    }

    return requestWithDetailsView;
  }
}
