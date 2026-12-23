// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { CommonModule, Location } from "@angular/common";
import { Component, DestroyRef, inject, signal, viewChild } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Params, Router } from "@angular/router";
import { firstValueFrom, map, switchMap } from "rxjs";

import {
  PremiumUpgradeNudgeOptions,
  PremiumUpgradeNudgeService,
} from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SendDisabledReason } from "@bitwarden/common/tools/models/send-disabled-reason";
import { WhoCanAccessType } from "@bitwarden/common/tools/models/send-who-can-access-type";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service.abstraction";
import { AuthType } from "@bitwarden/common/tools/send/types/auth-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { SendId } from "@bitwarden/common/types/guid";
import {
  AsyncActionsModule,
  ButtonComponent,
  ButtonModule,
  CalloutComponent,
  DialogService,
  IconButtonModule,
  SearchModule,
  ToastService,
} from "@bitwarden/components";
import {
  DefaultSendFormConfigService,
  SendFormConfig,
  SendFormConfigService,
  SendFormComponent,
  SendFormGenerationService,
  SendFormMode,
  SendFormModule,
  SendFormService,
  SendPolicyService,
} from "@bitwarden/send-ui";
import { I18nPipe } from "@bitwarden/ui-common";

import { PremiumTrialFeatureTileComponent } from "../../../../billing/popup/premium-trial/premium-trial-feature-tile.component";
import { PremiumTrialIncludedLabelComponent } from "../../../../billing/popup/premium-trial/premium-trial-included-label.component";
import { PopupFooterComponent } from "../../../../platform/popup/layout/popup-footer.component";
import { PopupHeaderComponent } from "../../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../../platform/popup/layout/popup-page.component";
import { BrowserSendFormGenerationService } from "../services/browser-send-form-generation.service";

/**
 * Helper class to parse query parameters for the AddEdit route.
 */
class QueryParams {
  constructor(params: Params) {
    this.sendId = params.sendId;
    const sendTypeValue = parseInt(params.type, 10);
    if (
      sendTypeValue === SendType.Text ||
      sendTypeValue === SendType.File ||
      sendTypeValue === SendType.Item
    ) {
      this.type = sendTypeValue;
    } else {
      throw new Error(`Invalid SendType: ${params.type}`);
    }
  }

  /**
   * The ID of the send to edit, empty when it's a new Send
   */
  sendId?: SendId;

  /**
   * The type of send to create.
   */
  type: SendType;
}

export type AddEditQueryParams = Partial<Record<keyof QueryParams, string>>;

// The extension shows this nudge as a bottom sheet, which has no unlock list. That is the only
// difference from FILE_SEND_NUDGE_OPTIONS in @bitwarden/send-ui.
const FILE_SEND_EXTENSION_NUDGE_OPTIONS: PremiumUpgradeNudgeOptions = {
  titleKey: "fileSendUpgradeTitle",
  descriptionKey: "fileSendUpgradeDescription",
  checkoutFeatureNameKey: "fileSendFeatureName",
};

/**
 * Component for adding or editing a send item.
 */
// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "tools-send-add-edit",
  templateUrl: "send-add-edit.component.html",
  providers: [
    { provide: SendFormConfigService, useClass: DefaultSendFormConfigService },
    { provide: SendFormGenerationService, useClass: BrowserSendFormGenerationService },
  ],
  imports: [
    CommonModule,
    SearchModule,
    I18nPipe,
    FormsModule,
    ButtonModule,
    IconButtonModule,
    PopupPageComponent,
    PopupHeaderComponent,
    PopupFooterComponent,
    SendFormModule,
    AsyncActionsModule,
    CalloutComponent,
    PremiumTrialFeatureTileComponent,
    PremiumTrialIncludedLabelComponent,
  ],
})
export class SendAddEditComponent {
  protected readonly SendType = SendType;

  /**
   * The header text for the component.
   */
  headerText: string;

  /**
   * The configuration for the send form.
   */
  config: SendFormConfig;

  /**
   * Whether the Send is actively being edited
   */
  protected readonly editing = signal(false);

  private sendFormGenerationService = inject(SendFormGenerationService);
  private readonly configService = inject(ConfigService);
  private readonly premiumUpgradeNudgeService = inject(PremiumUpgradeNudgeService);
  private readonly logService = inject(LogService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly sendFormComponent = viewChild(SendFormComponent);
  readonly submitBtn = viewChild<ButtonComponent>("submitBtn");

  protected readonly disabledSendConfig = signal<{
    title: string;
    message: string;
    showMakeCopyButton: boolean;
  } | null>(null);

  constructor(
    private route: ActivatedRoute,
    private location: Location,
    private i18nService: I18nService,
    private addEditFormConfigService: SendFormConfigService,
    private sendApiService: SendApiService,
    private toastService: ToastService,
    private dialogService: DialogService,
    private router: Router,
    private sendFormService: SendFormService,
    private sendPolicyService: SendPolicyService,
  ) {
    this.subscribeToParams();
  }

  /**
   * Handles the event when the send is created.
   */
  async onSendCreated(send: SendView) {
    await this.router.navigate(["/send-created"], {
      queryParams: { sendId: send.id },
      replaceUrl: true,
    });
    return;
  }

  /**
   * Handles the event when the send is updated.
   */
  async onSendUpdated(updatedSendView: SendView) {
    await this.router.navigate(["/edit-send"], {
      queryParams: { sendId: updatedSendView.id, type: updatedSendView.type },
    });
  }

  deleteSend = async () => {
    const confirmed = await this.dialogService.openSimpleDialog({
      title: { key: "deleteSend" },
      content: { key: "deleteSendPermanentConfirmation" },
      type: "warning",
    });

    if (!confirmed) {
      return;
    }

    try {
      await this.sendApiService.delete(this.config.originalSend?.id);
    } catch (e) {
      this.toastService.showToast({
        variant: "error",
        title: null,
        message: e.message,
      });
      return;
    }

    this.location.back();

    this.toastService.showToast({
      variant: "success",
      title: null,
      message: this.i18nService.t("deletedSend"),
    });
  };

  /**
   * Opens the password generator dialog and sets the generated value on the password field.
   */
  async openGenerator() {
    const password = await this.sendFormGenerationService.generatePassword();
    if (password) {
      this.sendFormComponent()?.sendDetailsComponent()?.setGeneratedPassword(password);
    }
  }

  /**
   * Subscribes to the route query parameters and builds the configuration based on the parameters.
   */
  subscribeToParams(): void {
    this.route.queryParams
      .pipe(
        takeUntilDestroyed(),
        map((params) => new QueryParams(params)),
        switchMap(async (params) => {
          let mode: SendFormMode;
          if (params.sendId == null) {
            mode = "add";
          } else {
            mode = "edit";
          }
          const config = await this.addEditFormConfigService.buildConfig(
            mode,
            params.sendId,
            params.type,
          );
          return config;
        }),
      )
      .subscribe((config) => {
        this.config = config;
        void this.setSendDisabledConfig();
        this.editing.set(config.mode === "add");
        this.headerText = this.getHeaderText(config.mode, config.sendType);
        if (config.mode === "add" && config.sendType === SendType.File) {
          void this.showFileSendUpgradeNudge();
        }
      });
  }

  /**
   * Shows the Premium upgrade nudge over New file Send to a user without Premium. "Not now"
   * returns them to the Send list.
   */
  private async showFileSendUpgradeNudge(): Promise<void> {
    try {
      const upgradePathsEnabled = await this.configService.getFeatureFlag(
        FeatureFlag.PM42214_FeatureBasedUpgradePaths,
      );
      if (!upgradePathsEnabled || this.destroyRef.destroyed) {
        return;
      }
      await this.premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge(
        FILE_SEND_EXTENSION_NUDGE_OPTIONS,
        () => void this.navigateToSendListFromNudge(),
      );
    } catch (error: unknown) {
      this.logService.error("Failed to show the File Send upgrade nudge", error);
      this.toastService.showToast({
        variant: "error",
        message: this.i18nService.t("unexpectedError"),
      });
    }
  }

  private async navigateToSendListFromNudge(): Promise<void> {
    if (this.destroyRef.destroyed) {
      return;
    }
    try {
      await this.navigateToSendList();
    } catch (error: unknown) {
      this.logService.error(
        "Failed to return to the Send list from the File Send upgrade nudge",
        error,
      );
    }
  }

  async setSendDisabledConfig() {
    if (this.config.originalSend) {
      const sendDisabledReason = await this.sendPolicyService.sendDisabledReason(
        this.config.originalSend,
      );
      // We can make a copy of a disabled Send only if two conditions are met
      // 1. The Send doesn't violate the SendType restriction of the policy (if
      // Text Sends are disallowed we cannot make a new one for the copy)
      // 2. The Send is a Text Send (we can't attach existing files to new Sends)
      if (sendDisabledReason === SendDisabledReason.RestrictedType) {
        this.disabledSendConfig.set({
          title:
            this.config.originalSend.type === SendType.Text
              ? "orgDoesNotAllowTextSends"
              : "orgDoesNotAllowFileSends",
          message: "sendWillAutomaticallyExpire",
          // This branch violates condition 1 so we never allow copying
          showMakeCopyButton: false,
        });
      } else if (sendDisabledReason === SendDisabledReason.Other) {
        // This branch meets condition 1, so all we need to check is condition 2
        const showMakeCopyButton = this.config.originalSend?.type === SendType.Text;
        this.disabledSendConfig.set({
          title: "sendNotCompliantWithYourOrgsPolicy",
          message: showMakeCopyButton
            ? "sendDisabledNonCompliantBannerMessage"
            : "sendWillAutomaticallyExpire",
          showMakeCopyButton,
        });
      } else {
        this.disabledSendConfig.set(null);
      }
    } else {
      this.disabledSendConfig.set(null);
    }
  }

  /**
   * Gets the header text based on the mode and type.
   * @param mode The mode of the send form.
   * @param type The type of the send
   * @returns The header text.
   */
  private getHeaderText(mode: SendFormMode, type: SendType) {
    let sendAction: "view" | "edit" | "add" = "add";
    if (!this.editing()) {
      sendAction = "view";
    } else if (mode === "edit" || mode === "partial-edit") {
      sendAction = "edit";
    }
    const translation = {
      [SendType.Text]: {
        view: "viewTextSendHeader",
        edit: "editItemHeaderTextSendV2",
        add: "newItemHeaderTextSendV2",
      },
      [SendType.File]: {
        view: "viewFileSendHeader",
        edit: "editItemHeaderFileSendV2",
        add: "newItemHeaderFileSendV2",
      },
      [SendType.Item]: {
        view: "viewItem",
        edit: "editItem",
        add: "addItem",
      },
    };
    return this.i18nService.t(translation[type][sendAction]);
  }

  protected editSend() {
    this.editing.set(true);
    this.headerText = this.getHeaderText(this.config.mode, this.config.sendType);
  }

  protected async onCancelClick() {
    if (this.config.mode === "add") {
      await this.navigateToSendList();
    } else {
      this.editing.set(false);
      this.headerText = this.getHeaderText(this.config.mode, this.config.sendType);
    }
  }

  protected async onBackClick() {
    if (this.config.mode === "add" || !this.editing()) {
      await this.navigateToSendList();
    } else {
      await this.onCancelClick();
    }
  }

  /**
   * Navigates back to the Send list. If a file send's create/upload is still in flight, aborts
   * it first so a send doesn't survive this navigation — a no-op if nothing is in flight.
   */
  private async navigateToSendList() {
    this.sendFormService.abortPendingSubmission();
    await this.router.navigate(["tabs/send"]);
  }

  protected async makeCopy() {
    const originalSendView = this.sendFormService.originalSendView();
    if (!originalSendView) {
      return;
    }
    const hideEmailDisabled = await firstValueFrom(this.sendPolicyService.disableHideEmail$);
    const whoCanAccess = await firstValueFrom(this.sendPolicyService.whoCanAccess$);
    this.config = {
      areSendsAllowed: true,
      mode: "add",
      sendType: originalSendView.type,
      originalSend: null,
      presetSendFields: {
        name: originalSendView.name,
        text: originalSendView.text,
        maxAccessCount: originalSendView.maxAccessCount,
        hideEmail: !hideEmailDisabled && originalSendView.hideEmail,
        notes: originalSendView.notes,
        authType:
          whoCanAccess === WhoCanAccessType.SpecificPeople
            ? AuthType.Email
            : whoCanAccess === WhoCanAccessType.PasswordProtected
              ? AuthType.Password
              : AuthType.None,
      },
    };
    await this.setSendDisabledConfig();
    this.editSend();
  }

  protected async onGoToItem(cipherId: string) {
    await this.router.navigate(["/view-cipher"], { queryParams: { cipherId } });
  }
}
