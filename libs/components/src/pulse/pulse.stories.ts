import { Meta, moduleMetadata, StoryObj } from "@storybook/angular";

import { IconComponent } from "../icon";

import { PulseComponent } from "./pulse.component";

export default {
  title: "Component Library/Pulse",
  component: PulseComponent,
  decorators: [
    moduleMetadata({
      imports: [PulseComponent, IconComponent],
    }),
  ],
  args: {
    color: "accentPrimary",
  },
  argTypes: {
    color: {
      control: "select",
      options: ["accentPrimary", "brand"],
      description: "The color of the halo",
      table: {
        category: "Inputs",
        type: { summary: "PulseColor" },
        defaultValue: { summary: "accentPrimary" },
      },
    },
  },
  parameters: {
    // Chromatic snapshots the last frame, where the halo is invisible.
    chromatic: { disableSnapshot: true },
  },
} as Meta<PulseComponent>;

type Story = StoryObj<PulseComponent>;

export const Default: Story = {
  render: (args) => ({
    props: args,
    template: `
      <bit-pulse [color]="color">
        <bit-icon name="bwi-bell" class="tw-text-fg-brand"></bit-icon>
      </bit-pulse>
    `,
  }),
};

export const Colors: Story = {
  render: () => ({
    template: `
      <div class="tw-flex tw-items-center tw-gap-4">
        <bit-pulse color="accentPrimary">
          <bit-icon name="bwi-bell" class="tw-text-fg-accent-primary"></bit-icon>
        </bit-pulse>
        <bit-pulse color="brand">
          <bit-icon name="bwi-bell" class="tw-text-fg-brand"></bit-icon>
        </bit-pulse>
      </div>
    `,
  }),
};
