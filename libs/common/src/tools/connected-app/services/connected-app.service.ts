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
import { ConnectedAppRecordMapper, TYPE_TO_SDK } from "../models/domain/connected-app-sdk-mapper";
import { ConnectedAppWithIdRequest } from "../models/request/connected-app-with-id.request";
import { ConnectedAppView } from "../models/view/connected-app.view";

import { ConnectedAppStateProvider } from "./connected-app-state.provider.abstraction";
import { InternalConnectedAppService as InternalConnectedAppServiceAbstraction } from "./connected-app.service.abstraction";

/**
 * Manages the user's agent connections. Server operations (create/revoke/rename) are delegated to
 * the SDK's connected-apps client, which generates and seals the PSK, calls the server, and persists
 * to the SDK repository — bridged to this client's `CONNECTED_APP_USER_ENCRYPTED` state via
 * {@link ConnectedAppRecordMapper}. The remaining crypto (opening sealed PSKs for views, re-wrapping
 * for key rotation) is also delegated to the SDK. This service owns only the reactive state
 * projection and the rotation data-provider contract.
 */
export class ConnectedAppService implements InternalConnectedAppServiceAbstraction {
  private readonly mapper = new ConnectedAppRecordMapper();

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

  /**
   * Creates a connected app on the server via the SDK: a fresh PSK is generated and sealed, the
   * record is persisted (and mirrored into local state), and the one-time plaintext PSK is returned
   * for the agent hand-off. The PSK is Protected Data — never persist or log it.
   */
  async create(
    type: ConnectedAppType,
    partnerClientId: string,
    name: string,
    userId: UserId,
  ): Promise<{ connectedApp: ConnectedApp; psk: string }> {
    const result = await this.withConnectedAppsAsync(userId, (client) =>
      client.create({ type: TYPE_TO_SDK[type], partnerClientId, name }),
    );

    const connectedApp = new ConnectedApp(this.mapper.fromSdk(result.connected_app));
    return { connectedApp, psk: result.psk };
  }

  /**
   * Revokes a connected app on the server via the SDK (which also revokes its OAuth consent grant)
   * and removes it from local state.
   */
  async revoke(id: string, userId: UserId): Promise<void> {
    await this.withConnectedAppsAsync(userId, (client) => client.delete(id));
  }

  /** Renames a connected app on the server via the SDK; local state refreshes via the repository. */
  async updateName(id: string, name: string, userId: UserId): Promise<void> {
    await this.withConnectedAppsAsync(userId, (client) => client.update_name(id, name));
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
    // imports from the encoded bytes.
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
   * Runs a synchronous {@link fn} against the user's SDK connected-apps client (for the crypto
   * helpers, which use the user key loaded in the SDK key store).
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

  /**
   * Runs an asynchronous {@link fn} against the user's SDK connected-apps client (for the
   * server-backed CRUD methods). The client stays alive across the awaited call.
   */
  private withConnectedAppsAsync<T>(
    userId: UserId,
    fn: (client: ConnectedAppsClient) => Promise<T>,
  ): Promise<T> {
    return firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        concatMap(async (sdk) => {
          if (!sdk) {
            throw new Error("SDK not available for connected-app operations.");
          }
          using ref = sdk.take();
          using client = ref.value.connected_apps();
          return await fn(client);
        }),
      ),
    );
  }
}
