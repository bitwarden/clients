// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { CommonModule } from "@angular/common";
import { Component, inject, Input, OnInit } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { Router } from "@angular/router";
import { firstValueFrom, map, switchMap } from "rxjs";

import { PremiumBadgeComponent } from "@bitwarden/angular/billing/components/premium-badge";
import { JslibModule } from "@bitwarden/angular/jslib.module";
import {
  getOrganizationById,
  OrganizationService,
} from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { CipherId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { ItemModule, ToastService, TypographyModule } from "@bitwarden/components";
import { CipherFormContainer } from "@bitwarden/vault";

import { BrowserApi } from "../../../../../../platform/browser/browser-api";
import BrowserPopupUtils from "../../../../../../platform/browser/browser-popup-utils";
import { PopupRouterCacheService } from "../../../../../../platform/popup/view-cache/popup-router-cache.service";
import { RouteHistoryCacheState } from "../../../../../../platform/services/popup-view-cache-background.service";
import { RETURN_TO_EDIT_QUERY_PARAM } from "../attachments.component";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-open-attachments",
  templateUrl: "./open-attachments.component.html",
  imports: [CommonModule, ItemModule, JslibModule, TypographyModule, PremiumBadgeComponent],
})
export class OpenAttachmentsComponent implements OnInit {
  /** Cipher `id` */
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input({ required: true }) cipherId: CipherId;

  /** True when the user has access to premium or h  */
  canAccessAttachments: boolean;

  /** True when the cipher is a part of a free organization */
  cipherIsAPartOfFreeOrg: boolean;

  /** Tracks the disabled status of the edit cipher form */
  parentFormDisabled: boolean;

  private readonly configService = inject(ConfigService);
  private readonly logService = inject(LogService);
  private readonly popupRouterCacheService = inject(PopupRouterCacheService);

  constructor(
    private router: Router,
    private billingAccountProfileStateService: BillingAccountProfileStateService,
    private cipherService: CipherService,
    private organizationService: OrganizationService,
    private toastService: ToastService,
    private i18nService: I18nService,
    private accountService: AccountService,
    private cipherFormContainer: CipherFormContainer,
    private premiumUpgradeService: PremiumUpgradePromptService,
  ) {
    this.accountService.activeAccount$
      .pipe(
        switchMap((account) =>
          this.billingAccountProfileStateService.hasPremiumFromAnySource$(account.id),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((canAccessPremium) => {
        this.canAccessAttachments = canAccessPremium;
      });

    this.cipherFormContainer.formStatusChange$.pipe(takeUntilDestroyed()).subscribe((status) => {
      this.parentFormDisabled = status === "disabled";
    });
  }

  async ngOnInit(): Promise<void> {
    if (!this.cipherId) {
      return;
    }

    const activeUserId = await firstValueFrom(
      this.accountService.activeAccount$.pipe(map((a) => a?.id)),
    );
    const cipher = await firstValueFrom(
      this.cipherService.cipherView$(activeUserId, this.cipherId),
    );

    if (!cipher.organizationId) {
      this.cipherIsAPartOfFreeOrg = false;
      return;
    }

    const userId = await firstValueFrom(getUserId(this.accountService.activeAccount$));
    const org = await firstValueFrom(
      this.organizationService
        .organizations$(userId)
        .pipe(getOrganizationById(cipher.organizationId)),
    );

    this.cipherIsAPartOfFreeOrg = org.productTierType === ProductTierType.Free;
  }

  /** Routes the user to the attachments screen, if available */
  async openAttachments() {
    const upgradePathsEnabled = await this.configService.getFeatureFlag(
      FeatureFlag.PM42214_FeatureBasedUpgradePaths,
    );

    if (!upgradePathsEnabled && !this.canAccessAttachments) {
      await this.premiumUpgradeService.promptForPremium();
      return;
    }

    if (this.cipherIsAPartOfFreeOrg) {
      this.toastService.showToast({
        variant: "error",
        title: null,
        message: this.i18nService.t("freeOrgsCannotUseAttachments"),
      });
      return;
    }

    if (!this.canAccessAttachments && BrowserPopupUtils.inPopup(window)) {
      await this.openAttachmentsPopout();
      return;
    }

    await this.router.navigate(["/attachments"], { queryParams: { cipherId: this.cipherId } });
  }

  private async openAttachmentsPopout(): Promise<void> {
    const savedHistory = await this.keepEditScreenOnTabChange();
    try {
      const popout = await BrowserPopupUtils.openPopout(
        `popup/index.html#/attachments?cipherId=${this.cipherId}&${RETURN_TO_EDIT_QUERY_PARAM}=true`,
      );
      if (popout == null) {
        throw new Error("The attachments pop-out window was not created");
      }
    } catch (error: unknown) {
      this.logService.error("Failed to open the attachments pop-out", error);
      await this.restoreHistory(savedHistory);
      this.toastService.showToast({
        variant: "error",
        title: null,
        message: this.i18nService.t("unexpectedError"),
      });
      return;
    }
    BrowserApi.closePopup(window);
  }

  private async keepEditScreenOnTabChange(): Promise<RouteHistoryCacheState[] | null> {
    try {
      const history = await firstValueFrom(this.popupRouterCacheService.history$());
      const lastRoute = history?.at(-1);
      if (!lastRoute?.options?.resetRouterCacheOnTabChange) {
        return null;
      }
      await this.popupRouterCacheService.setHistory([
        ...history.slice(0, -1),
        { ...lastRoute, options: { ...lastRoute.options, resetRouterCacheOnTabChange: false } },
      ]);
      return history;
    } catch (error: unknown) {
      this.logService.error("Failed to keep the edit screen in the popup route history", error);
      return null;
    }
  }

  private async restoreHistory(history: RouteHistoryCacheState[] | null): Promise<void> {
    if (history == null) {
      return;
    }
    try {
      await this.popupRouterCacheService.setHistory(history);
    } catch (error: unknown) {
      this.logService.error("Failed to restore the popup route history", error);
    }
  }
}
