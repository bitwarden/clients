import { Meta, moduleMetadata, StoryObj } from "@storybook/angular";

import { BerryComponent } from "./berry.component";

export default {
  title: "Component Library/Berry",
  component: BerryComponent,
  decorators: [
    moduleMetadata({
      imports: [BerryComponent],
    }),
  ],
  args: {
    type: "count",
    variant: "primary",
    value: 5,
    maxDigits: undefined,
    pulse: false,
  },
  argTypes: {
    type: {
      control: "select",
      options: ["status", "count"],
      description: "The type of the berry, which determines its size and content",
      table: {
        category: "Inputs",
        type: { summary: '"status" | "count"' },
        defaultValue: { summary: '"count"' },
      },
    },
    variant: {
      control: "select",
      options: ["primary", "subtle", "success", "warning", "danger", "contrast", "premium"],
      description: "The visual style variant of the berry",
      table: {
        category: "Inputs",
        type: { summary: "BerryVariant" },
        defaultValue: { summary: "primary" },
      },
    },
    value: {
      control: "number",
      description:
        "Optional value to display for berries with type 'count'. If undefined, a small berry is shown. If 0 or negative, the berry is hidden.",
      table: {
        category: "Inputs",
        type: { summary: "number | undefined" },
        defaultValue: { summary: "undefined" },
      },
    },
    maxDigits: {
      control: "number",
      description:
        "Limits the number of digits displayed in a count berry. When the value reaches or exceeds 10^maxDigits, it displays the maximum representable value followed by + (e.g., maxDigits=2 shows 99+ for values ≥ 100). If undefined, the full value is shown.",
      table: {
        category: "Inputs",
        type: { summary: "number | undefined" },
        defaultValue: { summary: "undefined" },
      },
    },
    pulse: {
      control: "boolean",
      description: "Pulses a premium berry on render. Ignored by other variants.",
      table: {
        category: "Inputs",
        type: { summary: "boolean" },
        defaultValue: { summary: "false" },
      },
    },
  },
  parameters: {
    design: {
      type: "figma",
      url: "https://www.figma.com/design/Zt3YSeb6E6lebAffrNLa0h/branch/rKUVGKb7Kw3d6YGoQl6Ho7/Tailwind-Component-Library?node-id=38367-199458&p=f&m=dev",
    },
  },
} as Meta<BerryComponent>;

type Story = StoryObj<BerryComponent>;

export const Primary: Story = {
  render: (args) => ({
    props: args,
    template: `<bit-berry [type]="type" [variant]="variant" [value]="value" [pulse]="pulse"></bit-berry>`,
  }),
};

export const statusType: Story = {
  render: (args) => ({
    props: args,
    template: `
        <div class="tw-flex tw-items-center tw-gap-4">
            <bit-berry [type]="'status'" variant="primary"></bit-berry>
            <bit-berry [type]="'status'" variant="subtle"></bit-berry>
            <bit-berry [type]="'status'" variant="success"></bit-berry>
            <bit-berry [type]="'status'" variant="warning"></bit-berry>
            <bit-berry [type]="'status'" variant="danger"></bit-berry>
            <bit-berry [type]="'status'" variant="premium"></bit-berry>
            <div class="tw-p-2 tw-bg-bg-contrast">
              <bit-berry [type]="'status'" variant="contrast"></bit-berry>
            </div>
        </div>
    `,
  }),
};

export const countType: Story = {
  render: (args) => ({
    props: args,
    template: `
        <div class="tw-flex tw-items-center tw-gap-4">
            <bit-berry [value]="5"></bit-berry>
            <bit-berry [value]="50"></bit-berry>
            <bit-berry [value]="500"></bit-berry>
            <bit-berry [value]="5000"></bit-berry>
        </div>
    `,
  }),
};

export const WithMaxDigits: Story = {
  render: (args) => ({
    props: args,
    template: `<bit-berry [maxDigits]="maxDigits" [type]="type" [variant]="variant" [value]="value"></bit-berry>`,
  }),
  args: {
    value: 100,
    maxDigits: 2,
  },
};

export const Premium: Story = {
  render: (args) => ({
    props: args,
    template: `
        <div class="tw-flex tw-items-center tw-gap-4">
            <bit-berry type="status" variant="premium" pulse></bit-berry>
            <bit-berry variant="premium" [value]="5" pulse></bit-berry>
        </div>
    `,
  }),
};

export const AllVariants: Story = {
  render: () => ({
    template: `
    <div class="tw-flex tw-flex-col tw-gap-4">
        <div class="tw-flex tw-items-center tw-gap-4">
            <span class="tw-w-20">Primary:</span>
            <bit-berry type="status" variant="primary"></bit-berry>
            <bit-berry variant="primary" [value]="5"></bit-berry>
            <bit-berry variant="primary" [value]="50"></bit-berry>
            <bit-berry variant="primary" [value]="500"></bit-berry>
            <bit-berry variant="primary" [value]="5000"></bit-berry>
        </div>

        <div class="tw-flex tw-items-center tw-gap-4">
            <span class="tw-w-20">Subtle:</span>
            <bit-berry type="status"variant="subtle"></bit-berry>
            <bit-berry variant="subtle" [value]="5"></bit-berry>
            <bit-berry variant="subtle" [value]="50"></bit-berry>
            <bit-berry variant="subtle" [value]="500"></bit-berry>
            <bit-berry variant="subtle" [value]="5000"></bit-berry>
        </div>

        <div class="tw-flex tw-items-center tw-gap-4">
            <span class="tw-w-20">Success:</span>
            <bit-berry type="status" variant="success"></bit-berry>
            <bit-berry variant="success" [value]="5"></bit-berry>
            <bit-berry variant="success" [value]="50"></bit-berry>
            <bit-berry variant="success" [value]="500"></bit-berry>
            <bit-berry variant="success" [value]="5000"></bit-berry>
        </div>

        <div class="tw-flex tw-items-center tw-gap-4">
            <span class="tw-w-20">Warning:</span>
            <bit-berry type="status" variant="warning"></bit-berry>
            <bit-berry variant="warning" [value]="5"></bit-berry>
            <bit-berry variant="warning" [value]="50"></bit-berry>
            <bit-berry variant="warning" [value]="500"></bit-berry>
            <bit-berry variant="warning" [value]="5000"></bit-berry>
        </div>

        <div class="tw-flex tw-items-center tw-gap-4">
            <span class="tw-w-20">Danger:</span>
            <bit-berry type="status" variant="danger"></bit-berry>
            <bit-berry variant="danger" [value]="5"></bit-berry>
            <bit-berry variant="danger" [value]="50"></bit-berry>
            <bit-berry variant="danger" [value]="500"></bit-berry>
            <bit-berry variant="danger" [value]="5000"></bit-berry>
        </div>

        <div class="tw-flex tw-items-center tw-gap-4">
            <span class="tw-w-20">Premium:</span>
            <bit-berry type="status" variant="premium"></bit-berry>
            <bit-berry variant="premium" [value]="5"></bit-berry>
            <bit-berry variant="premium" [value]="50"></bit-berry>
            <bit-berry variant="premium" [value]="500"></bit-berry>
            <bit-berry variant="premium" [value]="5000"></bit-berry>
        </div>

        <div class="tw-flex tw-items-center tw-gap-4 tw-bg-bg-contrast">
            <span class="tw-w-20 tw-text-fg-contrast">Contrast:</span>
            <bit-berry type="status" variant="contrast"></bit-berry>
            <bit-berry variant="contrast" [value]="5"></bit-berry>
            <bit-berry variant="contrast" [value]="50"></bit-berry>
            <bit-berry variant="contrast" [value]="500"></bit-berry>
            <bit-berry variant="contrast" [value]="5000"></bit-berry>
        </div>
    </div>
    `,
  }),
};
