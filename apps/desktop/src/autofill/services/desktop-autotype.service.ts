import { Injectable, OnDestroy } from "@angular/core";
import {
  catchError,
  combineLatest,
  concatMap,
  defer,
  distinctUntilChanged,
  EMPTY,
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
import {
  AUTOTYPE_SETTINGS_DISK,
  SingleUserState,
  StateProvider,
  UserKeyDefinition,
} from "@bitwarden/common/platform/state";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { LogService } from "@bitwarden/logging";

import { DEFAULT_KEYBOARD_SHORTCUT } from "../models/main-autotype-keyboard-shortcut";

import { DesktopAutotypeGaPolicyService } from "./desktop-autotype-ga-policy.service";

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

    // Follow whether Autotype is on for the active account
    this.activeAutotypeState$.pipe(takeUntil(this.destroy$)).subscribe(() => {
      // TODO: send each state to the main process, which registers or unregisters the shortcut
      //       (PM-38967).
      //   - Send every state, in order. Include the "off" ones: they release the previous
      //     account's shortcut on an account switch, a logout and a renderer reload.
      //   - Off: `autotypeRequestSetEnabled(false)`. On: `autotypeRequestSetKeyboardShortcut`,
      //     then `autotypeRequestSetEnabled(true)` only if the shortcut was applied, so main
      //     never registers a previous (possibly another account's) shortcut.
      //   - Handle errors per state, so one failed request doesn't end this subscription.
    });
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
