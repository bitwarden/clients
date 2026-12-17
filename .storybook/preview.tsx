import { provideZoneChangeDetection } from "@angular/core";
import { setCompodocJson } from "@storybook/addon-docs/angular";
import { withThemeByClassName } from "@storybook/addon-themes";
import { applicationConfig, componentWrapperDecorator } from "@storybook/angular";
import type { Preview } from "@storybook/angular";

import { ClientType } from "@bitwarden/common/enums";

import {
  featureFlagDecorator,
  FEATURE_FLAG_CATALOG,
  FEATURE_FLAGS_GLOBAL,
  FEATURE_FLAGS_PARAM,
  providePreloadedI18n,
} from "@bitwarden/storybook";

import browserMessages from "../apps/browser/src/_locales/en/messages.json";
import desktopMessages from "../apps/desktop/src/locales/en/messages.json";
import webMessages from "../apps/web/src/locales/en/messages.json";
import docJson from "../documentation.json";

import { uiServiceDefaults } from "./ui-service-defaults";

setCompodocJson(docJson);

// Shared libs render in every client, so they get every client's keys, web's text first.
const sharedMessages = { ...desktopMessages, ...browserMessages, ...webMessages };

const clients = {
  browser: { i18n: providePreloadedI18n(browserMessages), type: ClientType.Browser },
  desktop: { i18n: providePreloadedI18n(desktopMessages), type: ClientType.Desktop },
  web: { i18n: providePreloadedI18n(webMessages), type: ClientType.Web },
};
const shared = { i18n: providePreloadedI18n(sharedMessages), type: ClientType.Web };

function clientFor(fileName: string) {
  const app = (["browser", "desktop", "web"] as const).find(
    (a) =>
      fileName.startsWith(`./apps/${a}/`) || fileName.startsWith(`./bitwarden_license/bit-${a}/`),
  );
  return app ? clients[app] : shared;
}

const wrapperDecorator = componentWrapperDecorator((story) => {
  return /*html*/ `
    <div class="tw-bg-bg-primary tw-px-5 tw-py-10 tw-@container">
      ${story}
    </div>
  `;
});

const preview: Preview = {
  decorators: [
    (story, context) => {
      const client = clientFor(context.parameters.fileName);
      return applicationConfig({
        // Story providers come after these, so a story's own version of any service wins.
        providers: [provideZoneChangeDetection(), client.i18n, ...uiServiceDefaults(client.type)],
      })(story, context);
    },
    featureFlagDecorator,
    withThemeByClassName({
      themes: {
        light: "theme_light",
        dark: "theme_dark",
      },
      defaultTheme: "light",
    }),
    wrapperDecorator,
  ],
  parameters: {
    // TEMP (CL-880): publish without snapshots while the grouping is reviewed. Remove before merge.
    chromatic: { disableSnapshot: true },
    a11y: {
      context: {
        include: ["#storybook-root", ".cdk-overlay-container"],
        exclude: [".cdk-visually-hidden"],
      },
    },
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/,
      },
    },
    options: {
      storySort: {
        method: "alphabetical",
        order: ["Documentation", ["Introduction", "Colors", "Icons"], "Component Library"],
      },
    },
    docs: {
      source: {
        type: "dynamic",
        excludeDecorators: true,
      },
    },
    backgrounds: {
      disabled: true,
    },
    // Published here (the preview can read the enum) so the manager's Feature
    // Flags panel can render the catalog without importing `@bitwarden/*`.
    // A parameter rather than a global: parameters are never diffed or written
    // to the URL, so this array survives the boundary intact.
    [FEATURE_FLAGS_PARAM]: { catalog: FEATURE_FLAG_CATALOG },
  },
  initialGlobals: {
    [FEATURE_FLAGS_GLOBAL]: [],
  },
  tags: ["autodocs"],
};

export default preview;
