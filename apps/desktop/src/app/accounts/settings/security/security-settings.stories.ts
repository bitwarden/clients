import { Meta, StoryObj } from "@storybook/angular";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { DeviceType } from "@bitwarden/common/enums";
import { SessionTimeoutTypeService } from "@bitwarden/common/key-management/session-timeout";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { BiometricStateService, KeyService } from "@bitwarden/key-management";
import { SessionTimeoutSettingsComponentService } from "@bitwarden/key-management-ui";
import { AutoUnlockService } from "@bitwarden/unlock";

import {
  SETTINGS_STORY_META,
  SettingsStoryOptions,
  settingsStory,
  stored,
} from "../settings-story";

/** Mocks of the services the Security page's sections use. */
function securityProviders() {
  const promptAutomatically = stored(true);
  return [
    {
      provide: BiometricStateService,
      useValue: {
        promptAutomatically$: () => promptAutomatically.$,
        setPromptAutomatically: (value: boolean) => promptAutomatically.set(value),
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

function securityStory(options: Omit<SettingsStoryOptions, "page" | "providers"> = {}): Story {
  return settingsStory({ ...options, page: "security", providers: securityProviders() });
}

type Story = StoryObj;

export default {
  ...SETTINGS_STORY_META,
  title: "Desktop/Settings/Security",
  parameters: {
    ...SETTINGS_STORY_META.parameters,
    docs: {
      description: {
        component:
          "The Security settings page: unlock options and session timeout. Services are mocked; " +
          "switches save into in-memory state.",
      },
    },
  },
} as Meta;

export const MacOS: Story = securityStory();

/** Windows and Linux offer "require master password on app restart" under the biometric unlock switch. */
export const Windows: Story = securityStory({ device: DeviceType.WindowsDesktop });

export const Linux: Story = securityStory({ device: DeviceType.LinuxDesktop });

/** With a PIN set, "lock with master password on restart" shows under the PIN unlock switch. */
export const WithPin: Story = securityStory({ unlock: { pinSet: true } });

/** A policy removes PIN unlock and biometrics aren't supported, so only Session timeout shows. */
export const WithoutUnlockMethods: Story = securityStory({
  unlock: { pinRemovedByPolicy: true, biometricsSupported: false, biometricUnlock: false },
});
