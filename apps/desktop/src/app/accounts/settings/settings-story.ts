import { provideLocationMocks } from "@angular/common/testing";
import { Provider, importProvidersFrom } from "@angular/core";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { RouterOutlet, provideRouter } from "@angular/router";
import { Meta, StoryObj, applicationConfig, moduleMetadata } from "@storybook/angular";
import { BehaviorSubject, Observable, of } from "rxjs";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { ClientType, DeviceType } from "@bitwarden/common/enums";
import { DefaultFeatureFlagValue, FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import {
  VaultTimeoutAction,
  VaultTimeoutSettingsService,
} from "@bitwarden/common/key-management/vault-timeout";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { DialogModule } from "@bitwarden/components";

import { BiometricUnlockSettingsService } from "../../../key-management/biometrics/biometric-unlock-settings.service";
import { DesktopBiometricsService } from "../../../key-management/biometrics/desktop.biometrics.service";

import { SettingsLayoutComponent } from "./settings-layout.component";
import { SettingsPageId } from "./settings-pages";
import { SETTINGS_ROUTES } from "./settings.routes";

// The open at login setting reads the preload bridge directly.
(globalThis as { ipc?: unknown }).ipc = { platform: { isDev: false, isWindowsStore: false } };

/** The stored unlock state that the Security page's setup reads. */
export interface UnlockStoryState {
  biometricsSupported: boolean;
  biometricUnlock: boolean;
  pinSet: boolean;
  /** Whether the RemoveUnlockWithPin policy applies. */
  pinRemovedByPolicy: boolean;
  hasMasterPassword: boolean;
}

const DEFAULT_UNLOCK_STATE: UnlockStoryState = {
  biometricsSupported: true,
  biometricUnlock: true,
  pinSet: false,
  pinRemovedByPolicy: false,
  hasMasterPassword: true,
};

export interface SettingsStoryOptions {
  /** The page the story opens. */
  page: SettingsPageId;
  device?: DeviceType;
  unlock?: Partial<UnlockStoryState>;
  /** Mocks of the services the page's sections use. */
  providers?: Provider[];
}

/** A stored setting: the story's services read it as an observable and save into it. */
export function stored<T>(value: T): { $: BehaviorSubject<T>; set: (next: T) => Promise<void> } {
  const $ = new BehaviorSubject(value);
  return { $, set: async (next: T) => $.next(next) };
}

/** Keeps the PIN's lock type in memory, starting from the story's stored unlock state. */
function pinServiceMock(unlock: UnlockStoryState): Partial<PinServiceAbstraction> {
  let pinLockType: Awaited<ReturnType<PinServiceAbstraction["getPinLockType"]>> = unlock.pinSet
    ? "AfterFirstUnlock"
    : undefined;
  return {
    isPinSet: async () => unlock.pinSet,
    getPinLockType: async () => pinLockType,
    setPinLockType: async (lockType) => {
      pinLockType = lockType;
    },
  };
}

/** Keeps biometric unlock settings in memory, starting from the story's stored unlock state. */
function biometricUnlockSettingsMock(
  unlock: UnlockStoryState,
): Partial<BiometricUnlockSettingsService> {
  const biometric = stored(unlock.biometricUnlock);
  const requireMasterPasswordOnAppRestart = stored(true);
  const autoPromptBiometrics = stored(true);
  return {
    getSettings: async () => ({
      biometric: biometric.$.value,
      requireMasterPasswordOnAppRestart: requireMasterPasswordOnAppRestart.$.value,
      autoPromptBiometrics: autoPromptBiometrics.$.value,
    }),
    setUpIfNeeded: async () => "ready",
    enable: () => biometric.set(true),
    disable: () => biometric.set(false),
    setRequireMasterPasswordOnAppRestart: async (_userId, required) => {
      if (required) {
        await autoPromptBiometrics.set(false);
      }
      await requireMasterPasswordOnAppRestart.set(required);
    },
    setAutoPrompt: (_userId, enabled) => autoPromptBiometrics.set(enabled),
    allowUnlockAfterRestartWithoutPin: async () => {},
  };
}

/**
 * The Settings view's routes and the services every page needs: Settings runs each page's setup
 * when it opens, whichever page is shown.
 */
function baseProviders(page: SettingsPageId, device: DeviceType, unlock: UnlockStoryState) {
  const account = { id: "user-id", email: "user@example.com", name: "Story User" };
  // The Settings view renders in the app shell of the vfo1-foundation flag.
  const flags: Partial<Record<FeatureFlag, unknown>> = { [FeatureFlag.VFO1Foundation]: true };
  const flag = (key: FeatureFlag) => (key in flags ? flags[key] : DefaultFeatureFlagValue[key]);

  return [
    provideNoopAnimations(),
    provideLocationMocks(),
    provideRouter([
      { path: "", pathMatch: "full", redirectTo: `settings/${page}` },
      {
        path: "settings",
        component: SettingsLayoutComponent,
        data: { pageTitle: { key: "settings" } },
        children: SETTINGS_ROUTES,
      },
    ]),
    importProvidersFrom(DialogModule),
    {
      provide: ConfigService,
      useValue: {
        getFeatureFlag$: (key: FeatureFlag) => of(flag(key)),
        getFeatureFlag: async (key: FeatureFlag) => flag(key),
      },
    },
    { provide: AccountService, useValue: { activeAccount$: of(account) } },
    {
      provide: PolicyService,
      useValue: {
        policiesByType$: (type: PolicyType) =>
          of(
            type === PolicyType.RemoveUnlockWithPin && unlock.pinRemovedByPolicy
              ? [{ type, enabled: true }]
              : [],
          ),
      },
    },
    {
      provide: PlatformUtilsService,
      useValue: {
        getDevice: () => device,
        getClientType: () => ClientType.Desktop,
        launchUri: () => {},
        showToast: () => {},
      },
    },
    { provide: LogService, useValue: { error: () => {}, debug: () => {}, info: () => {} } },
    { provide: ValidationService, useValue: { showError: () => {} } },
    { provide: MessagingService, useValue: { send: () => {} } },
    {
      provide: DesktopBiometricsService,
      useValue: {
        canEnableBiometricUnlock$: () => of(unlock.biometricsSupported),
      },
    },
    { provide: BiometricUnlockSettingsService, useValue: biometricUnlockSettingsMock(unlock) },
    { provide: PinServiceAbstraction, useValue: pinServiceMock(unlock) },
    {
      provide: UserVerificationService,
      useValue: { hasMasterPassword: async () => unlock.hasMasterPassword },
    },
    {
      provide: VaultTimeoutSettingsService,
      useValue: {
        availableVaultTimeoutActions$: () =>
          of([VaultTimeoutAction.Lock, VaultTimeoutAction.LogOut]),
        getVaultTimeoutActionByUserId$: () => of(VaultTimeoutAction.Lock),
        getVaultTimeoutByUserId$: () => of(15),
        isVaultTimeoutSuppressed$: (): Observable<boolean> => of(false),
      },
    },
  ];
}

/** A story of the Settings view, open on `page`. */
export function settingsStory({
  page,
  device = DeviceType.MacOsDesktop,
  unlock = {},
  providers = [],
}: SettingsStoryOptions): StoryObj {
  const unlockState = { ...DEFAULT_UNLOCK_STATE, ...unlock };
  return {
    decorators: [
      applicationConfig({
        providers: [...baseProviders(page, device, unlockState), ...providers],
      }),
    ],
  };
}

/** The parts of a settings page's stories `Meta` that every page shares. Add a `title`. */
export const SETTINGS_STORY_META: Meta = {
  decorators: [moduleMetadata({ imports: [RouterOutlet] })],
  render: () => ({ template: `<router-outlet />` }),
  parameters: { layout: "fullscreen" },
};
