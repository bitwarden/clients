import {
  OnePasswordSsoEnrollment,
  OnePasswordSsoUi,
  OnePasswordTwoFactorUi,
} from "../../../../sdk";
import { OnePasswordSsoBrowser } from "../../../onepassword/onepassword-sso-browser";

export interface OnePasswordEnteredCredentials {
  secretKey: string;
  password: string;
}

/** Why 1Password refused the Secret Key and password. `field` is set when it says which is wrong. */
export interface OnePasswordCredentialsRejection {
  field?: "secretKey";
  message: string;
}

/** `lookup`: asking 1Password how the account signs in. `signingIn`: the import is running with no
 *  prompt open, which can't be cancelled. */
export type OnePasswordInlineStage =
  | { kind: "idle" }
  | { kind: "lookup" }
  | { kind: "credentials"; secretKey: string; rejection?: OnePasswordCredentialsRejection }
  | { kind: "signingIn" }
  | { kind: "code"; previousCodeRejected: boolean }
  | { kind: "ssoLogin" }
  | { kind: "ssoCode"; previousCodeRejected: boolean };

/** What the SDK gets when the user has left: an enrollment that is called off before it begins. */
const canceledEnrollment: OnePasswordSsoEnrollment = {
  cancelled: () => Promise.resolve(),
  updateStatus: () => Promise.resolve(),
  provideVerificationCode: () => Promise.resolve(undefined),
  endEnrollment: () => Promise.resolve(),
};

/** One 1Password import's conversation with the user. State is per session, so a cancelled import
 *  that is still unwinding can never prompt inside one started after it. */
export class OnePasswordAuthSession {
  private credentialsAnswer:
    ((entered: OnePasswordEnteredCredentials | undefined) => void) | undefined;
  private codeAnswer: ((code: string | undefined) => void) | undefined;
  private ssoEnrollmentShown = false;
  private ssoCodeRequested = false;
  private ssoCodeTooEarly = false;
  private cancelEnrollment: () => void = () => undefined;
  private ssoLoginFailure: { error: unknown } | undefined;
  private _userLeft = false;
  private _twoFactorShown = false;

  constructor(
    private readonly show: (session: OnePasswordAuthSession, stage: OnePasswordInlineStage) => void,
    private readonly ssoBrowser: OnePasswordSsoBrowser,
  ) {}

  get userLeft(): boolean {
    return this._userLeft;
  }

  /** Whether the two-step code prompt opened, after which the Secret Key and password are behind it. */
  get twoFactorShown(): boolean {
    return this._twoFactorShown;
  }

  /** The enrollment stopped on a code sent before 1Password asked for it, which the SDK takes for
   *  a cancel. */
  get enrollmentFailed(): boolean {
    return this.ssoCodeTooEarly;
  }

  /** The SDK takes a failed browser step for a canceled one, so the failure is kept to throw. */
  takeSsoLoginFailure(): { error: unknown } | undefined {
    const failure = this.ssoLoginFailure;
    this.ssoLoginFailure = undefined;
    return failure;
  }

  /** Cancels the import from wherever it waits: the open prompt or the SSO sign-in. */
  leave(): void {
    this._userLeft = true;
    this.answerCredentials(undefined);
    this.answerCode(undefined);
    this.cancelEnrollment();
    this.ssoBrowser.cancel();
  }

  markSigningIn(): void {
    this.show(this, { kind: "signingIn" });
  }

  askCredentials(prefill: {
    secretKey: string;
    rejection?: OnePasswordCredentialsRejection;
  }): Promise<OnePasswordEnteredCredentials | undefined> {
    if (this._userLeft) {
      return Promise.resolve(undefined);
    }
    return new Promise((resolve) => {
      this.credentialsAnswer = resolve;
      this.show(this, { kind: "credentials", ...prefill });
    });
  }

  submitCredentials(entered: OnePasswordEnteredCredentials): void {
    if (this.credentialsAnswer == null) {
      return;
    }
    this.show(this, { kind: "signingIn" });
    this.answerCredentials(entered);
  }

  submitCode(code: string): void {
    if (this.codeAnswer == null) {
      // The other device shows the code once it approves this one, so an earlier one is wrong.
      if (this.ssoEnrollmentShown && !this.ssoCodeRequested) {
        this.ssoCodeTooEarly = true;
        this.show(this, { kind: "signingIn" });
        this.cancelEnrollment();
      }
      return;
    }
    this.show(this, { kind: "signingIn" });
    this.answerCode(code);
  }

  readonly twoFactorUi: OnePasswordTwoFactorUi = {
    provideTotp: (attempt) => {
      if (this._userLeft) {
        return Promise.resolve(undefined);
      }
      this._twoFactorShown = true;
      return new Promise((resolve) => {
        this.codeAnswer = resolve;
        this.show(this, { kind: "code", previousCodeRejected: attempt > 0 });
      });
    },
  };

  readonly ssoUi: OnePasswordSsoUi = {
    performSsoLogin: async (ssoLoginUrl, redirectTo) => {
      if (this._userLeft) {
        return undefined;
      }
      this.show(this, { kind: "ssoLogin" });
      try {
        return await this.ssoBrowser.login(ssoLoginUrl, redirectTo);
      } catch (error) {
        this.ssoLoginFailure = { error };
        return undefined;
      } finally {
        if (!this._userLeft) {
          this.show(this, { kind: "signingIn" });
        }
      }
    },
    beginSsoEnrollment: () => Promise.resolve(this.beginEnrollment()),
  };

  private beginEnrollment(): OnePasswordSsoEnrollment {
    if (this._userLeft) {
      return canceledEnrollment;
    }
    const cancellation = new Promise<void>((resolve) => (this.cancelEnrollment = resolve));
    this.ssoEnrollmentShown = true;
    this.ssoCodeRequested = false;
    this.show(this, { kind: "ssoCode", previousCodeRejected: false });
    return {
      cancelled: () => cancellation,
      updateStatus: () => Promise.resolve(),
      provideVerificationCode: (attempt) => {
        if (this._userLeft) {
          return Promise.resolve(undefined);
        }
        this.ssoCodeRequested = true;
        return new Promise((resolve) => {
          this.codeAnswer = resolve;
          if (attempt > 0) {
            this.show(this, { kind: "ssoCode", previousCodeRejected: true });
          }
        });
      },
      // Settling the cancellation is what releases it once the enrollment is over.
      endEnrollment: () => {
        this.ssoEnrollmentShown = false;
        this.cancelEnrollment();
        return Promise.resolve();
      },
    };
  }

  private answerCredentials(entered: OnePasswordEnteredCredentials | undefined): void {
    const answer = this.credentialsAnswer;
    this.credentialsAnswer = undefined;
    answer?.(entered);
  }

  private answerCode(code: string | undefined): void {
    const answer = this.codeAnswer;
    this.codeAnswer = undefined;
    answer?.(code);
  }
}
