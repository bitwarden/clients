import { Observable } from "rxjs";

import { V2UpgradeToken } from "@bitwarden/sdk-internal";

import { UserId } from "../../../types/guid";

export abstract class V2UpgradeTokenStateService {
  /**
   * Emits the V2 upgrade token for the given user, or `null` if none is stored.
   * @param userId The user ID.
   * @throws If the user ID is null or undefined.
   */
  abstract v2UpgradeToken$(userId: UserId): Observable<V2UpgradeToken | null>;
}
