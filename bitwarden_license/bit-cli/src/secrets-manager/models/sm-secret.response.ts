import { SecretListView, SecretProjectView, SecretView } from "@bitwarden/bit-sm";
import { BaseResponse } from "@bitwarden/cli/models/response/base.response";

import {
  SmSecretExpirationStatus,
  smSecretExpirationStatus,
} from "../secrets/sm-secret-expiration";

export class SmSecretProjectResponse {
  id: string;
  name: string;

  constructor(project: SecretProjectView) {
    this.id = project.id;
    this.name = project.name;
  }
}

/**
 * A Secrets Manager secret. `value` and `note` are only present when a single secret is
 * fetched; list endpoints return names only. `expiresAt` and `expirationStatus` are null when
 * the secret has no expiration date.
 */
export class SmSecretResponse implements BaseResponse {
  object = "sm-secret";

  id: string;
  organizationId: string;
  key: string;
  value?: string;
  note?: string;
  projects: SmSecretProjectResponse[];
  creationDate: string;
  revisionDate: string;
  expiresAt: string | null;
  expirationStatus: SmSecretExpirationStatus | null;
  read: boolean;
  write: boolean;

  constructor(secret: SecretView | SecretListView) {
    this.id = secret.id;
    this.organizationId = secret.organizationId;
    this.key = secret.name;
    if (secret instanceof SecretView) {
      this.value = secret.value;
      this.note = secret.note;
    }
    this.projects = (secret.projects ?? []).map((p) => new SmSecretProjectResponse(p));
    this.creationDate = secret.creationDate;
    this.revisionDate = secret.revisionDate;
    this.expiresAt = secret.expiresAt ?? null;
    this.expirationStatus = smSecretExpirationStatus(secret.expirationStatus);
    this.read = secret.read;
    this.write = secret.write;
  }
}
