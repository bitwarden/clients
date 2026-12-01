import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import {
  BadgeModule,
  ButtonModule,
  CardComponent,
  DIALOG_DATA,
  DialogModule,
  DialogRef,
  DialogService,
  IconModule,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

export type AgentSendLinkParams = {
  /** The Send's name, already cleaned. */
  name: string;
  /** The access link. It is shown here and never goes back to the agent. */
  link: string;
  hasPassword: boolean;
};

/**
 * Shows the user the link of a Send an agent created. The link opens the Send for anyone who has
 * it, so it appears only in this dialog and is not part of what the agent receives.
 */
@Component({
  selector: "app-agent-send-link",
  templateUrl: "approve-agent-send-link.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BadgeModule,
    ButtonModule,
    CardComponent,
    DialogModule,
    I18nPipe,
    IconModule,
    TypographyModule,
  ],
})
export class AgentSendLinkComponent {
  protected readonly params = inject<AgentSendLinkParams>(DIALOG_DATA);
  private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly toastService = inject(ToastService);
  private readonly i18nService = inject(I18nService);

  static open(dialogService: DialogService, params: AgentSendLinkParams) {
    return dialogService.open<void, AgentSendLinkParams>(AgentSendLinkComponent, {
      data: params,
      ariaModal: true,
    });
  }

  protected copy() {
    this.platformUtilsService.copyToClipboard(this.params.link);
    this.toastService.showToast({
      variant: "success",
      title: "",
      message: this.i18nService.t("valueCopied", this.i18nService.t("sendLink")),
    });
  }

  protected close() {
    void this.dialogRef.close();
  }
}
