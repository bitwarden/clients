import { Meta, StoryObj } from "@storybook/angular";

import { DeviceType } from "@bitwarden/common/enums";

import { SETTINGS_STORY_META, settingsStory, stored } from "../settings-story";

/** The members of the `DesktopSettingsService` mock that the Advanced page's sections use. */
function advancedDesktopSettings() {
  const hardwareAcceleration = stored(true);
  const preventScreenshots = stored(true);
  return {
    hardwareAcceleration$: hardwareAcceleration.$,
    setHardwareAcceleration: hardwareAcceleration.set,
    preventScreenshots$: preventScreenshots.$,
    setPreventScreenshots: preventScreenshots.set,
  };
}

type Story = StoryObj;

export default {
  ...SETTINGS_STORY_META,
  title: "Desktop/Settings/Advanced",
  parameters: {
    ...SETTINGS_STORY_META.parameters,
    docs: {
      description: {
        component:
          "The Advanced settings page: privacy and performance. Services are mocked; switches " +
          "save into in-memory state.",
      },
    },
  },
} as Meta;

export const Advanced: Story = settingsStory({
  page: "advanced",
  desktopSettings: advancedDesktopSettings(),
});

/** The allow screenshots setting is not offered on Linux, so the Privacy section is hidden. */
export const AdvancedLinux: Story = settingsStory({
  page: "advanced",
  device: DeviceType.LinuxDesktop,
  desktopSettings: advancedDesktopSettings(),
});
