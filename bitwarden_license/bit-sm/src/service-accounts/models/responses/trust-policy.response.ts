import { BaseResponse } from "@bitwarden/common/models/response/base.response";

export class TrustPolicyResponse extends BaseResponse {
  id: string;
  serviceAccountId: string;
  organizationId: string;
  /** Encrypted with the organization key. */
  name: string;
  issuerUrl: string;
  template: string;
  namespace?: string;
  serviceAccount?: string;
  creationDate: string;
  revisionDate: string;

  constructor(response: any) {
    super(response);
    this.id = this.getResponseProperty("Id");
    this.serviceAccountId = this.getResponseProperty("ServiceAccountId");
    this.organizationId = this.getResponseProperty("OrganizationId");
    this.name = this.getResponseProperty("Name");
    this.issuerUrl = this.getResponseProperty("IssuerUrl");
    this.template = this.getResponseProperty("Template");
    this.namespace = this.getResponseProperty("Namespace");
    this.serviceAccount = this.getResponseProperty("ServiceAccount");
    this.creationDate = this.getResponseProperty("CreationDate");
    this.revisionDate = this.getResponseProperty("RevisionDate");
  }
}
