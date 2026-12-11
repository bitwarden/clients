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
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { DesktopBiometricsService } from "../../../../key-management/biometrics/desktop.biometrics.service";
import { SettingBinding, SettingsSection } from "../definitions/setting-definition";
import { SettingsSearchRefresh } from "../search/settings-search-refresh";

import { SessionTimeoutSettingsSectionComponent } from "./session-timeout-settings-section.component";
import {
  UnlockSettingsState,
  biometricUnlockLabelKey,
  pinAllowedByPolicy$,
  requireMasterPasswordOnAppRestartLabelKey,
  showAutoPromptBiometrics,
  showRequireMasterPasswordOnAppRestart,
  showUnlockWithBiometrics,
  showUnlockWithPin,
} from "./unlock-settings";
import { UnlockSettingsSectionComponent } from "./unlock-settings-section.component";

const DESKTOP_DEVICES = [
  DeviceType.MacOsDesktop,
  DeviceType.WindowsDesktop,
  DeviceType.LinuxDesktop,
];

/**
 * Emits the stored unlock settings, read again on every search refresh because PIN and biometric
 * state have no observables. Keeps the last state when a read fails.
 */
function unlockSettingsState$(): Observable<UnlockSettingsState> {
  const accountService = inject(AccountService);
  const biometricsService = inject(DesktopBiometricsService);
  const logService = inject(LogService);
  const pinService = inject(PinServiceAbstraction);
  const userVerificationService = inject(UserVerificationService);
  const vaultTimeoutSettingsService = inject(VaultTimeoutSettingsService);
  const device = inject(PlatformUtilsService).getDevice();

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

export const SECURITY_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: "unlock",
    headingKey: "unlockMethodsHeader",
    component: UnlockSettingsSectionComponent,
    settings: [
      { id: "unlockWithPin", labelKey: "unlockWithPin" },
      {
        id: "unlockWithBiometrics",
        labelKey: "unlockWithBiometrics",
        keywords: [
          "unlockWithTouchId",
          "unlockWithWindowsHello",
          "unlockWithPolkit",
          "settingsSearchKeywordsBiometricsVfo1",
        ],
      },
      {
        id: "requireMasterPasswordOnAppRestart",
        labelKey: "requireMasterPasswordOnAppRestart",
        descriptionKey: "requireMasterPasswordOnAppRestartDescVfo1",
        keywords: ["requireMasterPasswordOrPinOnAppRestart"],
      },
      {
        id: "autoPromptBiometrics",
        labelKey: "autoPromptTouchId",
        keywords: ["settingsSearchKeywordsBiometricsVfo1"],
      },
    ],
    setup: (): Record<string, SettingBinding> => {
      const device = inject(PlatformUtilsService).getDevice();
      const state = toSignal(unlockSettingsState$());
      const shownWhen = (show: (s: UnlockSettingsState) => boolean) =>
        computed(() => {
          const current = state();
          return current != null && show(current);
        });
      const pinAllowed = toSignal(
        pinAllowedByPolicy$(inject(AccountService), inject(PolicyService)),
        {
          initialValue: true,
        },
      );
      return {
        unlockWithPin: { visible: shownWhen(showUnlockWithPin) },
        unlockWithBiometrics: {
          visible: shownWhen(showUnlockWithBiometrics),
          copy: DESKTOP_DEVICES.includes(device)
            ? signal({ labelKey: biometricUnlockLabelKey(device) })
            : undefined,
        },
        requireMasterPasswordOnAppRestart: {
          visible: shownWhen(showRequireMasterPasswordOnAppRestart),
          copy: computed(() => ({
            labelKey: requireMasterPasswordOnAppRestartLabelKey(pinAllowed()),
          })),
        },
        autoPromptBiometrics: { visible: shownWhen(showAutoPromptBiometrics) },
      };
    },
  },
  {
    id: "sessionTimeout",
    headingKey: "sessionTimeoutHeader",
    component: SessionTimeoutSettingsSectionComponent,
    settings: [
      {
        id: "sessionTimeout",
        labelKey: "sessionTimeoutHeader",
        keywords: [
          "vaultTimeout",
          "vaultTimeout1",
          "sessionTimeoutSettingsAction",
          "settingsSearchKeywordsTimeoutVfo1",
        ],
      },
    ],
  },
];
