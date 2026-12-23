// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Component, DestroyRef, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { lastValueFrom } from "rxjs";

import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { SendId } from "@bitwarden/common/types/guid";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { ButtonModule, DialogRef, DialogService } from "@bitwarden/components";
import {
  SendAddEditDialogComponent,
  DefaultSendFormConfigService,
  SendItemDialogResult,
  SendFormService,
  SendFormModule,
  SendFormConfig,
  SendTableV2Component,
  SendSuccessDrawerComponent,
  SendSuccessDrawerData,
} from "@bitwarden/send-ui";

import { DesktopPremiumUpgradePromptService } from "../../../billing/services/desktop-premium-upgrade-prompt.service";
import { DesktopHeaderComponent } from "../../layout/header";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-send",
  imports: [ButtonModule, DesktopHeaderComponent, SendFormModule, SendTableV2Component],
  providers: [
    DefaultSendFormConfigService,
    {
      provide: PremiumUpgradePromptService,
      useClass: DesktopPremiumUpgradePromptService,
    },
  ],
  templateUrl: "./send.component.html",
})
export class SendComponent {
  private sendFormConfigService = inject(DefaultSendFormConfigService);
  private dialogService = inject(DialogService);
  private sendFormService = inject(SendFormService);
  private destroyRef = inject(DestroyRef);
  private sendService = inject(SendService);

  private activeDrawerRef?: DialogRef<SendItemDialogResult>;

  protected readonly allSends = toSignal(this.sendService.sendViews$);

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.dialogService.closeAll();
    });
  }

  protected async addSend(type: SendType): Promise<void> {
    const formConfig = await this.sendFormConfigService.buildConfig("add", undefined, type);
    await this.openSendDialog(formConfig);
  }

  protected async selectSend(sendId: string): Promise<void> {
    const formConfig = await this.sendFormConfigService.buildConfig("edit", sendId as SendId);
    await this.openSendDialog(formConfig);
  }

  private async openSendDialog(formConfig: SendFormConfig) {
    const activeDrawerRef = await SendAddEditDialogComponent.openDrawer(this.dialogService, {
      formConfig,
      closePredicate: this.sendFormService.promptForUnsavedEdits.bind(this.sendFormService),
    });

    // If we were unable to open the dialog (because the previous drawer failed to close, for example) exit immediately
    if (!activeDrawerRef) {
      return;
    } else {
      this.activeDrawerRef = activeDrawerRef;
    }

    const result = await lastValueFrom(this.activeDrawerRef.closed);
    this.activeDrawerRef = undefined;
    // If we created a new Send open the success dialog
    if (result?.result === SendItemDialogResult.Created && result?.send) {
      const data: SendSuccessDrawerData = { send: result?.send };
      await this.dialogService.openDrawer(SendSuccessDrawerComponent, { data });
    } else if (result?.result === SendItemDialogResult.Updated && result?.send) {
      // If we updated a Send, open the drawer back up with the updated Send now set as the original
      await this.selectSend(result.send.id);
    }
  }

  protected async onEditSend(send: SendView): Promise<void> {
    await this.selectSend(send.id);
  }

  async saveUnsavedSendEdits() {
    if (this.activeDrawerRef) {
      const closeResult = await this.activeDrawerRef.close();
      return closeResult.closed;
    }
    return true;
  }
}
