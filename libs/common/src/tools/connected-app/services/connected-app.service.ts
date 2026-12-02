// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Observable, concatMap, firstValueFrom, map } from "rxjs";

import { ConnectedAppsClient } from "@bitwarden/sdk-internal";

import { I18nService } from "../../../platform/abstractions/i18n.service";
import { SdkService } from "../../../platform/abstractions/sdk/sdk.service";
import { Utils } from "../../../platform/misc/utils";
import { UserId } from "../../../types/guid";
import { UserKey } from "../../../types/key";
import { ConnectedAppType } from "../models/connected-app-type";
import { ConnectedAppData } from "../models/data/connected-app.data";
import { ConnectedApp } from "../models/domain/connected-app";
import { ConnectedAppWithIdRequest } from "../models/request/connected-app-with-id.request";
import { ConnectedAppView } from "../models/view/connected-app.view";

import { ConnectedAppStateProvider } from "./connected-app-state.provider.abstraction";
import { InternalConnectedAppService as InternalConnectedAppServiceAbstraction } from "./connected-app.service.abstraction";

/**
 * Manages the user's agent connections. The agent-access PSK crypto (sealing, opening, and
 * re-wrapping for key rotation) is delegated to the SDK's connected-apps client, which wraps the
 * PSK in a `DataEnvelope` under the user key. This service owns the server API and local state; the
 * SDK owns the cryptography.
 */
export class ConnectedAppService implements InternalConnectedAppServiceAbstraction {
  connectedApps$: Observable<ConnectedApp[]> = this.stateProvider.encryptedState$.pipe(
    map(([, record]) => Object.values(record ?? {}).map((data) => new ConnectedApp(data))),
  );

  connectedAppViews$: Observable<ConnectedAppView[]> = this.stateProvider.encryptedState$.pipe(
    concatMap(([userId, record]) =>
      this.decryptConnections(
        Object.values(record ?? {}).map((data) => new ConnectedApp(data)),
        userId,
      ),
    ),
  );

  constructor(
    private sdkService: SdkService,
    private i18nService: I18nService,
    private stateProvider: ConnectedAppStateProvider,
  ) {}

  async encrypt(
    partnerClientId: string,
    name: string,
    plaintextPsk: string,
    userId: UserId,
  ): Promise<ConnectedApp> {
    if (!userId) {
      throw new Error("User ID is required to encrypt an agent connection.");
    }

    const key = await this.withConnectedApps(userId, (client) => client.seal_secret(plaintextPsk));

    const connection = new ConnectedApp();
    connection.type = ConnectedAppType.AgentAccess;
    connection.partnerClientId = partnerClientId;
    connection.name = name;
    connection.key = key;
    return connection;
  }

  async upsert(connection: ConnectedAppData | ConnectedAppData[]): Promise<void> {
    const [userId, current] = await this.stateProvider.getEncryptedConnectedApps();
    const connections = current ?? {};
    if (Array.isArray(connection)) {
      connection.forEach((c) => (connections[c.id] = c));
    } else {
      connections[connection.id] = connection;
    }
    await this.replace(connections, userId);
  }

  async delete(id: string | string[]): Promise<void> {
    const [userId, connections] = await this.stateProvider.getEncryptedConnectedApps();
    if (connections == null) {
      return;
    }

    const ids = Array.isArray(id) ? id : [id];
    ids.forEach((i) => delete connections[i]);
    await this.replace(connections, userId);
  }

  async replace(connections: Record<string, ConnectedAppData>, userId: UserId): Promise<void> {
    await this.stateProvider.setEncryptedConnectedApps(connections, userId);
  }

  async getRotatedData(
    originalUserKey: UserKey,
    newUserKey: UserKey,
    userId: UserId,
  ): Promise<ConnectedAppWithIdRequest[]> {
    if (originalUserKey == null) {
      throw new Error("Original user key is required for rotation.");
    }
    if (newUserKey == null) {
      throw new Error("New user key is required for rotation.");
    }

    const connections = await firstValueFrom(this.connectedApps$);
    if (connections.length === 0) {
      return [];
    }

    // The SDK re-wraps from the client's current (pre-rotation) user key to the new one, which it
    // imports from the encoded bytes. `originalUserKey` is validated above but the SDK sources the
    // old key from its own unlocked key store.
    const newUserKeyBytes = newUserKey.toEncoded();
    return this.withConnectedApps(userId, (client) =>
      connections.map((connection) => {
        const rotated = new ConnectedApp(connection.toConnectedAppData());
        rotated.key = client.rewrap_secret(connection.key, newUserKeyBytes);
        return new ConnectedAppWithIdRequest(rotated);
      }),
    );
  }

  private async decryptConnections(
    connections: ConnectedApp[],
    userId: UserId,
  ): Promise<ConnectedAppView[]> {
    if (!userId || connections.length === 0) {
      return [];
    }

    let views: ConnectedAppView[];
    try {
      views = await this.withConnectedApps(userId, (client) =>
        connections.map((connection) => {
          const view = new ConnectedAppView(connection);
          view.psk = connection.key != null ? client.unseal_secret(connection.key) : null;
          return view;
        }),
      );
    } catch {
      // Account locked or SDK unavailable — surface no decrypted views rather than erroring the
      // reactive stream.
      return [];
    }

    return views.sort(Utils.getSortFunction(this.i18nService, "name"));
  }

  /**
   * Runs {@link fn} against the user's SDK connected-apps client. The crypto methods are synchronous
   * and use the user key loaded in the SDK's key store, so the client must be unlocked.
   */
  private withConnectedApps<T>(userId: UserId, fn: (client: ConnectedAppsClient) => T): Promise<T> {
    return firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        map((sdk) => {
          if (!sdk) {
            throw new Error("SDK not available for connected-app crypto.");
          }
          using ref = sdk.take();
          using client = ref.value.connected_apps();
          return fn(client);
        }),
      ),
    );
  }
}
