import { CommonModule } from "@angular/common";
import { Component, Inject } from "@angular/core";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";

import {
  DIALOG_DATA,
  DialogRef,
  AsyncActionsModule,
  ButtonModule,
  DialogModule,
  FormFieldModule,
  IconButtonModule,
  DialogService,
  CalloutModule,
  TypographyModule,
  BitwardenIcon,
  BadgeModule,
  CardComponent,
  DisclosureComponent,
  DisclosureTriggerForDirective,
  IconModule,
  LinkModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

export interface ApproveSshRequestParams {
  cipherName: string;
  applicationName: string;
  isAgentForwarding: boolean;
  action: string;
  keyFingerprint?: string;
  publicKey?: string;
  hostFingerprint?: string;
}

export interface ApproveSshRequestDetails {
  keyFingerprint?: string;
  publicKey?: string;
  hostFingerprint?: string;
}

const ACTION_DETAILS: Record<string, { icon: BitwardenIcon; summaryKey: string }> = {
  sshkeyApprovalActionLogin: { icon: "bwi-sign-in", summaryKey: "sshkeyApprovalSummaryLogin" },
  sshkeyApprovalActionGitSign: { icon: "bwi-pencil-square", summaryKey: "sshkeyApprovalSummaryGitSign" },
  sshkeyApprovalActionSign: { icon: "bwi-pencil-square", summaryKey: "sshkeyApprovalSummarySign" },
};

const KEY_TYPES: Record<string, string> = {
  "ssh-ed25519": "Ed25519",
  "ssh-rsa": "RSA",
  "ssh-dss": "DSA",
};

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-approve-ssh-request",
  templateUrl: "approve-ssh-request.html",
  imports: [
    DialogModule,
    CommonModule,
    I18nPipe,
    ButtonModule,
    IconButtonModule,
    ReactiveFormsModule,
    AsyncActionsModule,
    FormFieldModule,
    CalloutModule,
    TypographyModule,
    BadgeModule,
    CardComponent,
    DisclosureComponent,
    DisclosureTriggerForDirective,
    IconModule,
    LinkModule,
  ],
})
export class ApproveSshRequestComponent {
  approveSshRequestForm = this.formBuilder.group({});

  protected readonly keyId = "approve-ssh-request_key-heading";
  protected readonly requesterId = "approve-ssh-request_requester-heading";
  protected readonly canDoId = "approve-ssh-request_can-do-heading";

  protected readonly actionIcon = this.actionDetails.icon;
  protected readonly summaryKey = this.actionDetails.summaryKey;
  protected readonly keyType = ApproveSshRequestComponent.keyTypeOf(this.params.publicKey);

  constructor(
    @Inject(DIALOG_DATA) protected params: ApproveSshRequestParams,
    private dialogRef: DialogRef<boolean>,
    private formBuilder: FormBuilder,
  ) {}

  private get actionDetails() {
    return ACTION_DETAILS[this.params.action] ?? ACTION_DETAILS.sshkeyApprovalActionLogin;
  }

  private static keyTypeOf(publicKey?: string): string | undefined {
    const algorithm = publicKey?.trim().split(/\s+/)[0];
    if (!algorithm) {
      return undefined;
    }
    if (algorithm.startsWith("ecdsa-")) {
      return "ECDSA";
    }
    return KEY_TYPES[algorithm];
  }

  static open(
    dialogService: DialogService,
    cipherName: string,
    applicationName: string,
    isAgentForwarding: boolean,
    namespace: string,
    details: ApproveSshRequestDetails = {},
  ) {
    let actioni18nKey = "sshkeyApprovalActionLogin";
    if (namespace === "git") {
      actioni18nKey = "sshkeyApprovalActionGitSign";
    } else if (namespace != null && namespace != "") {
      actioni18nKey = "sshkeyApprovalActionSign";
    }

    return dialogService.open<boolean, ApproveSshRequestParams>(ApproveSshRequestComponent, {
      data: {
        cipherName,
        applicationName,
        isAgentForwarding,
        action: actioni18nKey,
        ...details,
      },
    });
  }

  submit = async () => {
    await this.dialogRef.close(true);
  };
}
