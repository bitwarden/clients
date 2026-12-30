import { Meta, StoryObj } from "@storybook/angular";
import { expect, userEvent, waitFor, within } from "storybook/test";

import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { ThemeTypes } from "@bitwarden/common/platform/enums/theme-type.enum";
import { ThemeStateService } from "@bitwarden/common/platform/theming/theme-state.service";
import { VaultCopyButtonsService } from "@bitwarden/vault";

import { SETTINGS_STORY_META, settingsStory, stored } from "../settings-story";

/** Mocks of the services the General page's sections use. */
function generalProviders() {
  const showFavicons = stored(true);
  const showQuickCopyActions = stored(false);
  const theme = stored<string>(ThemeTypes.System);
  return [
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

/** The members of the `DesktopSettingsService` mock that the General page's sections use. */
function generalDesktopSettings() {
  const runInBackground = stored(true);
  const openAtLogin = stored(false);
  return {
    runInBackground$: runInBackground.$,
    setRunInBackground: runInBackground.set,
    openAtLogin$: openAtLogin.$,
    setOpenAtLogin: openAtLogin.set,
  };
}

const generalStory = (): Story =>
  settingsStory({
    page: "general",
    desktopSettings: generalDesktopSettings(),
    providers: generalProviders(),
  });

export default {
  ...SETTINGS_STORY_META,
  title: "Desktop/Settings/General",
  parameters: {
    ...SETTINGS_STORY_META.parameters,
    docs: {
      description: {
        component:
          "The General settings page, with the Settings header's breadcrumbs and search. " +
          "Services are mocked; switches and selects save into in-memory state.",
      },
    },
  },
} as Meta;

/** The header's breadcrumbs name the page, so it is the only page heading. */
export const General: Story = {
  ...generalStory(),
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
  ...generalStory(),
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
