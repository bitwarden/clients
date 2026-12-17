import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  OnInit,
  output,
  signal,
} from "@angular/core";

import { EnvironmentSelectorComponent } from "@bitwarden/angular/auth/environment-selector/environment-selector.component";
import { SendAccessToken } from "@bitwarden/common/auth/send-access";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { SendAccessView } from "@bitwarden/common/tools/send/models/view/send-access.view";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service.abstraction";
import { SendDecryptionService } from "@bitwarden/common/tools/send/services/send-decryption.service";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import {
  AnonLayoutWrapperDataService,
  SpinnerComponent,
  ToastService,
} from "@bitwarden/components";
// eslint-disable-next-line no-restricted-imports
import { SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import { isAccessSendError } from "@bitwarden/sdk-internal";

import { SharedModule } from "../../../shared";

import { SendAccessFileComponent } from "./send-access-file.component";
import { SendAccessItemComponent } from "./send-access-item.component";
import { SendAccessTextComponent } from "./send-access-text.component";

@Component({
  selector: "app-send-view",
  templateUrl: "send-view.component.html",
  imports: [
    SendAccessFileComponent,
    SendAccessItemComponent,
    SendAccessTextComponent,
    EnvironmentSelectorComponent,
    SharedModule,
    SpinnerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SendViewComponent implements OnInit {
  readonly id = input.required<string>();
  readonly key = input.required<string>();
  readonly accessToken = input<SendAccessToken | null>(null);

  readonly authRequired = output<void>();

  readonly send = signal<SendAccessView | null>(null);
  readonly expirationDate = computed<Date | null>(() => this.send()?.expirationDate ?? null);
  readonly creatorIdentifier = computed<string | null>(
    () => this.send()?.creatorIdentifier ?? null,
  );
  readonly hideEmail = computed<boolean>(
    () => this.send() != null && this.creatorIdentifier() == null,
  );
  readonly loading = signal<boolean>(false);
  readonly unavailable = signal<boolean>(false);
  readonly error = signal<boolean>(false);

  readonly sendType = SendType;
  readonly decKey = signal<SymmetricCryptoKey | null>(null);

  constructor(
    private readonly sendApiService: SendApiService,
    private readonly toastService: ToastService,
    private readonly i18nService: I18nService,
    private readonly layoutWrapperDataService: AnonLayoutWrapperDataService,
    private readonly sendDecryptionService: SendDecryptionService,
  ) {}

  ngOnInit() {
    this.layoutWrapperDataService.setAnonLayoutWrapperData({
      pageTitle: { key: "sendAccessContentTitle" },
    });
    void this.load();
  }

  private async load() {
    this.loading.set(true);
    this.unavailable.set(false);
    this.error.set(false);

    try {
      const accessToken = this.accessToken();
      if (!accessToken) {
        this.authRequired.emit();
        return;
      }
      const response = await this.sendApiService.postSendAccess(accessToken);
      const keyArray = Utils.fromUrlB64ToArray(this.key());
      const [decSend, decKey] = await this.sendDecryptionService.decryptSendAccess(
        response,
        keyArray,
      );
      this.decKey.set(decKey);
      this.send.set(decSend);
    } catch (e) {
      this.send.set(null);
      if (e instanceof ErrorResponse) {
        if (e.statusCode === 401) {
          this.authRequired.emit();
        } else if (e.statusCode === 404) {
          this.unavailable.set(true);
        } else if (e.statusCode === 400) {
          this.toastService.showToast({
            variant: "error",
            title: this.i18nService.t("errorOccurred"),
            message: e.message,
          });
        } else {
          this.error.set(true);
        }
      } else if (isAccessSendError(e) && e.variant === "NotFound") {
        // The SDK path (`pm-30110-sdk-sends-api`) reports a Send that is gone or can no longer be
        // opened this way, rather than as a 404 ErrorResponse
        this.unavailable.set(true);
      } else {
        this.error.set(true);
      }
    } finally {
      this.loading.set(false);
    }

    const decSendAfterLoad = this.send();
    if (decSendAfterLoad?.type === SendType.Item) {
      this.layoutWrapperDataService.setAnonLayoutWrapperData({
        pageTitle: { key: "viewSharedItem" },
      });
    }

    const creatorIdentifier = this.creatorIdentifier();
    if (creatorIdentifier != null) {
      const subtitleKey =
        decSendAfterLoad?.type === SendType.Item
          ? "sendAccessItemSubtitle"
          : "sendAccessCreatorIdentifier";
      this.layoutWrapperDataService.setAnonLayoutWrapperData({
        pageSubtitle: {
          key: subtitleKey,
          placeholders: [creatorIdentifier],
        },
      });
    }
  }
}
