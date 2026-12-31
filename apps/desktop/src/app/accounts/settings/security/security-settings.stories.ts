import { Meta, StoryObj } from "@storybook/angular";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { DeviceType } from "@bitwarden/common/enums";
import { SessionTimeoutTypeService } from "@bitwarden/common/key-management/session-timeout";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SessionTimeoutSettingsComponentService } from "@bitwarden/key-management-ui";

import { SETTINGS_STORY_META, SettingsStoryOptions, settingsStory } from "../settings-story";

/** Mocks of the services the Security page's sections use. */
function securityProviders() {
  return [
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

/** With a PIN and Windows Hello, the PIN and biometric restart settings both show. */
export const WindowsWithPin: Story = securityStory({
  device: DeviceType.WindowsDesktop,
  unlock: { pinSet: true },
});

/** A policy removes PIN unlock and biometrics aren't supported, so only Session timeout shows. */
export const WithoutUnlockMethods: Story = securityStory({
  unlock: { pinRemovedByPolicy: true, biometricsSupported: false, biometricUnlock: false },
});
