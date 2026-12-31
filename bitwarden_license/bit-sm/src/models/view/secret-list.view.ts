// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { SecretExpirationStatus } from "../secret-expiration-status";

import { SecretProjectView } from "./secret-project.view";

export class SecretListView {
  id: string;
  organizationId: string;
  name: string;
  creationDate: string;
  revisionDate: string;
  projects: SecretProjectView[];
  read: boolean;
  write: boolean;
  decryptionError?: boolean;
  /** When the secret expires, as an ISO UTC date. Empty when it never expires. */
  expiresAt?: string | null;
  /** Worked out by the server. Empty when the secret has no expiration date. */
  expirationStatus?: SecretExpirationStatus | null;
}
