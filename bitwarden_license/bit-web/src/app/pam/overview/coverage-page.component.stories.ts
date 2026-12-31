import { importProvidersFrom } from "@angular/core";
import { ActivatedRoute, RouterModule } from "@angular/router";
import { Meta, StoryObj, applicationConfig, moduleMetadata } from "@storybook/angular";
import { of } from "rxjs";

import { GovernanceSdkService, GovernanceSummary } from "@bitwarden/bit-pam";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { enabledFlags } from "@bitwarden/storybook";
import { PreloadedEnglishI18nModule } from "@bitwarden/web-vault/app/core/tests";

import {
  provideStoryChangeDetection,
  provideStoryLogService,
  provideStoryWebHeader,
} from "../testing/story-fixtures";

import { CoveragePageComponent } from "./coverage-page.component";

/** The numbers in the Figma frame. */
const FIGMA_SUMMARY: GovernanceSummary = {
  collections: { total: 3, gated: 1, ungated: 2 },
  items: { total: 9, gated: 4, ungated: 5, gapped: 2 },
  rules: { enabled: 2 },
};

type Answer = "pending" | "fails" | GovernanceSummary;

function coverage(answer: Answer) {
  return moduleMetadata({
    providers: [
      {
        provide: GovernanceSdkService,
        useValue: {
          getSummary: () =>
            answer === "pending"
              ? new Promise<GovernanceSummary>(() => undefined)
              : answer === "fails"
                ? Promise.reject(new Error("summary read failed"))
                : Promise.resolve(answer),
        } satisfies GovernanceSdkService,
      },
      {
        provide: ActivatedRoute,
        useValue: { params: of({ organizationId: "org-1" }), data: of({}) },
      },
    ],
  });
}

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
export const Loading: Story = {
  decorators: [coverage("pending")],
};

/** The summary's example: two gapped items, one of three shared folders and 4 of 9 items covered. */
export const Ready: Story = {
  decorators: [coverage(FIGMA_SUMMARY)],
};

/**
 * Active rules but no shared folders and no items: nothing to measure, so no tile and no "Coverage
 * gaps" heading shows, only the table placeholder.
 */
export const NothingToMeasure: Story = {
  decorators: [
    coverage({
      collections: { total: 0, gated: 0, ungated: 0 },
      items: { total: 0, gated: 0, ungated: 0, gapped: 0 },
      rules: { enabled: 3 },
    }),
  ],
};

/** No enabled rule: no tiles or heading, and nothing in the table area (the table work's). */
export const NoRules: Story = {
  decorators: [coverage({ ...FIGMA_SUMMARY, rules: { enabled: 0 } })],
};

/** Every item in a shared folder is covered by an access rule, above the table placeholder. */
export const NoGaps: Story = {
  decorators: [
    coverage({
      collections: { total: 3, gated: 3, ungated: 0 },
      items: { total: 9, gated: 9, ungated: 0, gapped: 0 },
      rules: { enabled: 2 },
    }),
  ],
};

/** A failed read, which a 403 or 404 also produces: no tiles, heading or table area. */
export const LoadError: Story = {
  name: "Error",
  decorators: [coverage("fails")],
};
