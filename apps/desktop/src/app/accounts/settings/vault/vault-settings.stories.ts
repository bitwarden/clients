import { Meta, StoryObj } from "@storybook/angular";
import { of } from "rxjs";

import { ClearClipboardDelay } from "@bitwarden/common/autofill/constants";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { ClearClipboardDelaySetting } from "@bitwarden/common/autofill/types";
import { SyncService } from "@bitwarden/common/platform/sync";
import { HOUR, STORY_NOW } from "@bitwarden/storybook";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SETTINGS_STORY_META, settingsStory, stored } from "../settings-story";

/** Mocks of the services the Vault page's sections use. */
function vaultProviders() {
  const minimizeOnCopy = stored(false);
  const clearClipboard = stored<ClearClipboardDelaySetting | null>(
    ClearClipboardDelay.ThirtySeconds,
  );
  return [
    {
      provide: DesktopSettingsService,
      useValue: { minimizeOnCopy$: minimizeOnCopy.$, setMinimizeOnCopy: minimizeOnCopy.set },
    },
    {
      provide: AutofillSettingsServiceAbstraction,
      useValue: {
        clearClipboardDelay$: clearClipboard.$,
        setClearClipboardDelay: clearClipboard.set,
      },
    },
    {
      provide: SyncService,
      useValue: {
        lastSync$: () => of(new Date(STORY_NOW.getTime() - HOUR)),
        fullSync: async () => true,
      },
    },
  ];
}

type Story = StoryObj;

export default {
  ...SETTINGS_STORY_META,
  title: "Desktop/Settings/Vault",
  parameters: {
    ...SETTINGS_STORY_META.parameters,
    docs: {
      description: {
        component:
          "The Vault settings page: sync and clipboard. Services are mocked; switches and selects " +
          "save into in-memory state.",
      },
    },
  },
} as Meta;

export const Vault: Story = settingsStory({ page: "vault", providers: vaultProviders() });
