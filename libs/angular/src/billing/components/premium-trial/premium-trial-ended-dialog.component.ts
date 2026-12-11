import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { catchError, map, of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import {
  BitwardenIcon,
  ButtonModule,
  DialogModule,
  DialogRef,
  DialogService,
  IconTileComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { PremiumTrialHubFeatures } from "./premium-trial-hub-features";
import { injectKeepPremiumIcon, injectKeepPremiumLabel } from "./premium-trial-upgrade-label";

/** What the user chose when told their trial has ended. Closing without choosing gives no result. */
export const PremiumTrialEndedResult = Object.freeze({
  KeepPremium: "keepPremium",
  DowngradeToFree: "downgradeToFree",
} as const);
export type PremiumTrialEndedResult =
  (typeof PremiumTrialEndedResult)[keyof typeof PremiumTrialEndedResult];

type LostFeature = { key: string; icon: BitwardenIcon };

/** An icon for each top feature, by the feature's title key. */
const TOP_FEATURE_ICONS: Record<string, BitwardenIcon> = {
  premiumTrialHealthReports: "bwi-sliders",
  premiumTrialShareViaLink: "bwi-external-link",
  premiumTrialSendFiles: "bwi-send",
};

/**
 * Tells a user their reverse Premium trial has ended: what they lose access to, and the choice
 * between keeping premium and the Free plan. Opened by `PremiumTrialEndPromptService`.
 */
@Component({
  templateUrl: "./premium-trial-ended-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, DialogModule, I18nPipe, IconTileComponent, TypographyModule],
})
export class PremiumTrialEndedDialogComponent {
  private readonly accountService = inject(AccountService);
  private readonly cipherService = inject(CipherService);
  private readonly dialogRef = inject<DialogRef<PremiumTrialEndedResult>>(DialogRef);
  private readonly hubFeatures = inject(PremiumTrialHubFeatures);
  private readonly i18nService = inject(I18nService);
  private readonly premiumUpgradePromptService = inject(PremiumUpgradePromptService);

  protected readonly keepPremiumLabel = injectKeepPremiumLabel();
  protected readonly keepPremiumIcon = injectKeepPremiumIcon();

  /** The top features this client offers, so the list never names one the user could not open. */
  private readonly topFeatures = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) => (account ? this.hubFeatures.topFeatures$(account.id) : of([]))),
    ),
    { initialValue: [] },
  );

  protected readonly lostFeatures = computed<LostFeature[]>(() => [
    ...this.topFeatures().map((feature) => ({
      key: feature.titleKey,
      icon: TOP_FEATURE_ICONS[feature.titleKey] ?? "bwi-premium",
    })),
    { key: "premiumTrialVerificationCodes", icon: "bwi-clock" },
    { key: "premiumTrialFileAttachments", icon: "bwi-paperclip" },
    { key: "premiumTrialArchive", icon: "bwi-archive" },
  ]);

  /**
   * How many of the user's logins have a verification code that stops with the trial. Logins whose
   * organization provides verification codes are left out. Zero until the vault loads.
   */
  private readonly loginsWithVerificationCodes = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) => (account ? this.cipherService.cipherViews$(account.id) : of([]))),
      map(
        (ciphers) =>
          (ciphers ?? []).filter(
            (cipher) =>
              cipher.type === CipherType.Login &&
              !cipher.isDeleted &&
              !cipher.organizationUseTotp &&
              !!cipher.login?.totp,
          ).length,
      ),
      // The warning is extra information; a vault that cannot be read only leaves it out.
      catchError(() => of(0)),
    ),
    { initialValue: 0 },
  );

  /** Shown only to a user who has at least one verification code saved. */
  protected readonly verificationCodesWarning = computed(() => {
    const count = this.loginsWithVerificationCodes();
    if (count < 1) {
      return null;
    }
    return count === 1
      ? this.i18nService.t("premiumTrialEndedTotpWarningOne")
      : this.i18nService.t("premiumTrialEndedTotpWarning", count);
  });

  static open(dialogService: DialogService) {
    return dialogService.open<PremiumTrialEndedResult>(PremiumTrialEndedDialogComponent);
  }

  protected async keepPremium(): Promise<void> {
    await this.dialogRef.close(PremiumTrialEndedResult.KeepPremium);
    await this.premiumUpgradePromptService.promptForPremium();
  }

  protected async downgradeToFree(): Promise<void> {
    await this.dialogRef.close(PremiumTrialEndedResult.DowngradeToFree);
  }
}
