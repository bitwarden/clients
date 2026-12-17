// eslint-disable-next-line no-restricted-imports
import { EncString } from "@bitwarden/legacy-crypto";

export class TrustPolicyCreateRequest {
  /** Encrypted with the organization key. */
  name!: EncString;
  issuerUrl!: string;
  /** Only "kubernetes" is supported. */
  template!: string;
  namespace!: string;
  serviceAccount!: string;
}
