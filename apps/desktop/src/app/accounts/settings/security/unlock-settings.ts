import { Signal, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { EMPTY, Observable, combineLatest, firstValueFrom, from } from "rxjs";
import { catchError, map, switchMap } from "rxjs/operators";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { getFirstPolicy } from "@bitwarden/common/admin-console/services/policy/default-policy.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { DeviceType } from "@bitwarden/common/enums";
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { DesktopBiometricsService } from "../../../../key-management/biometrics/desktop.biometrics.service";
import { SettingsSearchRefresh } from "../search/settings-search-refresh";

/** The state that decides which unlock settings the Security page shows. */
export interface UnlockSettingsState {
  readonly device: DeviceType;
  /** `false` when the RemoveUnlockWithPin policy applies. */
  readonly pinAllowedByPolicy: boolean;
  readonly supportsBiometric: boolean;
  /** Whether unlock with PIN is turned on. */
  readonly pin: boolean;
  /** Whether unlock with biometrics is turned on. */
  readonly biometric: boolean;
  readonly userHasMasterPassword: boolean;
  readonly userHasPinSet: boolean;
}

/** Emits whether the active user's policies allow unlock with PIN. */
export function pinAllowedByPolicy$(
  accountService: AccountService,
  policyService: PolicyService,
): Observable<boolean> {
  return accountService.activeAccount$.pipe(
    getUserId,
    switchMap((userId) => policyService.policiesByType$(PolicyType.RemoveUnlockWithPin, userId)),
    getFirstPolicy,
    map((policy) => policy == null || !policy.enabled),
  );
}

/**
 * Emits the stored unlock settings, read again on every search refresh because PIN and biometric
 * state have no observables. Keeps the last state when a read fails.
 */
function unlockSettingsState$(device: DeviceType): Observable<UnlockSettingsState> {
  const accountService = inject(AccountService);
  const biometricsService = inject(DesktopBiometricsService);
  const logService = inject(LogService);
  const pinService = inject(PinServiceAbstraction);
  const userVerificationService = inject(UserVerificationService);
  const vaultTimeoutSettingsService = inject(VaultTimeoutSettingsService);

  const read = async () => {
    const userId = await firstValueFrom(accountService.activeAccount$.pipe(getUserId));
    const [supportsBiometric, pin, biometric, userHasMasterPassword] = await Promise.all([
      biometricsService.canEnableBiometricUnlock(),
      pinService.isPinSet(userId),
      vaultTimeoutSettingsService.isBiometricLockSet(userId),
      userVerificationService.hasMasterPassword(),
    ]);
    return { supportsBiometric, pin, biometric, userHasMasterPassword, userHasPinSet: pin };
  };

  const stored$ = inject(SettingsSearchRefresh).refreshes$.pipe(
    switchMap(() =>
      from(read()).pipe(
        catchError((e: unknown) => {
          logService.error("Failed to read unlock settings for search", e);
          return EMPTY;
        }),
      ),
    ),
  );
  return combineLatest([pinAllowedByPolicy$(accountService, inject(PolicyService)), stored$]).pipe(
    map(([pinAllowedByPolicy, stored]) => ({ device, pinAllowedByPolicy, ...stored })),
  );
}

/** The unlock state of each Settings view, keyed by the view's search refresh. */
const unlockStates = new WeakMap<SettingsSearchRefresh, Signal<UnlockSettingsState | undefined>>();

/**
 * Whether `show` holds for the stored unlock settings, `false` until they are read. The unlock
 * settings' setups share one read per Settings view. Call it in an injection context.
 */
export function unlockSettingShown(show: (state: UnlockSettingsState) => boolean): Signal<boolean> {
  const refresh = inject(SettingsSearchRefresh);
  let state = unlockStates.get(refresh);
  if (state == null) {
    state = toSignal(unlockSettingsState$(inject(PlatformUtilsService).getDevice()));
    unlockStates.set(refresh, state);
  }
  const read = state;
  return computed(() => {
    const current = read();
    return current != null && show(current);
  });
}

export function showUnlockWithPin(state: UnlockSettingsState): boolean {
  return state.pinAllowedByPolicy || state.pin;
}

export function showUnlockWithBiometrics(state: UnlockSettingsState): boolean {
  return state.supportsBiometric;
}

export function showRequireMasterPasswordOnAppRestart(state: UnlockSettingsState): boolean {
  return (
    state.supportsBiometric &&
    state.biometric &&
    (state.device === DeviceType.WindowsDesktop || state.device === DeviceType.LinuxDesktop) &&
    (state.userHasMasterPassword || (state.pin && state.userHasPinSet))
  );
}

export function showAutoPromptBiometrics(state: UnlockSettingsState): boolean {
  return state.supportsBiometric && state.biometric && state.device === DeviceType.MacOsDesktop;
}

/**
 * i18n key of the biometric unlock setting's label, which names the platform's mechanism.
 * `undefined` on a device that is not a desktop.
 */
export function biometricUnlockLabelKey(device: DeviceType): string | undefined {
  switch (device) {
    case DeviceType.MacOsDesktop:
      return "unlockWithTouchId";
    case DeviceType.WindowsDesktop:
      return "unlockWithWindowsHello";
    case DeviceType.LinuxDesktop:
      return "unlockWithPolkit";
    default:
      return undefined;
  }
}

export function requireMasterPasswordOnAppRestartLabelKey(pinAllowedByPolicy: boolean): string {
  return pinAllowedByPolicy
    ? "requireMasterPasswordOrPinOnAppRestart"
    : "requireMasterPasswordOnAppRestart";
}
