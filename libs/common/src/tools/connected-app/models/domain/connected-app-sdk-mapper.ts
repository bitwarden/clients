// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import {
  ConnectedApp as SdkConnectedApp,
  ConnectedAppType as SdkConnectedAppType,
} from "@bitwarden/sdk-internal";

import { SdkRecordMapper } from "../../../../platform/services/sdk/client-managed-state";
import { UserKeyDefinition } from "../../../../platform/state";
import { CONNECTED_APP_USER_ENCRYPTED } from "../../services/key-definitions";
import { ConnectedAppType } from "../connected-app-type";
import { ConnectedAppData } from "../data/connected-app.data";

export const TYPE_TO_SDK: Record<ConnectedAppType, SdkConnectedAppType> = {
  [ConnectedAppType.AgentAccess]: SdkConnectedAppType.AgentAccess,
};

const TYPE_FROM_SDK: Record<SdkConnectedAppType, ConnectedAppType> = {
  [SdkConnectedAppType.AgentAccess]: ConnectedAppType.AgentAccess,
};

/**
 * Bridges the client's `CONNECTED_APP_USER_ENCRYPTED` state to the SDK's connected-app repository so
 * the SDK's CRUD methods read and write from the same state legacy sync already populates. `key`
 * (the opaque SDK-sealed PSK blob) maps to the SDK's `protectedData`; dates are stored as ISO
 * strings on both sides.
 */
export class ConnectedAppRecordMapper implements SdkRecordMapper<
  ConnectedAppData,
  SdkConnectedApp
> {
  userKeyDefinition(): UserKeyDefinition<Record<string, ConnectedAppData>> {
    return CONNECTED_APP_USER_ENCRYPTED;
  }

  toSdk(value: ConnectedAppData): SdkConnectedApp {
    return {
      id: value.id,
      type: TYPE_TO_SDK[value.type],
      partnerClientId: value.partnerClientId,
      name: value.name,
      protectedData: value.key,
      creationDate: value.creationDate,
      revisionDate: value.revisionDate,
      revokedDate: value.revokedDate ?? undefined,
    };
  }

  fromSdk(value: SdkConnectedApp): ConnectedAppData {
    const data = new ConnectedAppData();
    // `Uuid` is an opaque SDK alias; a persisted connected app always carries a string id.
    data.id = value.id as unknown as string;
    data.type = TYPE_FROM_SDK[value.type];
    data.partnerClientId = value.partnerClientId;
    data.name = value.name;
    data.key = value.protectedData;
    // The SDK types dates as `DateTime<Utc>` (an opaque alias); on the wire they are ISO strings.
    data.creationDate = value.creationDate as unknown as string;
    data.revisionDate = value.revisionDate as unknown as string;
    data.revokedDate = (value.revokedDate as unknown as string) ?? null;
    return data;
  }
}
