// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { CommonModule } from "@angular/common";
import { Component, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { ActivatedRoute } from "@angular/router";
import { first, firstValueFrom } from "rxjs";

import {
  injectPremiumTrialActive,
  PremiumTrialFeatureTileComponent,
} from "@bitwarden/angular/billing/components/premium-trial";
import { JslibModule } from "@bitwarden/angular/jslib.module";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { CipherId } from "@bitwarden/common/types/guid";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { ButtonModule, TypographyModule } from "@bitwarden/components";
import { CipherAttachmentsComponent } from "@bitwarden/vault";

import { PopOutComponent } from "../../../../../platform/popup/components/pop-out.component";
import { PopupFooterComponent } from "../../../../../platform/popup/layout/popup-footer.component";
import { PopupHeaderComponent } from "../../../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../../../platform/popup/layout/popup-page.component";
import { PopupRouterCacheService } from "../../../../../platform/popup/view-cache/popup-router-cache.service";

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
export class AttachmentsComponent {
  /** The `id` tied to the underlying HTMLFormElement */
  attachmentFormId = CipherAttachmentsComponent.attachmentFormID;

  /** Id of the cipher */
  cipherId: CipherId;

  /** During a reverse Premium trial the header says attachments are included in it. */
  protected readonly premiumTrialActive = injectPremiumTrialActive();

  private readonly accountService = inject(AccountService);
  private readonly revealedCipherService = inject(RevealedCipherService);

  constructor(
    private popupRouterCacheService: PopupRouterCacheService,
    route: ActivatedRoute,
  ) {
    route.queryParams.pipe(takeUntilDestroyed(), first()).subscribe(({ cipherId }) => {
      this.cipherId = cipherId;
    });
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
}
