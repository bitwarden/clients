import { Injectable, inject } from "@angular/core";
import { FormControl } from "@angular/forms";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ToastService } from "@bitwarden/components";

import { OnePasswordAccountDetails, OnePasswordSignIn } from "../../../models";
import {
  OnePasswordErrorField,
  OnePasswordSignInDomain,
  OpenedOnePasswordAccount,
  onePasswordErrorDisplay,
  onePasswordErrorLogName,
} from "../../../sdk";
import { ImportUpgradeServiceAbstraction, StagedImport } from "../../../services";
import {
  OnePasswordSsoBrowser,
  OnePasswordSsoSignInClosedError,
} from "../../onepassword/onepassword-sso-browser";
import { ImportOutcome } from "../import-outcome";

import {
  OnePasswordAuthSession,
  OnePasswordCredentialsRejection,
} from "./onepassword/onepassword-auth-session";
import { OnePasswordInlineAuthUi } from "./onepassword/onepassword-inline-auth-ui";
import { OnePasswordSubmitter } from "./onepassword-submitter";

export interface OnePasswordAccountControls {
  email: FormControl<string | null>;
  subdomain: FormControl<string | null>;
  domain: FormControl<OnePasswordSignInDomain | null>;
}

type Opening =
  | { kind: "opened"; opened: OpenedOnePasswordAccount }
  | { kind: "cancelled" }
  | { kind: "credentialsRejected"; rejection: OnePasswordCredentialsRejection }
  | { kind: "accountRejected"; field: "email" | "signInAddress"; message: string }
  /** Shown to the user already. */
  | { kind: "failed" };

interface ErrorDescription {
  field?: OnePasswordErrorField;
  message: string;
}

/** Runs a direct 1Password import in the upgraded import card. The merged
 *  `OnePasswordDirectImportService` asks for everything in dialogs; this one asks in the card and
 *  leaves that service alone. */
@Injectable()
export class OnePasswordDirectImportRunner {
  private readonly importService = inject(ImportUpgradeServiceAbstraction);
  private readonly submitter = inject(OnePasswordSubmitter);
  private readonly ui = inject(OnePasswordInlineAuthUi);
  private readonly ssoBrowser = inject(OnePasswordSsoBrowser);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly toastService = inject(ToastService);

  /**
   * Step 2: finds out how the account signs in, asks for the Secret Key and password if it needs
   * them, signs in and downloads the account, then imports it now or stages it for the location
   * step.
   */
  async run(
    controls: OnePasswordAccountControls,
    hooks: { stagesImport: boolean; stage: (staged: StagedImport) => ImportOutcome },
  ): Promise<ImportOutcome> {
    // Captured now: a later import replaces the current session, and this one must not read it.
    const session = this.ui.session;
    const account = accountFrom(controls);

    const method = await this.signInMethod(account, controls);
    if (method == null || session.userLeft) {
      return { kind: "cancelled" };
    }

    const opening =
      method === "sso"
        ? await this.open(session, account, { method: "sso" })
        : await this.openWithPassword(session, account);

    switch (opening.kind) {
      case "opened": {
        const { opened } = opening;
        if (session.userLeft) {
          opened.release();
          return { kind: "cancelled" };
        }
        this.warnIfPartial(opened);
        if (hooks.stagesImport) {
          return hooks.stage({ kind: "onepassword", account, opened });
        }
        session.markSigningIn();
        const outcome = await this.submitter.submit(opened, undefined, undefined, false);
        if (outcome == null) {
          opened.release();
          return { kind: "cancelled" };
        }
        return outcome;
      }
      case "accountRejected":
        this.markField(
          opening.field === "email" ? controls.email : controls.subdomain,
          opening.message,
        );
        return { kind: "cancelled" };
      default:
        return { kind: "cancelled" };
    }
  }

  /** Asks for the Secret Key and password until the account opens or the user gives up. */
  private async openWithPassword(
    session: OnePasswordAuthSession,
    account: OnePasswordAccountDetails,
  ): Promise<Opening> {
    let secretKey = "";
    let rejection: OnePasswordCredentialsRejection | undefined;
    for (;;) {
      const entered = await session.askCredentials({
        secretKey,
        rejection: this.shownRejection(rejection),
      });
      if (entered == null) {
        return { kind: "cancelled" };
      }
      const result = await this.open(session, account, { method: "password", ...entered });
      if (result.kind !== "credentialsRejected") {
        return result;
      }
      // The Secret Key is kept for another try; the password is not.
      secretKey = entered.secretKey;
      rejection = result.rejection;
    }
  }

  private async signInMethod(
    account: OnePasswordAccountDetails,
    controls: OnePasswordAccountControls,
  ): Promise<OnePasswordSignIn["method"] | undefined> {
    try {
      const offered = await this.importService.onePasswordSignInMethods(account.email, {
        subdomain: account.subdomain,
        domain: account.domain,
      });
      // An account that offers both is imported with the password, which needs no device approval.
      if (offered.password) {
        return "password";
      }
      if (offered.sso && this.ssoBrowser.supported) {
        return "sso";
      }
      this.markField(
        controls.email,
        this.i18nService.t(
          this.ssoBrowser.supported
            ? "onePasswordUnsupportedSignIn"
            : "onePasswordOnlyPasswordLoginTryAgain",
        ),
      );
    } catch (error) {
      this.logService.error(`1Password importer error: ${onePasswordErrorLogName(error)}`);
      const description = this.describe(error);
      if (description?.field === "email") {
        this.markField(controls.email, description.message);
      } else if (description?.field === "signInAddress") {
        this.markField(controls.subdomain, description.message);
      } else if (description != null) {
        this.toast(description.message);
      }
    }
    return undefined;
  }

  /** Signs in and downloads the account. Everything the user can act on comes back typed; the rest
   *  is shown. */
  private async open(
    session: OnePasswordAuthSession,
    account: OnePasswordAccountDetails,
    signIn: OnePasswordSignIn,
  ): Promise<Opening> {
    const signInAddress = { subdomain: account.subdomain, domain: account.domain };
    session.markSigningIn();
    try {
      const opened =
        signIn.method === "sso"
          ? await this.importService.openOnePasswordSso({
              credentials: { username: account.email, sign_in_address: signInAddress },
              ui: session.ssoUi,
            })
          : await this.importService.openOnePassword({
              credentials: {
                username: account.email,
                password: signIn.password,
                account_key: signIn.secretKey.trim(),
                sign_in_address: signInAddress,
              },
              twoFactorUi: session.twoFactorUi,
            });
      return { kind: "opened", opened };
    } catch (error) {
      return this.failure(session, error, signIn);
    }
  }

  private failure(
    session: OnePasswordAuthSession,
    thrown: unknown,
    signIn: OnePasswordSignIn,
  ): Opening {
    let error = thrown;
    // The SDK takes a failed browser step for a canceled one, so the failure is kept to show.
    const ssoFailure = session.takeSsoLoginFailure();
    if (ssoFailure != null) {
      error = ssoFailure.error;
    } else if (session.enrollmentFailed) {
      error = new Error("The verification code was sent before 1Password asked for it.");
    } else if (session.userLeft) {
      return { kind: "cancelled" };
    }

    this.logService.error(`1Password importer error: ${onePasswordErrorLogName(error)}`);
    const description = this.describe(error);
    if (description == null) {
      return { kind: "cancelled" };
    }
    const { field, message } = description;
    // Once the two-step code prompt takes over, the Secret Key and password are behind it.
    if (
      signIn.method === "password" &&
      !session.twoFactorShown &&
      (field === "secretKey" || field === "secretKeyAndPassword")
    ) {
      return {
        kind: "credentialsRejected",
        rejection: { field: field === "secretKey" ? "secretKey" : undefined, message },
      };
    }
    if (field === "email" || field === "signInAddress") {
      return { kind: "accountRejected", field, message };
    }
    this.toast(message);
    return { kind: "failed" };
  }

  /** The SDK reports what it could not read rather than failing the whole import, so a partial
   *  import is not mistaken for a complete one. Known as soon as the account is downloaded. */
  private warnIfPartial(opened: OpenedOnePasswordAccount): void {
    if (opened.skippedCount > 0) {
      this.toastService.showToast({
        variant: "warning",
        title: undefined,
        message: this.i18nService.t("onePasswordPartialImport", opened.skippedCount.toString()),
      });
    }
  }

  /** Marks a refusal on its field when 1Password named one; otherwise the message is a toast. */
  private shownRejection(
    rejection: OnePasswordCredentialsRejection | undefined,
  ): OnePasswordCredentialsRejection | undefined {
    if (rejection != null && rejection.field == null) {
      this.toast(rejection.message);
      return undefined;
    }
    return rejection;
  }

  private describe(error: unknown): ErrorDescription | undefined {
    if (error instanceof OnePasswordSsoSignInClosedError) {
      return { message: this.i18nService.t("onePasswordSsoSignInClosed") };
    }
    const display = onePasswordErrorDisplay(error);
    if (display == null) {
      return undefined;
    }
    return { field: display.field, message: this.i18nService.t(display.messageKey) };
  }

  private markField(control: FormControl<unknown>, message: string): void {
    control.setErrors({ errors: { message } });
    control.markAsTouched();
  }

  private toast(message: string): void {
    this.toastService.showToast({ variant: "error", title: undefined, message });
  }
}

function accountFrom(controls: OnePasswordAccountControls): OnePasswordAccountDetails {
  return {
    email: (controls.email.value ?? "").trim(),
    subdomain: (controls.subdomain.value ?? "").trim(),
    domain: controls.domain.value ?? "Global",
  };
}
