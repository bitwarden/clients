// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Jsonify } from "type-fest";

import Domain from "../../../../platform/models/domain/domain-base";
import { ConnectedAppType } from "../connected-app-type";
import { ConnectedAppData } from "../data/connected-app.data";

/**
 * Domain model for an agent connection. The agent-access PSK lives in {@link key} as an opaque,
 * SDK-sealed `DataEnvelope` blob wrapped under the user key; only the user's own clients can open
 * it, and the server never sees plaintext. Sealing and opening are delegated to the SDK
 * (`connectedApps().seal_secret` / `unseal_secret`); this model only carries the ciphertext.
 */
export class ConnectedApp extends Domain {
  id: string;
  type: ConnectedAppType;
  partnerClientId: string;
  name: string;
  /** Opaque SDK-sealed PSK blob — server-stored ciphertext. */
  key: string;
  creationDate: Date;
  revisionDate: Date;
  revokedDate: Date | null;

  constructor(obj?: ConnectedAppData) {
    super();
    if (obj == null) {
      return;
    }

    this.id = obj.id;
    this.type = obj.type;
    this.partnerClientId = obj.partnerClientId;
    this.name = obj.name;
    this.key = obj.key ?? null;
    this.creationDate = obj.creationDate != null ? new Date(obj.creationDate) : null;
    this.revisionDate = obj.revisionDate != null ? new Date(obj.revisionDate) : null;
    this.revokedDate = obj.revokedDate != null ? new Date(obj.revokedDate) : null;
  }

  get revoked(): boolean {
    return this.revokedDate != null;
  }

  toConnectedAppData(): ConnectedAppData {
    const data = new ConnectedAppData();
    data.id = this.id;
    data.type = this.type;
    data.partnerClientId = this.partnerClientId;
    data.name = this.name;
    data.key = this.key ?? null;
    data.creationDate = this.creationDate?.toISOString() ?? null;
    data.revisionDate = this.revisionDate?.toISOString() ?? null;
    data.revokedDate = this.revokedDate?.toISOString() ?? null;
    return data;
  }

  static fromJSON(obj: Jsonify<ConnectedApp>): ConnectedApp {
    if (obj == null) {
      return null;
    }

    return Object.assign(new ConnectedApp(), obj, {
      creationDate: obj.creationDate == null ? null : new Date(obj.creationDate),
      revisionDate: obj.revisionDate == null ? null : new Date(obj.revisionDate),
      revokedDate: obj.revokedDate == null ? null : new Date(obj.revokedDate),
    });
  }
}
