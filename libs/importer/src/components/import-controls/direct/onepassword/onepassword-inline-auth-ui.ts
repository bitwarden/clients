import { Injectable, computed, inject, signal } from "@angular/core";

import { OnePasswordSsoBrowser } from "../../../onepassword/onepassword-sso-browser";

import {
  OnePasswordAuthSession,
  OnePasswordEnteredCredentials,
  OnePasswordInlineStage,
} from "./onepassword-auth-session";

export type {
  OnePasswordCredentialsRejection,
  OnePasswordEnteredCredentials,
  OnePasswordInlineStage,
} from "./onepassword-auth-session";

/** A prompt the card can render. Looking up and signing in are busy states over a screen. */
export type OnePasswordInlineScreen = Exclude<
  OnePasswordInlineStage,
  { kind: "lookup" } | { kind: "signingIn" }
>;

/** Shows 1Password's login prompts in the import card instead of dialogs. It owns what the card
 *  displays; each import runs through its own `OnePasswordAuthSession`, and only the current
 *  session can change the display. */
@Injectable()
export class OnePasswordInlineAuthUi {
  private readonly ssoBrowser = inject(OnePasswordSsoBrowser);

  private readonly _stage = signal<OnePasswordInlineStage>({ kind: "idle" });
  readonly stage = this._stage.asReadonly();

  // The screen stays up while a request is in flight; the Continue button shows the busy state.
  private readonly _screen = signal<OnePasswordInlineScreen>({ kind: "idle" });
  readonly screen = this._screen.asReadonly();

  readonly busy = computed(() => {
    const kind = this.stage().kind;
    return kind === "lookup" || kind === "signingIn";
  });

  readonly loginActive = computed(() => this.stage().kind !== "idle");

  // The import is running with no prompt to cancel, so there is no way to leave.
  readonly importing = computed(() => this.stage().kind === "signingIn");

  // The card is waiting on 1Password or the identity provider rather than the user, so Continue
  // has no input.
  readonly waiting = computed(() => {
    const stage = this.stage();
    return (
      stage.kind === "lookup" ||
      stage.kind === "signingIn" ||
      stage.kind === "ssoLogin" ||
      (stage.kind === "ssoCode" && stage.held === true)
    );
  });

  /** The card header's subtitle for the screen showing; null keeps the default one. */
  readonly subtitleKey = computed<string | null>(() => {
    switch (this.screen().kind) {
      case "credentials":
        return "onePasswordLoginSecretKeyAndPasswordDesc";
      case "code":
        return "onePasswordLoginCodeDesc";
      case "ssoCode":
        return "onePasswordSsoVerifyInPendingSignIns";
      default:
        return null;
    }
  });

  private current: OnePasswordAuthSession | undefined;
  private answerer: (() => void) | undefined;

  /** The import in progress. Created on first use for callers that skip `begin()`. */
  get session(): OnePasswordAuthSession {
    return this.current ?? this.create();
  }

  /** Starts an import, cancelling whichever one was still running. */
  begin(): OnePasswordAuthSession {
    this.current?.leave();
    const session = this.create();
    this._screen.set({ kind: "idle" });
    this._stage.set({ kind: "lookup" });
    return session;
  }

  /** Ends `session`'s display. A superseded session can't blank the import that replaced it. */
  end(session: OnePasswordAuthSession): void {
    if (this.current === session) {
      this.setStage({ kind: "idle" });
    }
  }

  /** Cancels the import and clears the card at once. */
  leave(): void {
    const session = this.current;
    this.current = undefined;
    this.setStage({ kind: "idle" });
    session?.leave();
  }

  /** The login card registers how to answer its current prompt from its own form. */
  registerAnswerer(answerer: (() => void) | undefined): void {
    this.answerer = answerer;
  }

  /** Answers the prompt that is showing; Continue lands here during a login. */
  answer(): void {
    this.answerer?.();
  }

  submitCredentials(entered: OnePasswordEnteredCredentials): void {
    this.current?.submitCredentials(entered);
  }

  submitCode(code: string): void {
    this.current?.submitCode(code);
  }

  private create(): OnePasswordAuthSession {
    const session = new OnePasswordAuthSession(
      (shown, stage) => this.show(shown, stage),
      this.ssoBrowser,
    );
    this.current = session;
    return session;
  }

  private show(session: OnePasswordAuthSession, stage: OnePasswordInlineStage): void {
    if (this.current === session) {
      this.setStage(stage);
    }
  }

  private setStage(stage: OnePasswordInlineStage): void {
    this._stage.set(stage);
    if (stage.kind !== "lookup" && stage.kind !== "signingIn") {
      this._screen.set(stage);
    }
  }
}
