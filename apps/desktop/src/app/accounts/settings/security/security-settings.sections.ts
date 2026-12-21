import { computed, inject, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { EMPTY, Observable, combineLatest, firstValueFrom, from } from "rxjs";
import { catchError, map, switchMap } from "rxjs/operators";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { DeviceType } from "@bitwarden/common/enums";
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { BiometricUnlockSettingsService } from "../../../../key-management/biometrics/biometric-unlock-settings.service";
import { DesktopBiometricsService } from "../../../../key-management/biometrics/desktop.biometrics.service";
import { SettingsSection, settingsSection } from "../definitions/setting-definition";
import { SettingsSearchRefresh } from "../search/settings-search-refresh";

import {
  SESSION_TIMEOUT_SETTINGS,
  SessionTimeoutSettingsSectionComponent,
} from "./session-timeout-settings-section.component";
import {
  UnlockSettingsState,
  autoPromptBiometricsLabelKey,
  biometricUnlockLabelKey,
  pinAllowedByPolicy$,
  requireMasterPasswordOnAppRestartLabelKey,
  showAutoPromptBiometrics,
  showPinLockWithMasterPassword,
  showRequireMasterPasswordOnAppRestart,
  showUnlockWithBiometrics,
  showUnlockWithPin,
} from "./unlock-settings";
import {
  UNLOCK_SETTINGS,
  UnlockSettingsSectionComponent,
} from "./unlock-settings-section.component";

/**
 * Emits the unlock settings state. The stored settings are read again on every refresh because PIN
 * and biometric state have no observables; the last stored state is kept when a read fails.
 */
function unlockSettingsState$(device: DeviceType): Observable<UnlockSettingsState> {
  const accountService = inject(AccountService);
  const biometricsService = inject(DesktopBiometricsService);
  const biometricUnlockSettings = inject(BiometricUnlockSettingsService);
  const logService = inject(LogService);
  const pinService = inject(PinServiceAbstraction);
  const userVerificationService = inject(UserVerificationService);

  const read = async () => {
    const userId = await firstValueFrom(accountService.activeAccount$.pipe(getUserId));
    const [pin, { biometric, requireMasterPasswordOnAppRestart }, userHasMasterPassword] =
      await Promise.all([
        pinService.isPinSet(userId),
        biometricUnlockSettings.getSettings(userId),
        userVerificationService.hasMasterPassword(),
      ]);
    return {
      pin,
      biometric,
      requireMasterPasswordOnAppRestart,
      userHasMasterPassword,
      userHasPinSet: pin,
    };
  };

  const stored$ = inject(SettingsSearchRefresh).refreshes$.pipe(
    switchMap(() =>
      from(read()).pipe(
        catchError((e: unknown) => {
          logService.error("Failed to read the unlock settings", e);
          return EMPTY;
        }),
      ),
    ),
  );
  return combineLatest([
    pinAllowedByPolicy$(accountService, inject(PolicyService)),
    biometricsService.canEnableBiometricUnlock$(),
    stored$,
  ]).pipe(
    map(([pinAllowedByPolicy, supportsBiometric, stored]) => ({
      device,
      pinAllowedByPolicy,
      supportsBiometric,
      ...stored,
    })),
  );
}

export const SECURITY_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  settingsSection({
    id: "unlock",
    headingKey: "unlockMethodsHeader",
    component: UnlockSettingsSectionComponent,
    settings: UNLOCK_SETTINGS,
    setup: () => {
      const device = inject(PlatformUtilsService).getDevice();
      const state = toSignal(unlockSettingsState$(device));
      const shownWhen = (show: (s: UnlockSettingsState) => boolean) =>
        computed(() => {
          const current = state();
          return current != null && show(current);
        });
      const biometricLabelKey = biometricUnlockLabelKey(device);
      const autoPromptLabelKey = autoPromptBiometricsLabelKey(device);
      const pinAllowed = toSignal(
        pinAllowedByPolicy$(inject(AccountService), inject(PolicyService)),
        { initialValue: true },
      );
      return {
        unlockWithPin: { visible: shownWhen(showUnlockWithPin) },
        pinLockWithMasterPassword: { visible: shownWhen(showPinLockWithMasterPassword) },
        unlockWithBiometrics: {
          visible: shownWhen(showUnlockWithBiometrics),
          labelKey: biometricLabelKey == null ? undefined : signal(biometricLabelKey),
        },
        requireMasterPasswordOnAppRestart: {
          visible: shownWhen(showRequireMasterPasswordOnAppRestart),
          labelKey: computed(() => requireMasterPasswordOnAppRestartLabelKey(pinAllowed())),
        },
        autoPromptBiometrics: {
          visible: shownWhen(showAutoPromptBiometrics),
          labelKey: autoPromptLabelKey == null ? undefined : signal(autoPromptLabelKey),
        },
      };
    },
  }),
  settingsSection({
    id: "sessionTimeout",
    headingKey: "sessionTimeoutHeader",
    component: SessionTimeoutSettingsSectionComponent,
    settings: SESSION_TIMEOUT_SETTINGS,
  }),
];
