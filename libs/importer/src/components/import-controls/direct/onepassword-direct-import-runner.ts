import { Injectable, inject } from "@angular/core";
import { FormControl } from "@angular/forms";

import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { ToastService } from "@bitwarden/components";

import { OnePasswordAccountDetails, OnePasswordSignIn } from "../../../models";
import {
  OnePasswordErrorField,
  OnePasswordImportSummary,
  OnePasswordSignInDomain,
  onePasswordErrorDisplay,
  onePasswordErrorLogName,
} from "../../../sdk";
import {
  ImportStagingServiceAbstraction,
  ImportUpgradeServiceAbstraction,
  OnePasswordStepReturn,
  StagedImport,
} from "../../../services";
import {
  OnePasswordSsoBrowser,
  OnePasswordSsoSignInClosedError,
} from "../../onepassword/onepassword-sso-browser";
import { FinishedImportOutcome, ImportOutcome } from "../import-outcome";

import {
  OnePasswordAuthSession,
  OnePasswordCredentialsRejection,
} from "./onepassword/onepassword-auth-session";
import { OnePasswordInlineAuthUi } from "./onepassword/onepassword-inline-auth-ui";

export interface OnePasswordAccountControls {
  email: FormControl<string | null>;
  subdomain: FormControl<string | null>;
  domain: FormControl<OnePasswordSignInDomain | null>;
}

/** Thrown by `runStaged` once the account is handed back to the step that collects it. */
export class ReturnedToOnePasswordStep extends Error {
  constructor() {
    super("The 1Password import returned to the account step.");
    this.name = "ReturnedToOnePasswordStep";
  }
}

type Attempt =
  | { kind: "imported"; summary: OnePasswordImportSummary }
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
  private readonly stagingService = inject(ImportStagingServiceAbstraction);
  private readonly ui = inject(OnePasswordInlineAuthUi);
  private readonly ssoBrowser = inject(OnePasswordSsoBrowser);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly toastService = inject(ToastService);

  /**
   * Step 2: finds out how the account signs in, asks for the Secret Key and password, then imports
   * now or stages the account for the location step. `resume` skips the lookup after the location
   * step handed a refused Secret Key and password back.
   */
  async run(
    controls: OnePasswordAccountControls,
    hooks: { stagesImport: boolean; stage: (staged: StagedImport) => ImportOutcome },
    resume?: { secretKey: string; rejection: OnePasswordCredentialsRejection },
  ): Promise<ImportOutcome> {
    // Captured now: a later import replaces the current session, and this one must not read it.
    const session = this.ui.session;
    const account = accountFrom(controls);

    let method: OnePasswordSignIn["method"] | undefined = "password";
    if (resume == null) {
      method = await this.signInMethod(account, controls);
      if (method == null || session.userLeft) {
        return { kind: "cancelled" };
      }
    }

    if (method === "sso") {
      if (hooks.stagesImport) {
        return hooks.stage({ kind: "onepassword", account, signIn: { method: "sso" } });
      }
      return this.finishAttempt(
        await this.attempt(session, account, { method: "sso" }, undefined, undefined, false),
        controls,
      );
    }

    let secretKey = resume?.secretKey ?? "";
    let rejection = resume?.rejection;
    for (;;) {
      const entered = await session.askCredentials({
        secretKey,
        rejection: this.shownRejection(rejection),
      });
      if (entered == null) {
        return { kind: "cancelled" };
      }
      if (hooks.stagesImport) {
        return hooks.stage({
          kind: "onepassword",
          account,
          signIn: { method: "password", ...entered },
        });
      }

      const result = await this.attempt(
        session,
        account,
        { method: "password", ...entered },
        undefined,
        undefined,
        false,
      );
      if (result.kind !== "credentialsRejected") {
        return this.finishAttempt(result, controls);
      }
      // The Secret Key is kept for another try; the password is not.
      secretKey = entered.secretKey;
      rejection = result.rejection;
    }
  }

  /**
   * The location step: imports the staged account into the chosen location. Resolves with
   * `undefined` when nothing was imported and the user stays on the step. A refusal the user can
   * correct hands the account back to step 2 and throws `ReturnedToOnePasswordStep`.
   */
  async runStaged(
    staged: Extract<StagedImport, { kind: "onepassword" }>,
    organizationId: OrganizationId | undefined,
    target: CollectionView | undefined,
    canAccessImportExport: boolean,
  ): Promise<FinishedImportOutcome | undefined> {
    const result = await this.attempt(
      this.ui.session,
      staged.account,
      staged.signIn,
      organizationId,
      target,
      canAccessImportExport,
    );
    switch (result.kind) {
      case "imported":
        return this.imported(result.summary);
      case "credentialsRejected":
        if (staged.signIn.method !== "password") {
          return undefined;
        }
        this.returnToStep2({
          account: staged.account,
          error: {
            screen: "credentials",
            secretKey: staged.signIn.secretKey,
            rejection: result.rejection,
          },
        });
        throw new ReturnedToOnePasswordStep();
      case "accountRejected":
        this.returnToStep2({
          account: staged.account,
          error: { screen: "account", field: result.field, message: result.message },
        });
        throw new ReturnedToOnePasswordStep();
      default:
        return undefined;
    }
  }

  private returnToStep2(state: OnePasswordStepReturn): void {
    this.stagingService.returnToOnePasswordStep(state);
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

  /** Signs in and imports. Everything the user can act on comes back typed; the rest is shown. */
  private async attempt(
    session: OnePasswordAuthSession,
    account: OnePasswordAccountDetails,
    signIn: OnePasswordSignIn,
    organizationId: OrganizationId | undefined,
    target: CollectionView | undefined,
    canAccessImportExport: boolean,
  ): Promise<Attempt> {
    const signInAddress = { subdomain: account.subdomain, domain: account.domain };
    session.markSigningIn();
    try {
      const summary =
        signIn.method === "sso"
          ? await this.importService.importOnePasswordSso(
              {
                credentials: { username: account.email, sign_in_address: signInAddress },
                ui: session.ssoUi,
              },
              organizationId,
              target,
              canAccessImportExport,
            )
          : await this.importService.importOnePassword(
              {
                credentials: {
                  username: account.email,
                  password: signIn.password,
                  account_key: signIn.secretKey.trim(),
                  sign_in_address: signInAddress,
                },
                twoFactorUi: session.twoFactorUi,
              },
              organizationId,
              target,
              canAccessImportExport,
            );
      return { kind: "imported", summary };
    } catch (error) {
      return this.failure(session, error, signIn);
    }
  }

  private failure(
    session: OnePasswordAuthSession,
    thrown: unknown,
    signIn: OnePasswordSignIn,
  ): Attempt {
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

  private finishAttempt(result: Attempt, controls: OnePasswordAccountControls): ImportOutcome {
    switch (result.kind) {
      case "imported":
        return this.imported(result.summary);
      case "accountRejected":
        this.markField(
          result.field === "email" ? controls.email : controls.subdomain,
          result.message,
        );
        return { kind: "cancelled" };
      default:
        return { kind: "cancelled" };
    }
  }

  private imported(summary: OnePasswordImportSummary): FinishedImportOutcome {
    // The SDK reports what it could not read rather than failing the whole import, so a partial
    // import is not mistaken for a complete one.
    const skipped = summary.skipped_vaults.length + summary.skipped_items.length;
    if (skipped > 0) {
      this.toastService.showToast({
        variant: "warning",
        title: undefined,
        message: this.i18nService.t("onePasswordPartialImport", skipped.toString()),
      });
    }
    return { kind: "importedWithSdk", sdkSummary: summary.imported };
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
