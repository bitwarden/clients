import { provideRouter } from "@angular/router";
import { Meta, StoryObj, applicationConfig, moduleMetadata } from "@storybook/angular";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { I18nMockService } from "@bitwarden/components";

import { GovernanceTileComponent } from "./governance-tile.component";

export default {
  title: "Web/PAM/Governance/Tile",
  component: GovernanceTileComponent,
  decorators: [
    moduleMetadata({
      imports: [GovernanceTileComponent],
      providers: [
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              progressBar: "Progress bar",
              percentageCompleted: "$1% completed",
            }),
        },
      ],
    }),
    applicationConfig({ providers: [provideRouter([])] }),
  ],
  args: { label: "Pending approvals", value: 4 },
} as Meta<GovernanceTileComponent>;

type Story = StoryObj<GovernanceTileComponent>;

export const Default: Story = {};

export const Progress: Story = {
  args: {
    label: "Collections protected",
    value: 6,
    progress: { value: 6, total: 10, label: "6 of 10 collections protected" },
  },
};

export const Large: Story = {
  args: {
    size: "large",
    label: "Protected collections",
    value: 6,
    progress: { value: 6, total: 10, label: "6 of 10 collections protected" },
  },
};

export const Emphasis: Story = {
  args: { size: "large", emphasis: true, label: "Managed credentials without a rule", value: 12 },
};

export const Caption: Story = { args: { value: 3, captionText: "of 4 rules" } };

export const Linked: Story = {
  args: { link: ["/organizations", "org-1", "pam", "audit"], linkLabel: "View audit log" },
};
