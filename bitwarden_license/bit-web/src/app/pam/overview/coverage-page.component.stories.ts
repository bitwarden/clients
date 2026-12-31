import { importProvidersFrom } from "@angular/core";
import { RouterModule } from "@angular/router";
import { Meta, StoryObj, applicationConfig } from "@storybook/angular";

import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { enabledFlags } from "@bitwarden/storybook";
import { PreloadedEnglishI18nModule } from "@bitwarden/web-vault/app/core/tests";

import {
  provideStoryChangeDetection,
  provideStoryLogService,
  provideStoryWebHeader,
} from "../testing/story-fixtures";

import { CoveragePageComponent } from "./coverage-page.component";

export default {
  title: "Web/PAM/Coverage Insights",
  component: CoveragePageComponent,
  decorators: [
    applicationConfig({
      providers: [
        provideStoryChangeDetection(),
        importProvidersFrom(PreloadedEnglishI18nModule),
        // A wildcard route, since the header resolves its links against the router and the bare
        // `iframe.html` URL matches nothing in an empty route table (NG04002).
        importProvidersFrom(RouterModule.forRoot([{ path: "**", children: [] }])),
        provideStoryLogService(),
        ...provideStoryWebHeader(),
      ],
    }),
  ],
  render: () => ({ template: `<app-pam-coverage-page />` }),
  // `app-header` reads this flag, so its layout matches the page's.
  globals: enabledFlags(FeatureFlag.VFO1Foundation),
} as Meta<CoveragePageComponent>;

type Story = StoryObj<CoveragePageComponent>;

/** The page while it scans: the tiles and the table as placeholders. */
export const Loading: Story = {};
