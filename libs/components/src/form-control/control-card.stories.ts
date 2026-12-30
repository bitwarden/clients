import { Meta, moduleMetadata, StoryObj, componentWrapperDecorator } from "@storybook/angular";
import { expect, within } from "storybook/test";

import { BadgeComponent } from "../badge";
import { ButtonModule } from "../button";

import { ControlCardComponent } from "./control-card.component";
import { FormControlModule } from "./form-control.module";

export default {
  title: "Component Library/Form/Control Card",
  component: ControlCardComponent,
  decorators: [
    componentWrapperDecorator((story) => {
      return /* HTML */ `<div class="tw-max-w-[600px]">${story}</div>`;
    }),
    moduleMetadata({
      imports: [FormControlModule, ButtonModule, BadgeComponent],
    }),
  ],
  args: {
    disabled: false,
  },
} as Meta<ControlCardComponent>;

type Story = StoryObj<ControlCardComponent>;

export const WithAction: Story = {
  render: (args) => ({
    props: args,
    template: /* HTML */ `
      <bit-control-card #card icon="bwi-refresh" [disabled]="disabled">
        <bit-label>Sync vault</bit-label>
        <bit-hint>Last sync: 12/14/2026, 9:41 AM</bit-hint>
        <button
          type="button"
          bitButton
          buttonType="secondary"
          size="small"
          [disabled]="disabled"
          [attr.aria-describedby]="card.describedBy()"
        >
          Sync now
        </button>
      </bit-control-card>
    `,
  }),
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole("button", { name: "Sync now" });
    await expect(button).toHaveAccessibleDescription("Sync vault Last sync: 12/14/2026, 9:41 AM");
  },
};

export const Inactive: Story = {
  ...WithAction,
  args: {
    disabled: true,
  },
};

export const WithLabelEnd: Story = {
  render: (args) => ({
    props: args,
    template: /* HTML */ `
      <bit-control-card #card icon="bwi-passkey" [disabled]="disabled">
        <bit-label>
          Passkey provider
          <span slot="end" bitBadge variant="success" size="small">On</span>
        </bit-label>
        <bit-hint>Use Bitwarden to save and sign in with passkeys</bit-hint>
        <button
          type="button"
          bitButton
          buttonType="secondary"
          size="small"
          [attr.aria-describedby]="card.describedBy()"
        >
          Manage in system settings
        </button>
      </bit-control-card>
    `,
  }),
};
