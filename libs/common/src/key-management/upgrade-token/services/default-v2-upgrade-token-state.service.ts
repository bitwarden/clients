import { Observable } from "rxjs";

import { V2UpgradeToken } from "@bitwarden/sdk-internal";

import { assertNonNullish } from "../../../auth/utils";
import { StateProvider } from "../../../platform/state";
import { UserId } from "../../../types/guid";
import { V2_UPGRADE_TOKEN } from "../../state-definitions";
import { V2UpgradeTokenStateService } from "../abstractions/v2-upgrade-token-state.service.abstraction";

export class DefaultV2UpgradeTokenStateService implements V2UpgradeTokenStateService {
  constructor(private readonly stateProvider: StateProvider) {}

  v2UpgradeToken$(userId: UserId): Observable<V2UpgradeToken | null> {
    assertNonNullish(userId, "userId");

    return this.stateProvider.getUser(userId, V2_UPGRADE_TOKEN).state$;
  }
}
