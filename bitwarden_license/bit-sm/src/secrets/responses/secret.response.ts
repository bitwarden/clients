import { BaseResponse } from "@bitwarden/common/models/response/base.response";

import { SecretExpirationStatus } from "../../models/secret-expiration-status";

import { SecretProjectResponse } from "./secret-project.response";

export class SecretResponse extends BaseResponse {
  id: string;
  organizationId: string;
  name: string;
  value: string;
  note: string;
  creationDate: string;
  revisionDate: string;
  expiresAt?: string | null;
  expirationStatus?: SecretExpirationStatus | null;

  read: boolean;
  write: boolean;

  projects: SecretProjectResponse[];

  constructor(response: any) {
    super(response);
    this.id = this.getResponseProperty("Id");
    this.organizationId = this.getResponseProperty("OrganizationId");
    this.name = this.getResponseProperty("Key");
    this.value = this.getResponseProperty("Value");
    this.note = this.getResponseProperty("Note");
    this.creationDate = this.getResponseProperty("CreationDate");
    this.revisionDate = this.getResponseProperty("RevisionDate");
    this.expiresAt = this.getResponseProperty("ExpiresAt");
    this.expirationStatus = this.getResponseProperty("ExpirationStatus");

    this.read = this.getResponseProperty("Read");
    this.write = this.getResponseProperty("Write");

    const projects = this.getResponseProperty("Projects");
    this.projects =
      projects == null ? null : projects.map((k: any) => new SecretProjectResponse(k));
  }
}
