import { UserId } from "@bitwarden/user-core";

export abstract class MasterPasswordUnlockService {
  /**
   * For the given master password and user ID, verifies whether the user can decrypt their user key stored in state.
   * @param masterPassword The master password provided by the user.
   * @param userId The ID of the active user.
   * @throws If the master password provided is null/undefined/empty.
   * @throws If the userId provided is null/undefined.
   * @returns true if the userKey can be decrypted, false otherwise.
   */
  abstract proofOfDecryption(masterPassword: string, userId: UserId): Promise<boolean>;
}
