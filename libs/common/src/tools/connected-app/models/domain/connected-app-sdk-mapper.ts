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
 * the SDK's CRUD methods read and write from the same state legacy sync already populates. `data`
 * (the opaque SDK-sealed blob) maps to the SDK's `data`; dates are stored as ISO strings on both
 * sides.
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
      data: value.data,
      creationDate: value.creationDate,
      revisionDate: value.revisionDate,
      revokedDate: value.revokedDate ?? undefined,
    };
  }

  fromSdk(value: SdkConnectedApp): ConnectedAppData {
    const record = new ConnectedAppData();
    // `Uuid` is an opaque SDK alias; a persisted connected app always carries a string id.
    record.id = value.id as unknown as string;
    record.type = TYPE_FROM_SDK[value.type];
    record.partnerClientId = value.partnerClientId;
    record.name = value.name;
    record.data = value.data;
    // The SDK types dates as `DateTime<Utc>` (an opaque alias); on the wire they are ISO strings.
    record.creationDate = value.creationDate as unknown as string;
    record.revisionDate = value.revisionDate as unknown as string;
    record.revokedDate = (value.revokedDate as unknown as string) ?? null;
    return record;
  }
}
