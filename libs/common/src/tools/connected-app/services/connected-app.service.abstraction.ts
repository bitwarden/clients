import { Observable } from "rxjs";

import { AgentAccessData } from "@bitwarden/sdk-internal";

import { UserId } from "../../../types/guid";
import { ConnectedAppType } from "../models/connected-app-type";
import { ConnectedAppData } from "../models/data/connected-app.data";
import { ConnectedApp } from "../models/domain/connected-app";
import { ConnectedAppView } from "../models/view/connected-app.view";

export abstract class ConnectedAppService {
  abstract connectedAppViews$: Observable<ConnectedAppView[]>;

  /**
   * Creates a connected app on the server. The SDK generates the PSK, seals it under the user key,
   * and stores the record; the one-time plaintext PSK is returned for the agent hand-off.
   * @returns The persisted {@link ConnectedApp} and the plaintext PSK (Protected Data).
   */
  abstract create(
    type: ConnectedAppType,
    partnerClientId: string,
    name: string,
    userId: UserId,
  ): Promise<{ connectedApp: ConnectedApp; psk: string }>;

  /** Revokes a connected app on the server (and its consent grant) and clears it from local state. */
  abstract revoke(id: string, userId: UserId): Promise<void>;

  /** Renames a connected app on the server. */
  abstract updateName(id: string, name: string, userId: UserId): Promise<void>;

  /**
   * Re-seals and stores a new typed agent-access `data` payload for a connected app — the sync path
   * for transport state once a client has initialized it. The SDK seals it under the user key before
   * it leaves the device.
   */
  abstract updateData(id: string, data: AgentAccessData, userId: UserId): Promise<void>;
}

export abstract class InternalConnectedAppService extends ConnectedAppService {
  abstract replace(connections: Record<string, ConnectedAppData>, userId: UserId): Promise<void>;
  abstract delete(id: string | string[]): Promise<void>;
}
