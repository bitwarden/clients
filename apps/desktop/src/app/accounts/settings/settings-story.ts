import { provideLocationMocks } from "@angular/common/testing";
import { Provider, importProvidersFrom } from "@angular/core";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { RouterOutlet, provideRouter } from "@angular/router";
import { Meta, StoryObj, applicationConfig, moduleMetadata } from "@storybook/angular";
import { BehaviorSubject, of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ClientType, DeviceType } from "@bitwarden/common/enums";
import { DefaultFeatureFlagValue, FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { DialogModule } from "@bitwarden/components";

import { DesktopAutofillService } from "../../../autofill/services/desktop-autofill.service";
import { DesktopSettingsService } from "../../../platform/services/desktop-settings.service";

import { SettingsLayoutComponent } from "./settings-layout.component";
import { SettingsPageId } from "./settings-pages";
import { SETTINGS_ROUTES } from "./settings.routes";

// The open at login setting reads the preload bridge directly.
(globalThis as { ipc?: unknown }).ipc = { platform: { isDev: false, isWindowsStore: false } };

export interface SettingsStoryOptions {
  /** The page the story opens. */
  page: SettingsPageId;
  device?: DeviceType;
  /** Feature flags, on top of the defaults. */
  flags?: Partial<Record<FeatureFlag, unknown>>;
  /** Members of the `DesktopSettingsService` mock, which every page's sections share. */
  desktopSettings?: Record<string, unknown>;
  /** Mocks of the other services the page's sections use. */
  providers?: Provider[];
}

/** A stored setting: the story's services read it as an observable and save into it. */
export function stored<T>(value: T): { $: BehaviorSubject<T>; set: (next: T) => Promise<void> } {
  const $ = new BehaviorSubject(value);
  return { $, set: async (next: T) => $.next(next) };
}

/**
 * The Settings view's routes and the services every page needs: Settings runs each page's setup
 * when it opens, whichever page is shown.
 */
function baseProviders({
  page,
  device = DeviceType.MacOsDesktop,
  flags: storyFlags,
  desktopSettings,
}: SettingsStoryOptions) {
  const account = { id: "user-id", email: "user@example.com", name: "Story User" };
  // The Settings view renders in the app shell of the vfo1-foundation flag.
  const flags: Partial<Record<FeatureFlag, unknown>> = {
    [FeatureFlag.VFO1Foundation]: true,
    ...storyFlags,
  };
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
      provide: DesktopSettingsService,
      useValue: { sshAgentEnabled$: of(false), ...desktopSettings },
    },
    {
      provide: DesktopAutofillService,
      useValue: { getPasskeyProviderState: async () => ({ registered: false, enabled: false }) },
    },
  ];
}

/** A story of the Settings view, open on `page`. */
export function settingsStory(options: SettingsStoryOptions): StoryObj {
  return {
    decorators: [
      applicationConfig({
        providers: [...baseProviders(options), ...(options.providers ?? [])],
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
