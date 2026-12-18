import { provideLocationMocks } from "@angular/common/testing";
import { importProvidersFrom } from "@angular/core";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { RouterOutlet, provideRouter } from "@angular/router";
import { Meta, StoryObj, applicationConfig, moduleMetadata } from "@storybook/angular";
import { BehaviorSubject, Observable, of } from "rxjs";
import { expect, userEvent, waitFor, within } from "storybook/test";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { ClientType, DeviceType } from "@bitwarden/common/enums";
import { DefaultFeatureFlagValue, FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import { SessionTimeoutTypeService } from "@bitwarden/common/key-management/session-timeout";
import {
  VaultTimeoutAction,
  VaultTimeoutSettingsService,
} from "@bitwarden/common/key-management/vault-timeout";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { ThemeTypes } from "@bitwarden/common/platform/enums/theme-type.enum";
import { ThemeStateService } from "@bitwarden/common/platform/theming/theme-state.service";
import { DialogModule } from "@bitwarden/components";
import { BiometricStateService, KeyService } from "@bitwarden/key-management";
import { SessionTimeoutSettingsComponentService } from "@bitwarden/key-management-ui";
import { AutoUnlockService } from "@bitwarden/unlock";
import { VaultCopyButtonsService } from "@bitwarden/vault";

import { DesktopBiometricsService } from "../../../key-management/biometrics/desktop.biometrics.service";
import { DesktopSettingsService } from "../../../platform/services/desktop-settings.service";

import { SettingsLayoutComponent } from "./settings-layout.component";
import { SettingsPageId } from "./settings-pages";
import { SETTINGS_ROUTES } from "./settings.routes";

// The open at login setting reads the preload bridge directly.
(globalThis as { ipc?: unknown }).ipc = { platform: { isDev: false, isWindowsStore: false } };

/** The stored state a story starts from. */
interface SettingsStoryState {
  page: SettingsPageId;
  device: DeviceType;
  biometricsSupported: boolean;
  biometricUnlock: boolean;
  pinSet: boolean;
  /** Whether the RemoveUnlockWithPin policy applies. */
  pinRemovedByPolicy: boolean;
  hasMasterPassword: boolean;
}

const DEFAULT_STATE: SettingsStoryState = {
  page: "security",
  device: DeviceType.MacOsDesktop,
  biometricsSupported: true,
  biometricUnlock: true,
  pinSet: false,
  pinRemovedByPolicy: false,
  hasMasterPassword: true,
};

/** A stored setting: the story's services read it as an observable and save into it. */
function stored<T>(value: T): { $: BehaviorSubject<T>; set: (next: T) => Promise<void> } {
  const $ = new BehaviorSubject(value);
  return { $, set: async (next: T) => $.next(next) };
}

function settingsProviders(state: SettingsStoryState) {
  const account = { id: "user-id", email: "user@example.com", name: "Story User" };
  const runInBackground = stored(true);
  const openAtLogin = stored(false);
  const showFavicons = stored(true);
  const showQuickCopyActions = stored(false);
  const theme = stored<string>(ThemeTypes.System);
  const promptAutomatically = stored(true);
  // The Settings view renders in the app shell of the vfo1-foundation flag.
  const flags: Partial<Record<FeatureFlag, unknown>> = { [FeatureFlag.VFO1Foundation]: true };
  const flag = (key: FeatureFlag) => (key in flags ? flags[key] : DefaultFeatureFlagValue[key]);

  return [
    provideNoopAnimations(),
    provideLocationMocks(),
    provideRouter([
      { path: "", pathMatch: "full", redirectTo: `settings/${state.page}` },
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
            type === PolicyType.RemoveUnlockWithPin && state.pinRemovedByPolicy
              ? [{ type, enabled: true }]
              : [],
          ),
      },
    },
    {
      provide: PlatformUtilsService,
      useValue: {
        getDevice: () => state.device,
        getClientType: () => ClientType.Desktop,
        launchUri: () => {},
      },
    },
    { provide: LogService, useValue: { error: () => {}, debug: () => {}, info: () => {} } },
    { provide: ValidationService, useValue: { showError: () => {} } },
    { provide: MessagingService, useValue: { send: () => {} } },
    {
      provide: DesktopSettingsService,
      useValue: {
        runInBackground$: runInBackground.$,
        setRunInBackground: runInBackground.set,
        openAtLogin$: openAtLogin.$,
        setOpenAtLogin: openAtLogin.set,
      },
    },
    {
      provide: DomainSettingsService,
      useValue: { showFavicons$: showFavicons.$, setShowFavicons: showFavicons.set },
    },
    {
      provide: VaultCopyButtonsService,
      useValue: {
        showQuickCopyActions$: showQuickCopyActions.$,
        setShowQuickCopyActions: showQuickCopyActions.set,
      },
    },
    {
      provide: ThemeStateService,
      useValue: { selectedTheme$: theme.$, setSelectedTheme: theme.set },
    },
    {
      provide: DesktopBiometricsService,
      useValue: {
        canEnableBiometricUnlock: async () => state.biometricsSupported,
        hasPersistentKey: async () => false,
      },
    },
    {
      provide: BiometricStateService,
      useValue: {
        promptAutomatically$: () => promptAutomatically.$,
        setPromptAutomatically: (value: boolean) => promptAutomatically.set(value),
      },
    },
    { provide: PinServiceAbstraction, useValue: { isPinSet: async () => state.pinSet } },
    {
      provide: UserVerificationService,
      useValue: { hasMasterPassword: async () => state.hasMasterPassword },
    },
    {
      provide: VaultTimeoutSettingsService,
      useValue: {
        isBiometricLockSet: async () => state.biometricUnlock,
        availableVaultTimeoutActions$: () =>
          of([VaultTimeoutAction.Lock, VaultTimeoutAction.LogOut]),
        getVaultTimeoutActionByUserId$: () => of(VaultTimeoutAction.Lock),
        getVaultTimeoutByUserId$: () => of(15),
        isVaultTimeoutSuppressed$: (): Observable<boolean> => of(false),
      },
    },
    {
      provide: SessionTimeoutTypeService,
      useValue: {
        isAvailable: async () => true,
        getOrPromoteToAvailable: async (timeout: unknown) => timeout,
      },
    },
    {
      provide: SessionTimeoutSettingsComponentService,
      useFactory: (
        i18nService: I18nService,
        sessionTimeoutTypeService: SessionTimeoutTypeService,
        policyService: PolicyService,
      ) =>
        new SessionTimeoutSettingsComponentService(
          i18nService,
          sessionTimeoutTypeService,
          policyService,
        ),
      deps: [I18nService, SessionTimeoutTypeService, PolicyService],
    },
    { provide: KeyService, useValue: {} },
    { provide: AutoUnlockService, useValue: {} },
  ];
}

type Story = StoryObj;

function settingsStory(overrides: Partial<SettingsStoryState> = {}): Story {
  const state = { ...DEFAULT_STATE, ...overrides };
  return {
    decorators: [applicationConfig({ providers: settingsProviders(state) })],
  };
}

export default {
  title: "Desktop/Settings",
  decorators: [moduleMetadata({ imports: [RouterOutlet] })],
  render: () => ({ template: `<router-outlet />` }),
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "The desktop Settings view: the header with breadcrumbs and search, and each page's " +
          "sections. Services are mocked; switches and selects save into in-memory state.",
      },
    },
  },
} as Meta;

export const Security: Story = settingsStory();

/** Windows offers "require master password on app restart" under the biometric unlock switch. */
export const SecurityWindows: Story = settingsStory({ device: DeviceType.WindowsDesktop });

/** A policy removes PIN unlock and biometrics aren't supported, so only Session timeout shows. */
export const SecurityWithoutUnlockMethods: Story = settingsStory({
  pinRemovedByPolicy: true,
  biometricsSupported: false,
  biometricUnlock: false,
});

/** The header's breadcrumbs name the page, so it is the only page heading. */
export const General: Story = {
  ...settingsStory({ page: "general" }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const heading = await canvas.findByRole("heading", { level: 1 });
    await expect(heading).toHaveTextContent("General");
    await expect(canvas.getByRole("link", { name: "Settings" })).toBeInTheDocument();
    await expect(canvas.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  },
};

/** Searching for "password" lists the website icons setting, then the quick copy setting. */
export const Search: Story = {
  ...settingsStory({ page: "general" }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      await waitFor(() => {
        const input = canvasElement.querySelector<HTMLInputElement>("#settings-search_input_query");
        if (input == null) {
          throw new Error("The search input has not rendered yet");
        }
        return input;
      }),
      "password",
    );
    const options = await canvas.findAllByRole("option");
    await expect(options).toHaveLength(2);
  },
};
