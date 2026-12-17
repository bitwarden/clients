import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { CipherFormConfig } from "./cipher-form-config.service";

/**
 * The server did not respond, so the save was abandoned before anything was sent.
 */
export class ServerUnreachableError extends Error {
  constructor() {
    super("The server did not respond. The item was not saved.");
    this.name = "ServerUnreachableError";
  }
}

/**
 * Service to save the cipher using the correct endpoint(s) and encapsulating the logic for decrypting the cipher.
 *
 * This service should only be used internally by the CipherFormComponent.
 */
export abstract class CipherFormService {
  /**
   * Helper to decrypt a cipher and avoid the need to call the cipher service directly.
   * (useful for mocking tests/storybook).
   */
  abstract decryptCipher(cipher: Cipher): Promise<CipherView>;

  /**
   * Saves the new or modified cipher with the server.
   * @throws {ServerUnreachableError} when the server does not respond. Nothing has been sent, so it is safe to retry.
   */
  abstract saveCipher(cipher: CipherView, config: CipherFormConfig): Promise<CipherView>;
}
