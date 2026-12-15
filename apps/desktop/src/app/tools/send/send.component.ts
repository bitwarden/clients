// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Component, DestroyRef, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { combineLatest, lastValueFrom, map } from "rxjs";

import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service.abstraction";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { SendId } from "@bitwarden/common/types/guid";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { ButtonModule, DialogRef, DialogService, ToastService } from "@bitwarden/components";
import {
  NewSendDropdownV2Component,
  SendItemsService,
  SendListComponent,
  SendListState,
  SendAddEditDialogComponent,
  DefaultSendFormConfigService,
  SendItemDialogResult,
  SendPolicyService,
  SendFormService,
  SendFormModule,
  SendFormConfig,
  SendTableV2Component,
  removeSendAuthI18nKeys,
  SendSuccessDrawerComponent,
  SendSuccessDrawerData,
} from "@bitwarden/send-ui";

import { DesktopPremiumUpgradePromptService } from "../../../billing/services/desktop-premium-upgrade-prompt.service";
import { DesktopHeaderComponent } from "../../layout/header";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-send",
  imports: [
    ButtonModule,
    SendListComponent,
    NewSendDropdownV2Component,
    DesktopHeaderComponent,
    SendFormModule,
    SendTableV2Component,
  ],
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
  private sendItemsService = inject(SendItemsService);
  private sendPolicyService = inject(SendPolicyService);
  private i18nService = inject(I18nService);
  private platformUtilsService = inject(PlatformUtilsService);
  private environmentService = inject(EnvironmentService);
  private sendApiService = inject(SendApiService);
  private dialogService = inject(DialogService);
  private toastService = inject(ToastService);
  private logService = inject(LogService);
  private sendFormService = inject(SendFormService);
  private destroyRef = inject(DestroyRef);
  private configService = inject(ConfigService);
  private sendService = inject(SendService);

  private activeDrawerRef?: DialogRef<SendItemDialogResult>;

  protected readonly filteredSends = toSignal(this.sendItemsService.filteredAndSortedSends$, {
    initialValue: [],
  });
  protected readonly allSends = toSignal(this.sendService.sendViews$);

  protected readonly loading = toSignal(this.sendItemsService.loading$, { initialValue: true });

  protected readonly currentSearchText = toSignal(this.sendItemsService.latestSearchText$, {
    initialValue: "",
  });

  protected readonly disableSend = toSignal(this.sendPolicyService.disableSend$, {
    initialValue: false,
  });

  protected readonly sendAuthRequired = toSignal(this.sendPolicyService.sendAuthRequired$, {
    initialValue: false,
  });

  protected readonly listState = toSignal(
    combineLatest([
      this.sendItemsService.emptyList$,
      this.sendItemsService.noFilteredResults$,
    ]).pipe(
      map(([emptyList, noFilteredResults]): SendListState | null => {
        if (emptyList) {
          return SendListState.Empty;
        }
        if (noFilteredResults) {
          return SendListState.NoResults;
        }
        return null;
      }),
    ),
    { initialValue: null },
  );

  protected readonly vfo1Foundation = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.VFO1Foundation),
    { initialValue: false },
  );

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

  protected async onCopySend(send: SendView): Promise<void> {
    // Sends that don't comply with policy can't be shared
    if (send.disabled) {
      return;
    }

    const env = await this.environmentService.getEnvironment();
    const link = env.getSendUrl() + send.accessId + "/" + send.urlB64Key;
    this.platformUtilsService.copyToClipboard(link);
    this.toastService.showToast({
      variant: "success",
      message: this.i18nService.t("valueCopied", this.i18nService.t("sendLink")),
    });
  }

  protected async onRemoveAuth(send: SendView): Promise<void> {
    if (this.disableSend() || this.sendAuthRequired() || send.disabled) {
      return;
    }

    const i18nKeys = removeSendAuthI18nKeys(send.authType);
    const confirmed = await this.dialogService.openSimpleDialog({
      title: { key: i18nKeys.label },
      content: { key: i18nKeys.confirmation },
      type: "warning",
    });

    if (!confirmed) {
      return;
    }

    try {
      await this.sendApiService.removeAuth(send.id);
      this.toastService.showToast({
        variant: "success",
        message: this.i18nService.t(i18nKeys.removed),
      });
    } catch (e) {
      this.logService.error(e);
    }
  }

  protected async onDeleteSend(send: SendView): Promise<void> {
    const confirmed = await this.dialogService.openSimpleDialog({
      title: { key: "deleteSend" },
      content: { key: "deleteSendConfirmation" },
      type: "warning",
    });

    if (!confirmed) {
      return;
    }

    await this.sendApiService.delete(send.id);

    this.toastService.showToast({
      variant: "success",
      message: this.i18nService.t("deletedSend"),
    });
  }

  async saveUnsavedSendEdits() {
    if (this.activeDrawerRef) {
      const closeResult = await this.activeDrawerRef.close();
      return closeResult.closed;
    }
    return true;
  }
}
