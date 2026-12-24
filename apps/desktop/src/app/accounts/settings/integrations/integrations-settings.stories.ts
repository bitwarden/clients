import { Meta, StoryObj } from "@storybook/angular";
import { of } from "rxjs";

import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { DeviceType } from "@bitwarden/common/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { StateService } from "@bitwarden/common/platform/abstractions/state.service";

import { SshAgentPromptType } from "../../../../autofill/models/ssh-agent-setting";
import { DesktopAutofillSettingsService } from "../../../../autofill/services/desktop-autofill-settings.service";
import {
  DesktopAutofillService,
  PasskeyProviderState,
} from "../../../../autofill/services/desktop-autofill.service";
import { DesktopAutotypeMvpService } from "../../../../autofill/services/desktop-autotype-mvp.service";
import { DesktopAutotypeService } from "../../../../autofill/services/desktop-autotype.service";
import { NativeMessagingManifestService } from "../../../services/native-messaging-manifest.service";
import { SETTINGS_STORY_META, settingsStory, stored } from "../settings-story";

/** The members of the `DesktopSettingsService` mock that the Integrations page's sections use. */
function integrationsDesktopSettings(sshAgentEnabled: boolean) {
  const enabled = stored(sshAgentEnabled);
  const promptBehavior = stored(SshAgentPromptType.Always);
  return {
    sshAgentEnabled$: enabled.$,
    setSshAgentEnabled: enabled.set,
    sshAgentPromptBehavior$: promptBehavior.$,
    setSshAgentPromptBehavior: promptBehavior.set,
  };
}

/** Mocks of the other services the Integrations page's sections use. */
function integrationsProviders(passkeyProvider: PasskeyProviderState) {
  const duckDuckGo = stored(false);
  const autotypeEnabled = stored(true);
  return [
    {
      provide: DesktopAutofillSettingsService,
      useValue: {
        enableDuckDuckGoBrowserIntegration$: duckDuckGo.$,
        setEnableDuckDuckGoBrowserIntegration: duckDuckGo.set,
      },
    },
    { provide: StateService, useValue: { setEnableDuckDuckGoBrowserIntegration: async () => {} } },
    {
      provide: NativeMessagingManifestService,
      useValue: { generateDuckDuckGo: async (): Promise<string | null> => null },
    },
    {
      provide: DesktopAutofillService,
      useValue: {
        refreshPasskeyProviderState: async () => passkeyProvider,
        getPasskeyProviderState: async () => passkeyProvider,
        requestEnableCredentialProvider: async () => true,
        openCredentialProviderSettings: async () => {},
      },
    },
    ...[DesktopAutotypeMvpService, DesktopAutotypeService].map((provide) => ({
      provide,
      useValue: {
        autotypeEnabledUserSetting$: autotypeEnabled.$,
        autotypeKeyboardShortcut$: of(["Control", "Shift", "B"]),
        setAutotypeEnabledState: autotypeEnabled.set,
        setAutotypeKeyboardShortcutState: async () => {},
      },
    })),
    {
      provide: BillingAccountProfileStateService,
      useValue: { hasPremiumFromAnySource$: () => of(true) },
    },
  ];
}

type Story = StoryObj;

export default {
  ...SETTINGS_STORY_META,
  title: "Desktop/Settings/Integrations",
  parameters: {
    ...SETTINGS_STORY_META.parameters,
    docs: {
      description: {
        component:
          "The Integrations settings page: SSH agent, browsers, passkeys and autotype. Which " +
          "sections show depends on the platform, the passkey provider registration and the " +
          "autotype feature flags. Services are mocked; switches and selects save into " +
          "in-memory state.",
      },
    },
  },
} as Meta;

/** macOS with the SSH agent on and Bitwarden registered as the passkey provider. */
export const Integrations: Story = settingsStory({
  page: "integrations",
  desktopSettings: integrationsDesktopSettings(true),
  providers: integrationsProviders({ registered: true, enabled: true }),
});

/** Windows with the autotype GA flag on: no Browsers or Passkeys sections, an Autotype section. */
export const IntegrationsWindowsAutotype: Story = settingsStory({
  page: "integrations",
  device: DeviceType.WindowsDesktop,
  flags: { [FeatureFlag.WindowsDesktopAutotypeGA]: true },
  desktopSettings: integrationsDesktopSettings(false),
  providers: integrationsProviders({ registered: false, enabled: false }),
});
