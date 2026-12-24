import { Observable } from "rxjs";
import { map, switchMap } from "rxjs/operators";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { getFirstPolicy } from "@bitwarden/common/admin-console/services/policy/default-policy.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { DeviceType } from "@bitwarden/common/enums";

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
  /** Whether biometrics can't unlock after an app restart. */
  readonly requireMasterPasswordOnAppRestart: boolean;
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

export function showUnlockWithPin(state: UnlockSettingsState): boolean {
  return state.pinAllowedByPolicy || state.pin;
}

/** The PIN's lock type only matters when the master password can unlock after a restart. */
export function showPinLockWithMasterPassword(state: UnlockSettingsState): boolean {
  return state.pin && state.userHasMasterPassword;
}

export function showUnlockWithBiometrics(state: UnlockSettingsState): boolean {
  return state.supportsBiometric;
}

function isWindowsOrLinux(device: DeviceType): boolean {
  return device === DeviceType.WindowsDesktop || device === DeviceType.LinuxDesktop;
}

export function showRequireMasterPasswordOnAppRestart(state: UnlockSettingsState): boolean {
  return (
    state.supportsBiometric &&
    state.biometric &&
    isWindowsOrLinux(state.device) &&
    (state.userHasMasterPassword || (state.pin && state.userHasPinSet))
  );
}

/**
 * Touch ID can always prompt on app start. Windows Hello and Linux system authentication can only
 * when they unlock after a restart.
 */
export function showAutoPromptBiometrics(state: UnlockSettingsState): boolean {
  if (!state.supportsBiometric || !state.biometric) {
    return false;
  }
  return (
    state.device === DeviceType.MacOsDesktop ||
    (isWindowsOrLinux(state.device) && !state.requireMasterPasswordOnAppRestart)
  );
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

/**
 * i18n key of the auto-prompt setting's label, which names the platform's mechanism. `undefined`
 * on a device that is not a desktop.
 */
export function autoPromptBiometricsLabelKey(device: DeviceType): string | undefined {
  switch (device) {
    case DeviceType.MacOsDesktop:
      return "autoPromptTouchId";
    case DeviceType.WindowsDesktop:
      return "autoPromptWindowsHello";
    case DeviceType.LinuxDesktop:
      return "autoPromptPolkit";
    default:
      return undefined;
  }
}

export function requireMasterPasswordOnAppRestartLabelKey(pinAllowedByPolicy: boolean): string {
  return pinAllowedByPolicy
    ? "requireMasterPasswordOrPinOnAppRestart"
    : "requireMasterPasswordOnAppRestart";
}
