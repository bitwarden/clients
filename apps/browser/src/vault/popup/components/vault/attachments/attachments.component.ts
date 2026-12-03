// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { CommonModule } from "@angular/common";
import { Component, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { ActivatedRoute } from "@angular/router";
import { first, firstValueFrom } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { CipherId } from "@bitwarden/common/types/guid";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { ButtonModule } from "@bitwarden/components";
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
  ],
})
export class AttachmentsComponent {
  /** The `id` tied to the underlying HTMLFormElement */
  attachmentFormId = CipherAttachmentsComponent.attachmentFormID;

  /** Id of the cipher */
  cipherId: CipherId;

  private readonly accountService = inject(AccountService);
  private readonly revealedCipherService = inject(RevealedCipherService);
  private revealedRefresh: Promise<void> = Promise.resolve();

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
    await this.revealedRefresh;
    await this.popupRouterCacheService.back(true);
  }

  protected readonly headerBack = async () => {
    await this.revealedRefresh;
    await this.popupRouterCacheService.back();
  };

  protected async onUploadSuccess() {
    this.refreshRevealedCipher();
    await this.navigateBack();
  }

  /**
   * The server sends no push to the device that changed the attachments, and the view and edit
   * pages read a revealed cipher from its held copy, so that copy is read again here.
   */
  protected refreshRevealedCipher() {
    this.revealedRefresh = this.refreshIfRevealed();
  }

  private async refreshIfRevealed() {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    if (this.revealedCipherService.isRevealed(userId, this.cipherId)) {
      await this.revealedCipherService.refresh(userId, this.cipherId);
    }
  }
}
