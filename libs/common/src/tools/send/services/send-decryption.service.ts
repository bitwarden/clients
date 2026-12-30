import { firstValueFrom, switchMap } from "rxjs";

// eslint-disable-next-line no-restricted-imports
import { CsprngArray, KeyGenerationService, SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import { SendClient } from "@bitwarden/sdk-internal";
import { UserId } from "@bitwarden/user-core";

import { SdkService } from "../../../platform/abstractions/sdk/sdk.service";
import { Utils } from "../../../platform/misc/utils";
import { Send } from "../models/domain/send";
import { SendAccessResponse } from "../models/response/send-access.response";
import { SendAccessView } from "../models/view/send-access.view";
import { SendView } from "../models/view/send.view";

// HKDF salt and purpose that derive the send key from the send key material
const SEND_KEY_SALT = "bitwarden-send";
const SEND_KEY_PURPOSE = "send";

/**
 * Service for doing specific decryption operations for Send and SendAccess objects. It is expected
 * that this service will be deprecated once Sends are fully transferred to using the SDK and no
 * longer primarily operate on Sends, but on SendViews
 */
export class SendDecryptionService {
  constructor(
    private sdkService: SdkService,
    private keyGenerationService: KeyGenerationService,
  ) {}

  async decryptSend(send: Send, userId: UserId): Promise<SendView> {
    return await firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        switchMap(async (sdk) => {
          if (!sdk) {
            throw new Error("SDK not available");
          }
          using ref = sdk.take();
          const sendsClient = ref.value.sends();
          const sdkSendView = sendsClient.decrypt_send(send.toSdkSend());
          const sendView = SendView.fromSdkSendView(sdkSendView);
          const decKey = await this.keyGenerationService.deriveKeyFromMaterial(
            sendView.key as CsprngArray,
            SEND_KEY_SALT,
            SEND_KEY_PURPOSE,
          );
          sendView.cryptoKey = decKey;
          return sendView;
        }),
      ),
    );
  }

  async decryptSends(sends: Send[], userId: UserId): Promise<SendView[]> {
    return await firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        switchMap(async (sdk) => {
          if (!sdk) {
            throw new Error("SDK not available");
          }
          using ref = sdk.take();
          const sendsClient = ref.value.sends();
          const sendViews = sends.map((s) =>
            SendView.fromSdkSendView(sendsClient.decrypt_send(s.toSdkSend())),
          );
          for (const s of sendViews) {
            s.cryptoKey = await this.keyGenerationService.deriveKeyFromMaterial(
              s.key as CsprngArray,
              SEND_KEY_SALT,
              SEND_KEY_PURPOSE,
            );
          }
          return sendViews;
        }),
      ),
    );
  }

  async decryptSendAccess(
    sendResponse: SendAccessResponse,
    keyArray: Uint8Array,
  ): Promise<[SendAccessView, SymmetricCryptoKey]> {
    const decKey = await this.keyGenerationService.deriveKeyFromMaterial(
      keyArray as CsprngArray,
      SEND_KEY_SALT,
      SEND_KEY_PURPOSE,
    );
    const sdkAccessResponse = SendAccessResponse.toSdkAccessResponse(sendResponse);
    const key = Utils.fromArrayToUrlB64(keyArray);
    const sdkSendAccessView = SendClient.decrypt_send_access(key, sdkAccessResponse);
    return [SendAccessView.fromSdk(sdkSendAccessView), decKey];
  }
}
