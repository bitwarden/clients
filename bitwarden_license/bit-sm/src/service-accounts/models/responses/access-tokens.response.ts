import { BaseResponse } from "@bitwarden/common/models/response/base.response";

import { ApiKeyKind } from "../requests/api-key-kind";

export class AccessTokenResponse extends BaseResponse {
  id: string;
  name: string;
  scopes: string[];
  kind?: ApiKeyKind;
  expireAt?: string;
  creationDate: string;
  revisionDate: string;

  constructor(response: any) {
    super(response);
    this.id = this.getResponseProperty("Id");
    this.name = this.getResponseProperty("Name");
    this.scopes = this.getResponseProperty("Scopes");
    this.kind = this.getResponseProperty("Kind");
    this.expireAt = this.getResponseProperty("ExpireAt");
    this.creationDate = this.getResponseProperty("CreationDate");
    this.revisionDate = this.getResponseProperty("RevisionDate");
  }
}
