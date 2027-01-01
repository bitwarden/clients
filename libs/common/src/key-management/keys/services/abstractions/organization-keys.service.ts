import { UserId } from "@bitwarden/user-core";

import { OrganizationId } from "../../../../types/guid";

/** An organization's public-key encryption key pair. */
export type OrganizationKeyPair = {
  /** SPKI DER for RSA, COSE_Key for composite ML-KEM, base64. */
  publicKey: string;
  /** The private key, wrapped by the organization key. */
  encryptedPrivateKey: string;
};

/** The keys of a new organization. */
export type NewOrganizationKeys = OrganizationKeyPair & {
  /** The organization key, encapsulated to the user's public key. */
  encryptedOrganizationKey: string;
  /** The default collection name, encrypted with the organization key. */
  encryptedCollectionName: string;
};

export abstract class OrganizationKeysService {
  /**
   * Makes the keys of a new organization, and encrypts its default collection name with the
   * organization key. The `post-quantum-e2e-crypto-m1` flag selects the algorithms.
   * @param userId The user creating the organization. Their client must be unlocked.
   * @param defaultCollectionName The plaintext name of the organization's default collection.
   */
  abstract makeOrganizationKeys(
    userId: UserId,
    defaultCollectionName: string,
  ): Promise<NewOrganizationKeys>;

  /**
   * Makes a key pair for an existing organization that has none.
   * @param userId A user holding the organization key. Their client must be unlocked.
   * @param organizationId The organization to make the key pair for.
   */
  abstract makeKeyPairForBackfill(
    userId: UserId,
    organizationId: OrganizationId,
  ): Promise<OrganizationKeyPair>;
}
