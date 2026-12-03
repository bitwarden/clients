import { Observable } from "rxjs";

import { UserId } from "../../../types/guid";
import { ConnectedAppType } from "../models/connected-app-type";
import { ConnectedAppData } from "../models/data/connected-app.data";
import { ConnectedApp } from "../models/domain/connected-app";
import { ConnectedAppView } from "../models/view/connected-app.view";

export abstract class ConnectedAppService {
  abstract connectedApps$: Observable<ConnectedApp[]>;
  abstract connectedAppViews$: Observable<ConnectedAppView[]>;

  /**
   * Creates a connected app on the server via the SDK — the PSK is generated and sealed inside the
   * SDK — and returns the stored record plus the one-time plaintext PSK for the agent hand-off.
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
}

export abstract class InternalConnectedAppService extends ConnectedAppService {
  abstract upsert(connection: ConnectedAppData | ConnectedAppData[]): Promise<void>;
  abstract replace(connections: Record<string, ConnectedAppData>, userId: UserId): Promise<void>;
  abstract delete(id: string | string[]): Promise<void>;
}
