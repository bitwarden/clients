import { provideRouter } from "@angular/router";
import { Meta, StoryObj, applicationConfig, moduleMetadata } from "@storybook/angular";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { I18nMockService } from "@bitwarden/components";

import { coverageStat } from "./governance-coverage";
import { GovernanceCoverageSummaryComponent } from "./governance-coverage-summary.component";

export default {
  title: "Web/PAM/Governance/Coverage summary",
  component: GovernanceCoverageSummaryComponent,
  decorators: [
    moduleMetadata({
      imports: [GovernanceCoverageSummaryComponent],
      providers: [
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              pamGovernanceCoverageSummary: "Summary",
              pamGovernanceScanning: "Scanning items.",
              pamGovernanceCoverageGapsLabel: "Items with coverage gaps",
              pamGovernanceCoverageGapsCaptionSharedFolder: "Can be opened without a request",
              pamGovernanceCoverageFoldersLabelSharedFolder: "Shared folders covered",
              pamGovernanceCoverageOfTotalFoldersSharedFolder:
                "__$1__ of __$2__ shared folders have an enabled access rule",
              pamGovernanceCoverageItemsLabel: "Items covered",
              pamGovernanceCoverageOfTotalItems:
                "__$1__ of __$2__ items have an enabled access rule",
            }),
        },
      ],
    }),
    applicationConfig({
      providers: [provideRouter([])],
    }),
  ],
  args: {
    loading: false,
    summary: { gaps: 9, folders: coverageStat(4, 8), items: coverageStat(47, 56) },
  },
} as Meta<GovernanceCoverageSummaryComponent>;

type Story = StoryObj<GovernanceCoverageSummaryComponent>;

export const Default: Story = {};

export const Loading: Story = { args: { loading: true } };

/** Zero is a computed figure, so it shows. */
export const NoGaps: Story = {
  args: { summary: { gaps: 0, folders: coverageStat(8, 8), items: coverageStat(56, 56) } },
};

/** Metrics that are not computed over the whole organization leave no card and no trace. */
export const SomeHidden: Story = {
  args: { summary: { gaps: 9, folders: null, items: coverageStat(47, 56) } },
};

/** With every metric hidden nothing renders, heading included. */
export const AllHidden: Story = {
  args: { summary: { gaps: null, folders: null, items: null } },
};
