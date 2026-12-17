import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";

import { ActiveSendIcon } from "@bitwarden/assets/svg";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { AuthType } from "@bitwarden/common/tools/send/types/auth-type";
import {
  ButtonModule,
  FormFieldModule,
  IconButtonModule,
  InputModule,
  SvgModule,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/**
 * Displays the confirmation shown after a Send has been created successfully,
 * including the shareable link and when the Send will expire.
 */
@Component({
  selector: "tools-send-success",
  imports: [
    I18nPipe,
    ButtonModule,
    FormFieldModule,
    IconButtonModule,
    InputModule,
    SvgModule,
    TypographyModule,
  ],
  templateUrl: "send-success.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SendSuccessComponent {
  readonly AuthType = AuthType;
  readonly activeSendIcon = ActiveSendIcon;

  protected readonly sendView = input.required<SendView>();
  private readonly environmentService = inject(EnvironmentService);
  private readonly i18nService = inject(I18nService);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly toastService = inject(ToastService);

  protected readonly sendDescriptionI18nKey = computed(() => {
    const send = this.sendView();
    return send.authType === AuthType.Email
      ? "sendCreatedDescriptionEmail"
      : send.authType === AuthType.Password
        ? "sendCreatedDescriptionPassword"
        : "sendCreatedDescriptionV2";
  });
  protected readonly env = toSignal(this.environmentService.environment$);
  protected readonly sendLink = computed<string | undefined>(() => {
    const e = this.env();
    if (!e) {
      return;
    }
    return e.getSendUrl() + this.sendView().accessId + "/" + this.sendView().urlB64Key;
  });

  protected readonly formattedExpirationTime = computed(() => {
    if (!this.sendView().deletionDate) {
      return "";
    }
    const now = new Date().getTime();
    const deletionDate = new Date(this.sendView().deletionDate).getTime();
    const hoursAvailable = Math.max(0, Math.ceil((deletionDate - now) / (1000 * 60 * 60)));
    if (hoursAvailable < 24) {
      return hoursAvailable === 1
        ? this.i18nService.t("oneHour").toLowerCase()
        : this.i18nService.t("durationTimeHours", String(hoursAvailable)).toLowerCase();
    }
    const daysAvailable = Math.ceil(hoursAvailable / 24);
    return daysAvailable === 1
      ? this.i18nService.t("oneDay").toLowerCase()
      : this.i18nService.t("days", String(daysAvailable)).toLowerCase();
  });

  copyLink() {
    const link = this.sendLink();
    if (!link) {
      return;
    }
    this.platformUtilsService.copyToClipboard(link);
    this.toastService.showToast({
      variant: "success",
      message: this.i18nService.t("valueCopied", this.i18nService.t("sendLink")),
    });
  }
}
