import { BaseResponse } from "@bitwarden/common/models/response/base.response";

import { SecretExpirationStatus } from "../../models/secret-expiration-status";

import { SecretProjectResponse } from "./secret-project.response";

export class SecretListItemResponse extends BaseResponse {
  id: string;
  organizationId: string;
  name: string;
  creationDate: string;
  revisionDate: string;
  projects: SecretProjectResponse[];
  read: boolean;
  write: boolean;
  expiresAt: string | null;
  expirationStatus: SecretExpirationStatus | null;

  constructor(response: any) {
    super(response);
    this.id = this.getResponseProperty("Id");
    this.organizationId = this.getResponseProperty("OrganizationId");
    this.name = this.getResponseProperty("Key");
    this.creationDate = this.getResponseProperty("CreationDate");
    this.revisionDate = this.getResponseProperty("RevisionDate");
    this.read = this.getResponseProperty("Read");
    this.write = this.getResponseProperty("Write");
    // Servers without secret expiration leave these out, so treat missing as "no date".
    this.expiresAt = this.getResponseProperty("ExpiresAt") ?? null;
    this.expirationStatus = this.getResponseProperty("ExpirationStatus") ?? null;

    const project = this.getResponseProperty("projects");
    this.projects = project == null ? null : project.map((k: any) => new SecretProjectResponse(k));
  }
}
