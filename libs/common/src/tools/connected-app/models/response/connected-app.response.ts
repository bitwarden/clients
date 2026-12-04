import { BaseResponse } from "../../../../models/response/base.response";
import { ConnectedAppType } from "../connected-app-type";

/**
 * API response for an {@link ConnectedApp} returned by the server (sync and the
 * `/connected-apps` endpoints). `data` is the user-key-sealed agent-access payload; the server
 * stores and relays it as ciphertext only and cannot decrypt it.
 */
export class ConnectedAppResponse extends BaseResponse {
  id: string;
  type: ConnectedAppType;
  partnerClientId: string;
  name: string;
  data: string;
  creationDate: string;
  revisionDate: string;
  revokedDate: string | null;

  constructor(response: unknown) {
    super(response);
    this.id = this.getResponseProperty("Id");
    this.type = this.getResponseProperty("Type");
    this.partnerClientId = this.getResponseProperty("PartnerClientId");
    this.name = this.getResponseProperty("Name");
    this.data = this.getResponseProperty("Data");
    this.creationDate = this.getResponseProperty("CreationDate");
    this.revisionDate = this.getResponseProperty("RevisionDate");
    this.revokedDate = this.getResponseProperty("RevokedDate") ?? null;
  }
}
