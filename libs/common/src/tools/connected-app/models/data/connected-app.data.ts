// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { ConnectedAppType } from "../connected-app-type";
import { ConnectedAppResponse } from "../response/connected-app.response";

/**
 * The string-shaped, encrypted-at-rest representation of an {@link ConnectedApp} stored in
 * `CONNECTED_APP_USER_ENCRYPTED` state. `data` holds the user-key-sealed agent-access payload as an
 * opaque string.
 */
export class ConnectedAppData {
  id: string;
  type: ConnectedAppType;
  partnerClientId: string;
  name: string;
  data: string;
  creationDate: string;
  revisionDate: string;
  revokedDate: string | null;

  constructor(response?: ConnectedAppResponse) {
    if (response == null) {
      return;
    }

    this.id = response.id;
    this.type = response.type;
    this.partnerClientId = response.partnerClientId;
    this.name = response.name;
    this.data = response.data;
    this.creationDate = response.creationDate;
    this.revisionDate = response.revisionDate;
    this.revokedDate = response.revokedDate;
  }
}
