// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { SecretExpirationStatus } from "../secret-expiration-status";

import { SecretProjectView } from "./secret-project.view";

export class SecretView {
  id: string;
  organizationId: string;
  name: string;
  value: string;
  note: string;
  creationDate: string;
  revisionDate: string;
  projects: SecretProjectView[];
  /** When the secret expires, as a UTC date string. Empty when it never expires. */
  expiresAt?: string | null;
  /** Set by the server. Empty when the secret never expires. */
  expirationStatus?: SecretExpirationStatus | null;

  read: boolean;
  write: boolean;
}
