import { Observable } from "rxjs";

import { UserId } from "@bitwarden/common/types/guid";

/**
 * Decides whether the trial chip carries a teal dot. Optional: the chip shows no dot where this is
 * not provided.
 */
export abstract class PremiumTrialChipBerry {
  /** Whether the chip should carry the dot for this user now. */
  abstract visible$(userId: UserId): Observable<boolean>;
  /** Called when the user selects the chip, which clears the dot. */
  abstract clear(userId: UserId): Promise<void>;
}
