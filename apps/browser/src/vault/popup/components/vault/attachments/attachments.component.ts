// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { CommonModule } from "@angular/common";
import { Component, DestroyRef, inject, OnInit } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute, Router } from "@angular/router";
import { catchError, combineLatest, first, firstValueFrom, map, of, switchMap } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import {
  PremiumUpgradeNudgeOptions,
  PremiumUpgradeNudgeService,
} from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { CipherId } from "@bitwarden/common/types/guid";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { ButtonModule, ToastService, TypographyModule } from "@bitwarden/components";
import { CipherAttachmentsComponent } from "@bitwarden/vault";

import { injectPremiumTrialActive } from "../../../../../billing/popup/premium-trial/premium-trial-active";
import { PremiumTrialFeatureTileComponent } from "../../../../../billing/popup/premium-trial/premium-trial-feature-tile.component";
import { PopOutComponent } from "../../../../../platform/popup/components/pop-out.component";
import { PopupFooterComponent } from "../../../../../platform/popup/layout/popup-footer.component";
import { PopupHeaderComponent } from "../../../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../../../platform/popup/layout/popup-page.component";
import { PopupRouterCacheService } from "../../../../../platform/popup/view-cache/popup-router-cache.service";

export const RETURN_TO_EDIT_QUERY_PARAM = "returnToEdit";

const BROWSER_ATTACHMENTS_NUDGE_OPTIONS: PremiumUpgradeNudgeOptions = {
  titleKey: "attachmentsUpgradeTitle",
  descriptionKey: "attachmentsUpgradeDescription",
  checkoutFeatureNameKey: "attachmentsFeatureName",
};

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-attachments",
  templateUrl: "./attachments.component.html",
  imports: [
    CommonModule,
    ButtonModule,
    JslibModule,
    CipherAttachmentsComponent,
    PopupPageComponent,
    PopupHeaderComponent,
    PopupFooterComponent,
    PopOutComponent,
    PremiumTrialFeatureTileComponent,
    TypographyModule,
  ],
})
export class AttachmentsComponent implements OnInit {
  /** The `id` tied to the underlying HTMLFormElement */
  attachmentFormId = CipherAttachmentsComponent.attachmentFormID;

  /** Id of the cipher */
  cipherId: CipherId;

  /** During a reverse Premium trial the header says attachments are included in it. */
  protected readonly premiumTrialActive = injectPremiumTrialActive();

  private readonly configService = inject(ConfigService);
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly premiumUpgradeNudgeService = inject(PremiumUpgradeNudgeService);
  private readonly logService = inject(LogService);
  private readonly toastService = inject(ToastService);
  private readonly i18nService = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly revealedCipherService = inject(RevealedCipherService);

  private returnToEdit = false;

  private readonly upgradePathsEnabled$ = this.configService.getFeatureFlag$(
    FeatureFlag.PM42214_FeatureBasedUpgradePaths,
  );

  protected readonly uploadLocked = toSignal(
    combineLatest([
      this.upgradePathsEnabled$,
      this.accountService.activeAccount$.pipe(
        switchMap((account) =>
          account == null
            ? of(false)
            : this.billingAccountProfileStateService.hasPremiumFromAnySource$(account.id),
        ),
        catchError((error: unknown) => {
          this.logService.error("Failed to read Premium status on the attachments page", error);
          return of(false);
        }),
      ),
    ]).pipe(map(([enabled, premium]) => enabled && !premium)),
    { initialValue: false },
  );

  constructor(
    private popupRouterCacheService: PopupRouterCacheService,
    route: ActivatedRoute,
  ) {
    route.queryParams.pipe(takeUntilDestroyed(), first()).subscribe((params) => {
      this.cipherId = params.cipherId;
      this.returnToEdit = params[RETURN_TO_EDIT_QUERY_PARAM] === "true";
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      const upgradePathsEnabled = await firstValueFrom(
        this.upgradePathsEnabled$.pipe(takeUntilDestroyed(this.destroyRef)),
        { defaultValue: false },
      );
      if (!upgradePathsEnabled) {
        return;
      }
      await this.premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge(
        BROWSER_ATTACHMENTS_NUDGE_OPTIONS,
        () => void this.navigateBackFromNudge(),
      );
    } catch (error: unknown) {
      this.logService.error("Failed to show the attachments upgrade nudge", error);
      this.toastService.showToast({
        variant: "error",
        title: null,
        message: this.i18nService.t("unexpectedError"),
      });
    }
  }

  /** Navigate the user back to the edit screen after uploading an attachment */
  async navigateBack() {
    await this.popupRouterCacheService.back(true);
  }

  async onUploadSuccess() {
    await this.refreshRevealedCopy();
    await this.navigateBack();
  }

  /**
   * Re-reads the revealed copy of a leased cipher, which the item view and edit form show and an
   * attachment change does not update.
   */
  async refreshRevealedCopy() {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    if (this.revealedCipherService.isRevealed(userId, this.cipherId)) {
      await this.revealedCipherService.refresh(userId, this.cipherId);
    }
  }

  private async navigateBackFromNudge(): Promise<void> {
    if (this.destroyRef.destroyed) {
      return;
    }
    try {
      if (this.returnToEdit && (await this.showEditScreen())) {
        return;
      }
      await this.navigateBack();
    } catch (error: unknown) {
      this.logService.error("Failed to navigate back from the attachments upgrade nudge", error);
    }
  }

  private showEditScreen(): Promise<boolean> {
    return this.router.navigate(["/edit-cipher"], {
      queryParams: { cipherId: this.cipherId },
      replaceUrl: true,
    });
  }
}
