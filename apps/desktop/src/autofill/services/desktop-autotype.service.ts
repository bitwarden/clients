import { Injectable, OnDestroy } from "@angular/core";
import {
  catchError,
  combineLatest,
  concatMap,
  defer,
  distinctUntilChanged,
  EMPTY,
  filter,
  firstValueFrom,
  map,
  Observable,
  of,
  startWith,
  Subject,
  switchMap,
  takeUntil,
  tap,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { getOptionalUserId } from "@bitwarden/common/auth/services/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { AutotypeFeatureFlagState } from "@bitwarden/common/desktop-native/enums/autotype-feature-flag-state.enum";
import { isAutotypeGaShortcut } from "@bitwarden/common/desktop-native/models/autotype-ga-policy.data";
import { autotypeFeatureFlagStateForUser$ } from "@bitwarden/common/desktop-native/services/autotype-feature-flags";
import { DeviceType } from "@bitwarden/common/enums";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { IpcService } from "@bitwarden/common/platform/ipc";
import {
  AUTOTYPE_SETTINGS_DISK,
  SingleUserState,
  StateProvider,
  UserKeyDefinition,
} from "@bitwarden/common/platform/state";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LogService } from "@bitwarden/logging";
import {
  AutotypeCredentials,
  AutotypeRenderDriver,
  AutotypeRunningApp,
  autotypeRequestSetEnabled,
  autotypeRequestSetKeyboardShortcut,
  registerAutotypeRenderHandlers,
} from "@bitwarden/sdk-internal";

import { DEFAULT_KEYBOARD_SHORTCUT } from "../models/main-autotype-keyboard-shortcut";

import { AutotypeMatchCounts, findAutotypeLogin } from "./autotype-matching";
import { DesktopAutotypeGaPolicyService } from "./desktop-autotype-ga-policy.service";

/**
 * How long to wait for the main process to apply each Autotype request. The SDK requests have no
 * timeout of their own, and a request that never ends would hold up every later state.
 */
export const AUTOTYPE_IPC_TIMEOUT_MS = 5_000;

/*
  The storage key definition for whether the user's local Autotype GA
  setting is enabled or not. Stored per account.
*/
export const AUTOTYPE_GA_ENABLED = new UserKeyDefinition<boolean | null>(
  AUTOTYPE_SETTINGS_DISK,
  "autotypeGaEnabled",
  {
    deserializer: (b) => b,
    clearOn: [], // User setting, no need to clear
  },
);

/*
  The storage key definition for the keyboard shortcut used to activate
  Autotype GA. Stored per account.

  Valid shortcut keys: one or two of Control, Alt and Super, then one letter A - Z.

  See Electron keyboard shortcut docs for more info:
  https://www.electronjs.org/docs/latest/tutorial/keyboard-shortcuts
*/
export const AUTOTYPE_GA_KEYBOARD_SHORTCUT = new UserKeyDefinition<string[]>(
  AUTOTYPE_SETTINGS_DISK,
  "autotypeGaKeyboardShortcut",
  {
    deserializer: (b) => b,
    clearOn: [], // User setting, no need to clear
  },
);

export type Result<T, E = Error> = [E, null] | [null, T];

/**
 * Whether Autotype GA is on for an account, and the keyboard shortcut it uses. The main process
 * registers the shortcut with the operating system only while `enabled` is true.
 */
export type AutotypeState = {
  enabled: boolean;
  keyboardShortcut: string[];
};

/** Autotype is off. The main process registers no shortcut while off, so this one is unused. */
const OFF: AutotypeState = Object.freeze({
  enabled: false,
  keyboardShortcut: DEFAULT_KEYBOARD_SHORTCUT,
});

/**
 * Whether two states need the same thing from the main process. Every "off" is the same, because
 * nothing is registered while off. Two "on" states are the same only when their shortcuts have the
 * same keys in the same order.
 */
function sameState(a: AutotypeState, b: AutotypeState): boolean {
  if (!a.enabled || !b.enabled) {
    return a.enabled === b.enabled;
  }

  return (
    a.keyboardShortcut.length === b.keyboardShortcut.length &&
    a.keyboardShortcut.every((key, index) => key === b.keyboardShortcut[index])
  );
}

/** Describes a state in the dev logs */
function describeState(state: AutotypeState): string {
  return state.enabled ? `on with ${state.keyboardShortcut.join("+")}` : "off";
}

/** Describes how a login was found, in the dev logs. Counts only, never names or IDs. */
function describeMatchCounts(counts: AutotypeMatchCounts): string {
  const { skipped } = counts;
  return (
    `${counts.eligible} eligible logins of ${counts.items} items ` +
    `(skipped: ${skipped.notALogin} not a login, ${skipped.deletedOrArchived} deleted or archived, ` +
    `${skipped.reprompt} reprompt, ${skipped.hiddenPassword} hidden password, ` +
    `${skipped.incomplete} incomplete); ` +
    `${counts.pairings} pairings with this app on ${counts.matchingLogins} logins; ` +
    `skipped ${counts.invalidPairings} invalid pairings and ${counts.unknownPackaging} with unknown packaging`
  );
}

/**
 * The credentials to type for a login, or `undefined` if it's missing either. `findAutotypeLogin`
 * only returns logins that have both, but the types don't say so.
 */
function toCredentials(login: CipherView): AutotypeCredentials | undefined {
  const { username, password } = login.login;
  return username && password ? { username, password } : undefined;
}

@Injectable({
  providedIn: "root",
})
export class DesktopAutotypeService implements OnDestroy {
  /**
   * Whether Autotype is on for the active account, and with which shortcut. This is what the main
   * process needs to register or unregister the shortcut.
   *
   * - Only the active account counts. Accounts in the background never affect it.
   * - It's off first on every change of active account (a switch, a login, a logout, or the last
   *   account going away), before anything is known about the new account.
   * - An error while working out an account's state turns it off, and later account changes are
   *   still handled.
   * - Repeats are dropped (see `sameState`).
   */
  readonly activeAutotypeState$: Observable<AutotypeState>;

  // The observable representing if the active user has enabled or disabled
  // Autotype in the user settings menu
  autotypeEnabledUserSetting$: Observable<boolean> = of(false);

  // The observable representing the keyboard shortcut the active user
  // has defined in the user settings menu
  autotypeKeyboardShortcut$: Observable<string[]> = of(DEFAULT_KEYBOARD_SHORTCUT);

  private destroy$ = new Subject<void>();

  constructor(
    private accountService: AccountService,
    private authService: AuthService,
    private cipherService: CipherService,
    private configService: ConfigService,
    private stateProvider: StateProvider,
    private platformUtilsService: PlatformUtilsService,
    private billingAccountProfileStateService: BillingAccountProfileStateService,
    private desktopAutotypeGaPolicyService: DesktopAutotypeGaPolicyService,
    private logService: LogService,
    private ipcService: IpcService,
  ) {
    this.autotypeEnabledUserSetting$ = this.accountService.activeAccount$.pipe(
      getOptionalUserId,
      distinctUntilChanged(),
      switchMap((userId) => (userId == null ? of(false) : this.enabledFor$(userId))),
      distinctUntilChanged(), // Only emit when the boolean result changes
      takeUntil(this.destroy$),
    );

    this.activeAutotypeState$ = this.accountService.activeAccount$.pipe(
      getOptionalUserId,
      distinctUntilChanged(),
      tap((userId) =>
        this.logService.debug(
          userId == null
            ? "[Autotype] state: no active account"
            : "[Autotype] state: active account changed, off until its state is known",
        ),
      ),
      switchMap((userId) =>
        userId == null
          ? of(OFF)
          : // Built in `defer` so that a synchronous throw while building the account's stream
            // reaches its `catchError`, and later accounts are still handled.
            defer(() => this.autotypeStateFor$(userId)).pipe(
              catchError((error: unknown) => {
                this.logService.error("Failed to work out whether Autotype is on.", error);
                return of(OFF);
              }),
              // Off before anything for this account, so the previous account's shortcut is
              // released even when the new account turns out to be on with the same shortcut.
              startWith(OFF),
            ),
      ),
      distinctUntilChanged(sameState),
      tap((state) => this.logService.debug(`[Autotype] state: now ${describeState(state)}`)),
      takeUntil(this.destroy$),
    );

    this.autotypeKeyboardShortcut$ = this.accountService.activeAccount$.pipe(
      getOptionalUserId,
      distinctUntilChanged(),
      switchMap((userId) =>
        userId == null ? of(DEFAULT_KEYBOARD_SHORTCUT) : this.keyboardShortcutFor$(userId),
      ),
      takeUntil(this.destroy$),
    );
  }

  async init() {
    // Currently Autotype is only supported for Windows
    if (this.platformUtilsService.getDevice() !== DeviceType.WindowsDesktop) {
      return;
    }

    this.applyPolicyDefault(
      (userId) => this.enabledState(userId),
      (userId) => this.desktopAutotypeGaPolicyService.autotypeGaDefaultSettingFor$(userId),
      "Failed to set Autotype enabled state.",
    );

    this.applyPolicyDefault(
      (userId) => this.keyboardShortcutState(userId),
      (userId) => this.desktopAutotypeGaPolicyService.autotypeGaDefaultKeyboardShortcutFor$(userId),
      "Failed to set Autotype keyboard shortcut.",
    );

    // Answer the main process's requests for the credentials to type. This is registered before
    // the state is sent below, because main only registers the shortcut once it's told Autotype
    // is on, so the handler is always ready before the shortcut can be pressed.
    await this.registerCredentialsHandler();

    // Send each state to the main process, which registers or unregisters the shortcut. Every
    // state is sent, in order, including the "off" ones: they release the previous account's
    // shortcut on an account switch, a logout and a renderer reload.
    this.activeAutotypeState$
      .pipe(
        concatMap((state) => this.sendStateToMain(state)),
        takeUntil(this.destroy$),
      )
      .subscribe();
  }

  private async registerCredentialsHandler(): Promise<void> {
    // The method name is snake_case because it implements the SDK's `AutotypeRenderDriver`
    // interface. It must return a promise, which it does because the method it calls is `async`.
    const driver: AutotypeRenderDriver = {
      get_autotype_credentials: (app) => this.getAutotypeCredentials(app),
    };

    try {
      await registerAutotypeRenderHandlers(this.ipcService.client, driver);
    } catch (error: unknown) {
      this.logService.error("Failed to register the Autotype credentials handler.", error);
    }
  }

  /**
   * Answers the main process when the Autotype shortcut is pressed: the username and password of
   * the active account's login paired with the focused app, or `undefined` to type nothing.
   *
   * Everything is checked again at this moment, for the active account only: whether Autotype is
   * on for it, and its logins. Main only registers the shortcut while Autotype is on, but this
   * doesn't rely on that.
   *
   * Never throws. The logs never contain the app's name or path, or any vault data.
   */
  private async getAutotypeCredentials(
    focusedApp: AutotypeRunningApp,
  ): Promise<AutotypeCredentials | undefined> {
    this.logService.debug("[Autotype] credentials: request received");

    try {
      const userId = await this.activeUserIdNow();
      if (userId == null) {
        this.logService.debug("[Autotype] credentials: no active account, so none are sent");
        return undefined;
      }
      if (!(await this.autotypeOnNow(userId))) {
        this.logService.debug(
          "[Autotype] credentials: Autotype is off for the active account, so none are sent",
        );
        return undefined;
      }

      const start = Date.now();
      const ciphers = await this.decryptedCiphers(userId);
      this.logService.debug(
        `[Autotype] credentials: vault decrypted, ${ciphers.length} items, waited ${Date.now() - start} ms`,
      );

      // Decrypting can take a while. If the active account changed or Autotype turned off for it
      // meanwhile (for example, it was locked), nothing is sent.
      if ((await this.activeUserIdNow()) !== userId || !(await this.autotypeOnNow(userId))) {
        this.logService.debug(
          "[Autotype] credentials: the active account or its Autotype state changed while waiting, so none are sent",
        );
        return undefined;
      }

      const { login, counts } = findAutotypeLogin(ciphers, focusedApp);
      this.logService.debug(`[Autotype] credentials: ${describeMatchCounts(counts)}`);

      const credentials = login == null ? undefined : toCredentials(login);
      if (credentials == null) {
        this.logService.debug(
          "[Autotype] credentials: no eligible login is paired with this app, so none are sent",
        );
        return undefined;
      }

      // TODO: ask before filling, when the user or an org policy wants that (PM-38917)
      this.logService.debug(
        `[Autotype] credentials: sending the login with the oldest pairing (tie broken: ${counts.tieBroken ? "yes" : "no"})`,
      );
      return credentials;
    } catch (error: unknown) {
      this.logService.error("Failed to find the Autotype credentials.", error);
      return undefined;
    }
  }

  private activeUserIdNow(): Promise<UserId | null> {
    return firstValueFrom(this.accountService.activeAccount$.pipe(getOptionalUserId));
  }

  private async autotypeOnNow(userId: UserId): Promise<boolean> {
    const { enabled } = await firstValueFrom(this.autotypeStateFor$(userId));
    return enabled;
  }

  // The account's decrypted vault items. While the vault is being decrypted, `cipherViews$` emits
  // `null`, so this waits for the first list.
  private decryptedCiphers(userId: UserId): Promise<CipherView[]> {
    return firstValueFrom(
      this.cipherService
        .cipherViews$(userId)
        .pipe(filter((ciphers): ciphers is CipherView[] => ciphers != null)),
    );
  }

  /**
   * Sends a state to the main process. "Off" is one request. "On" is two: the shortcut, then
   * "on". "On" is only sent once main has applied the shortcut, so main never registers the
   * shortcut it had before, which can be another account's.
   *
   * Never throws, so one failed request doesn't stop later states from being sent.
   */
  private async sendStateToMain(state: AutotypeState): Promise<void> {
    // The client is read inside each request, because it throws when IPC isn't initialized,
    // and `requestFromMain` catches that like any other failed request
    if (!state.enabled) {
      await this.requestFromMain("turn Autotype off", (signal) =>
        autotypeRequestSetEnabled(this.ipcService.client, false, signal),
      );
      return;
    }

    const shortcutApplied = await this.requestFromMain("set the Autotype shortcut", (signal) =>
      autotypeRequestSetKeyboardShortcut(this.ipcService.client, state.keyboardShortcut, signal),
    );
    if (!shortcutApplied) {
      this.logService.debug("[Autotype] state: not turning on, because the shortcut wasn't set");
      return;
    }

    await this.requestFromMain("turn Autotype on", (signal) =>
      autotypeRequestSetEnabled(this.ipcService.client, true, signal),
    );
  }

  /**
   * Sends one request to the main process, and logs how it went.
   *
   * @param action what the request asks main to do, for the logs
   * @returns whether main applied it. `false` if main didn't, or if the request failed or timed
   * out. Never throws.
   */
  private async requestFromMain(
    action: string,
    request: (signal: AbortSignal) => Promise<{ success: boolean }>,
  ): Promise<boolean> {
    const start = Date.now();

    try {
      const { success } = await request(AbortSignal.timeout(AUTOTYPE_IPC_TIMEOUT_MS));
      this.logService.debug(
        `[Autotype] state: asked main to ${action}: ${success ? "done" : "not done"} in ${Date.now() - start} ms`,
      );
      if (!success) {
        this.logService.warning(`The main process couldn't ${action}.`);
      }
      return success;
    } catch (error: unknown) {
      this.logService.error(`Failed to ask the main process to ${action}.`, error);
      return false;
    }
  }

  /**
   * Works out whether Autotype is on for an account: it has the GA feature flag, is unlocked, has
   * premium, and has Autotype turned on. Every input belongs to that account, even while another
   * account is active.
   *
   * Unlike {@link activeAutotypeState$}, this doesn't start with "off", so its first value is the
   * account's current state.
   */
  private autotypeStateFor$(userId: UserId): Observable<AutotypeState> {
    return combineLatest([
      autotypeFeatureFlagStateForUser$(this.configService, userId),
      this.authService.authStatusFor$(userId),
      this.billingAccountProfileStateService.hasPremiumFromAnySource$(userId),
      this.enabledFor$(userId),
      this.keyboardShortcutFor$(userId),
    ]).pipe(
      map(([flagState, authStatus, premium, settingOn, keyboardShortcut]) => ({
        ga: flagState === AutotypeFeatureFlagState.Ga,
        unlocked: authStatus === AuthenticationStatus.Unlocked,
        premium,
        settingOn,
        keyboardShortcut,
      })),
      tap(({ ga, unlocked, premium, settingOn }) =>
        this.logService.debug(
          `[Autotype] state: flag GA ${ga}, unlocked ${unlocked}, premium ${premium}, setting on ${settingOn}`,
        ),
      ),
      map(({ ga, unlocked, premium, settingOn, keyboardShortcut }) =>
        ga && unlocked && premium && settingOn ? { enabled: true, keyboardShortcut } : OFF,
      ),
    );
  }

  async setAutotypeEnabledState(enabled: boolean, userId: UserId): Promise<void> {
    await this.enabledState(userId).update(() => enabled, {
      shouldUpdate: (currentlyEnabled) => currentlyEnabled !== enabled,
    });
  }

  async setAutotypeKeyboardShortcutState(
    keyboardShortcut: string[],
    userId: UserId,
  ): Promise<void> {
    await this.keyboardShortcutState(userId).update(() => keyboardShortcut);
  }

  /**
   * Fills in the active account's stored setting with its org policy default, if the setting
   * was never set. Runs again for each account as it becomes active.
   */
  private applyPolicyDefault<T>(
    state: (userId: UserId) => SingleUserState<T>,
    policyDefault$: (userId: UserId) => Observable<T | null>,
    errorMessage: string,
  ): void {
    this.accountService.activeAccount$
      .pipe(
        getOptionalUserId,
        distinctUntilChanged(),
        switchMap((userId) =>
          userId == null
            ? EMPTY
            : // Built in `defer` so that a synchronous throw while building one account's
              // stream reaches its `catchError`, and later accounts still get their default.
              defer(() =>
                combineLatest([state(userId).state$, policyDefault$(userId)]).pipe(
                  concatMap(async ([stored, policyDefault]) => {
                    if (policyDefault != null && stored == null) {
                      // Only fills in an unset value, so a value saved since it was read
                      // isn't overwritten.
                      await state(userId).update(() => policyDefault, {
                        shouldUpdate: (current) => current == null,
                      });
                    }
                  }),
                ),
              ).pipe(
                catchError((error: unknown) => {
                  this.logService.error(errorMessage, error);
                  return EMPTY;
                }),
              ),
        ),
        takeUntil(this.destroy$),
      )
      .subscribe();
  }

  private enabledState(userId: UserId): SingleUserState<boolean | null> {
    return this.stateProvider.getUser(userId, AUTOTYPE_GA_ENABLED);
  }

  private keyboardShortcutState(userId: UserId): SingleUserState<string[]> {
    return this.stateProvider.getUser(userId, AUTOTYPE_GA_KEYBOARD_SHORTCUT);
  }

  private enabledFor$(userId: UserId): Observable<boolean> {
    return this.enabledState(userId).state$.pipe(map((enabled) => enabled ?? false));
  }

  // An invalid stored shortcut falls back to the default.
  private keyboardShortcutFor$(userId: UserId): Observable<string[]> {
    return this.keyboardShortcutState(userId).state$.pipe(
      map((shortcut) => (isAutotypeGaShortcut(shortcut) ? shortcut : DEFAULT_KEYBOARD_SHORTCUT)),
    );
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
