import { Meta, StoryObj, moduleMetadata } from "@storybook/angular";

import { GovernanceTileComponent } from "./governance-tile.component";

export default {
  title: "Web/PAM/Governance/Tile",
  component: GovernanceTileComponent,
  decorators: [moduleMetadata({ imports: [GovernanceTileComponent] })],
  args: { label: "Coverage gaps", value: 9 },
} as Meta<GovernanceTileComponent>;

type Story = StoryObj<GovernanceTileComponent>;

export const Default: Story = {};

export const Caption: Story = { args: { caption: "Across 4 shared folders" } };

export const Percentage: Story = {
  args: { label: "Items covered", value: "84%", caption: "47 of 56 items" },
};

export const Large: Story = { args: { size: "large", caption: "Across 4 shared folders" } };
