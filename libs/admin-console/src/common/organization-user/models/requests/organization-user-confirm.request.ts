// eslint-disable-next-line no-restricted-imports
import { EncryptedString } from "@bitwarden/legacy-crypto";

export class OrganizationUserConfirmRequest {
  /** The organization key, encapsulated to the user's public key. */
  key: string | undefined;
  defaultUserCollectionName: EncryptedString | undefined;
}
