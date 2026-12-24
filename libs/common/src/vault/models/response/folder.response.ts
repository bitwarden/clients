import { BaseResponse } from "../../../models/response/base.response";

export class FolderResponse extends BaseResponse {
  id: string;
  name: string;
  icon?: string;
  revisionDate: string;

  constructor(response: any) {
    super(response);
    this.id = this.getResponseProperty("Id");
    this.name = this.getResponseProperty("Name");
    this.icon = this.getResponseProperty("Icon") ?? undefined;
    this.revisionDate = this.getResponseProperty("RevisionDate");
  }
}
