import { AsyncPipe } from "@angular/common";
import { Component, computed, inject, viewChild } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { Router } from "@angular/router";
import { combineLatest, distinctUntilChanged, map, shareReplay } from "rxjs";

import { BrowserPremiumUpgradePromptService } from "@bitwarden/browser/billing/popup/services/browser-premium-upgrade-prompt.service";
import { VaultLoadingSkeletonComponent } from "@bitwarden/browser/vault/popup/components/vault-loading-skeleton/vault-loading-skeleton.component";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { SearchService } from "@bitwarden/common/vault/abstractions/search.service";
import { skeletonLoadingDelay } from "@bitwarden/common/vault/utils/skeleton-loading.operator";
import { CalloutModule } from "@bitwarden/components";
import { SendItemsService, SendPolicyService, SendTableV2Component } from "@bitwarden/send-ui";
import { I18nPipe } from "@bitwarden/ui-common";

import { CurrentAccountComponent } from "../../../auth/popup/account-switching/current-account.component";
import { PopOutComponent } from "../../../platform/popup/components/pop-out.component";
import { PopupHeaderComponent } from "../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../platform/popup/layout/popup-page.component";
import { VaultFadeInOutSkeletonComponent } from "../../../vault/popup/components/vault-fade-in-out-skeleton/vault-fade-in-out-skeleton.component";

import { SendFabComponent } from "./send-fab/send-fab.component";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  templateUrl: "send-v2.component.html",
  providers: [
    {
      provide: PremiumUpgradePromptService,
      useClass: BrowserPremiumUpgradePromptService,
    },
  ],
  imports: [
    CalloutModule,
    PopupPageComponent,
    PopupHeaderComponent,
    PopOutComponent,
    CurrentAccountComponent,
    VaultFadeInOutSkeletonComponent,
    VaultLoadingSkeletonComponent,
    SendFabComponent,
    SendTableV2Component,
    AsyncPipe,
    I18nPipe,
  ],
})
export class SendV2Component {
  protected readonly allSends = toSignal(this.sendService.sendViews$);
  protected readonly tableEl = viewChild(SendTableV2Component);
  protected readonly filteredRowCount = computed(() => this.tableEl()?.filteredRowCount() ?? 0);
  protected readonly sendCountLabel = computed(() => {
    const rowCount = this.filteredRowCount();
    return rowCount === 1
      ? this.i18nService.t("oneSendCount")
      : this.i18nService.t("sendsCount", this.filteredRowCount());
  });
  protected sendsLoading$ = this.sendItemsService.loading$.pipe(
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /** Skeleton Loading State */
  protected showSkeletonsLoaders$ = combineLatest([
    this.sendsLoading$,
    this.searchService.isSendSearching$,
  ]).pipe(
    map(([loading, cipherSearching]) => loading || cipherSearching),
    distinctUntilChanged(),
    skeletonLoadingDelay(),
  );

  private sendPolicyService = inject(SendPolicyService);
  protected readonly sendsDisabled = toSignal(this.sendPolicyService.disableSend$);

  constructor(
    protected sendItemsService: SendItemsService,
    private searchService: SearchService,
    private sendService: SendService,
    private router: Router,
    private i18nService: I18nService,
  ) {}

  editSend(sendView: SendView) {
    void this.router.navigate(["/edit-send"], {
      queryParams: { sendId: sendView.id, type: sendView.type },
    });
  }
}
