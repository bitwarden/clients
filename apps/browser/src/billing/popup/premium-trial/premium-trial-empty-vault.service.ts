import { inject, Injectable } from "@angular/core";
import { distinctUntilChanged, map, Observable } from "rxjs";

import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";

/** The title and description a user in a reverse Premium trial sees in an empty vault. */
export type PremiumTrialEmptyVaultCopy = {
  title: string;
  description: string;
};

/** Words the empty vault for a user whose reverse Premium trial is running. */
@Injectable({ providedIn: "root" })
export class PremiumTrialEmptyVaultService {
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly i18nService = inject(I18nService);

  /** The wording to use now. Null for anyone not in a running trial. */
  copy$(userId: UserId): Observable<PremiumTrialEmptyVaultCopy | null> {
    return this.billingAccountProfileStateService.premiumTrial$(userId).pipe(
      map((trial) => trial?.status === PremiumTrialStatus.Active),
      distinctUntilChanged(),
      map((active) =>
        active
          ? {
              title: this.i18nService.t("premiumTrialEmptyVaultTitle"),
              description: this.i18nService.t("premiumTrialEmptyVaultDescription"),
            }
          : null,
      ),
    );
  }
}
