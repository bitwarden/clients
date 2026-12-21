import { provideLocationMocks } from "@angular/common/testing";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { RouterOutlet, provideRouter } from "@angular/router";
import { Meta, StoryObj, applicationConfig, moduleMetadata } from "@storybook/angular";
import { BehaviorSubject, of } from "rxjs";
import { expect, userEvent, waitFor, within } from "storybook/test";

import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { ClientType, DeviceType } from "@bitwarden/common/enums";
import { DefaultFeatureFlagValue, FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ThemeTypes } from "@bitwarden/common/platform/enums/theme-type.enum";
import { ThemeStateService } from "@bitwarden/common/platform/theming/theme-state.service";
import { VaultCopyButtonsService } from "@bitwarden/vault";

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
}

const DEFAULT_STATE: SettingsStoryState = {
  page: "general",
  device: DeviceType.MacOsDesktop,
};

/** A stored setting: the story's services read it as an observable and save into it. */
function stored<T>(value: T): { $: BehaviorSubject<T>; set: (next: T) => Promise<void> } {
  const $ = new BehaviorSubject(value);
  return { $, set: async (next: T) => $.next(next) };
}

function settingsProviders(state: SettingsStoryState) {
  const runInBackground = stored(true);
  const openAtLogin = stored(false);
  const showFavicons = stored(true);
  const showQuickCopyActions = stored(false);
  const theme = stored<string>(ThemeTypes.System);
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
    {
      provide: ConfigService,
      useValue: {
        getFeatureFlag$: (key: FeatureFlag) => of(flag(key)),
        getFeatureFlag: async (key: FeatureFlag) => flag(key),
      },
    },
    {
      provide: PlatformUtilsService,
      useValue: { getDevice: () => state.device, getClientType: () => ClientType.Desktop },
    },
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

/** The header's breadcrumbs name the page, so it is the only page heading. */
export const General: Story = {
  ...settingsStory(),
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
  ...settingsStory(),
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
