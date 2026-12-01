import { Observable } from "rxjs";

import { UserId } from "@bitwarden/common/types/guid";

/**
 * Decides whether the trial chip carries a teal dot, for a client that has one. Optional: the chip
 * shows no dot in a client that does not provide this.
 */
export abstract class PremiumTrialChipBerry {
  /** Whether the chip should carry the dot for this user now. */
  abstract visible$(userId: UserId): Observable<boolean>;
  /** Called when the user selects the chip, which clears the dot. */
  abstract clear(userId: UserId): Promise<void>;
}
