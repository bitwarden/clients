import { inject } from "@angular/core";
import { combineLatest, map, Observable } from "rxjs";

import {
  PremiumTrialExploreFeature,
  PremiumTrialExploreFeatures,
  PremiumTrialHubFeatures,
  PremiumTrialTopFeature,
  PremiumTrialTopFeatures,
} from "@bitwarden/angular/billing/components/premium-trial";
import { UserId } from "@bitwarden/common/types/guid";

import { VaultPopupItemsService } from "../../../vault/popup/services/vault-popup-items.service";
import { VaultPopupListFiltersService } from "../../../vault/popup/services/vault-popup-list-filters.service";
import { VaultPopupListTableFiltersService } from "../../../vault/popup/services/vault-popup-list-table-filters.service";

import {
  PremiumTrialTourStop,
  PremiumTrialProgressService,
} from "./premium-trial-progress.service";
import {
  PremiumTrialExploreCoachMark,
  PremiumTrialTourService,
} from "./premium-trial-tour.service";

/** The trial hub's features in the browser extension. */
export class BrowserPremiumTrialHubFeatures implements PremiumTrialHubFeatures {
  private readonly premiumTrialProgressService = inject(PremiumTrialProgressService);
  private readonly premiumTrialTourService = inject(PremiumTrialTourService);
  private readonly vaultPopupItemsService = inject(VaultPopupItemsService);
  private readonly vaultPopupListFiltersService = inject(VaultPopupListFiltersService);
  private readonly vaultPopupListTableFiltersService = inject(VaultPopupListTableFiltersService);

  private readonly top: Record<PremiumTrialTourStop, PremiumTrialTopFeature> = {
    [PremiumTrialTourStop.Health]: PremiumTrialTopFeatures.health(["/tabs/health"]),
    // There is no screen for sharing by link; it is reached from an item's menu in the vault.
    [PremiumTrialTourStop.ShareViaLink]: PremiumTrialTopFeatures.shareViaLink(["/tabs/vault"]),
    [PremiumTrialTourStop.SendFiles]: PremiumTrialTopFeatures.sendFiles(["/tabs/send"]),
  };

  // Neither has a screen of its own to open: attachments are added from an item's edit screen and
  // an item is archived from its menu. Each leads to the vault, where a coach mark points the way.
  private readonly fileAttachments = PremiumTrialExploreFeatures.fileAttachments(["/tabs/vault"]);
  private readonly archive = PremiumTrialExploreFeatures.archive(["/tabs/vault"]);
  private readonly coachMarks: Record<string, PremiumTrialExploreCoachMark | undefined> = {
    [this.fileAttachments.testId]: PremiumTrialExploreCoachMark.FileAttachments,
    [this.archive.testId]: PremiumTrialExploreCoachMark.Archive,
  };

  private readonly learnMore = [
    PremiumTrialExploreFeatures.verificationCodes(),
    PremiumTrialExploreFeatures.emergencyAccess(),
    PremiumTrialExploreFeatures.prioritySupport(),
  ];

  topFeatures$(userId: UserId): Observable<PremiumTrialTopFeature[]> {
    // A feature the user cannot open is left out: its route guard or menu would turn them away.
    return combineLatest([
      this.premiumTrialProgressService.availableFeatures$(userId),
      this.premiumTrialProgressService.progress$(userId),
    ]).pipe(
      map(([available, progress]) =>
        available.map((feature) => ({ ...this.top[feature], completed: progress[feature] })),
      ),
    );
  }

  exploreMoreFeatures$(userId: UserId): Observable<PremiumTrialExploreFeature[]> {
    return this.premiumTrialProgressService
      .progress$(userId)
      .pipe(
        map((progress) => [
          { ...this.fileAttachments, completed: progress.fileAttachments },
          { ...this.archive, completed: progress.archive },
          ...this.learnMore,
        ]),
      );
  }

  /** Asks the vault for the coach mark of a feature that has one. */
  async openExploreFeature(feature: PremiumTrialExploreFeature): Promise<void> {
    const coachMark = this.coachMarks[feature.testId];
    if (coachMark != null) {
      // The coach mark points at an item, and a search or filter with no matches would hide them
      // all. The vault keeps these in one of two places, by whether its redesign (VFO1) is on.
      this.vaultPopupItemsService.applyFilter("");
      this.vaultPopupItemsService.applyScopedFilter("");
      this.vaultPopupListFiltersService.resetFilterForm();
      // Awaited: the vault restores its chips from what is stored when it opens.
      await this.vaultPopupListTableFiltersService.clearFilters();
      this.premiumTrialTourService.request(coachMark);
    }
  }
}
