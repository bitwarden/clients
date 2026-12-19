import { Meta, StoryObj, moduleMetadata } from "@storybook/angular";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { FormFieldModule } from "../form-field";
import { MultiSelectComponent } from "../multi-select/multi-select.component";
import { SwitchComponent } from "../switch/switch.component";
import { I18nMockService } from "../utils/i18n-mock.service";

import { SelectComponent } from "./select.component";
import { SelectModule } from "./select.module";

export default {
  title: "Component Library/Form/Select",
  component: SelectComponent,
  decorators: [
    moduleMetadata({
      imports: [SelectModule, FormFieldModule, SwitchComponent],
      providers: [
        {
          provide: I18nService,
          useFactory: () => {
            return new I18nMockService({
              selectPlaceholder: "-- Select --",
            });
          },
        },
      ],
    }),
  ],
  args: {
    disabled: false,
  },
  parameters: {
    design: {
      type: "figma",
      url: "https://www.figma.com/design/Zt3YSeb6E6lebAffrNLa0h/Tailwind-Component-Library?node-id=13213-55392&t=b5tDKylm5sWm2yKo-4",
    },
  },
} as Meta;

type Story = StoryObj<MultiSelectComponent>;

export const Default: Story = {
  render: (args) => ({
    props: {
      ...args,
    },
    template: /*html*/ `
      <bit-form-field>
        <bit-label>Choose a value</bit-label>
        <bit-select [disabled]="disabled">
          <bit-option value="value1" label="Value 1" icon="bwi-shared-folder" description="Very cool hint text that is also incredibly long, so helpful that it will need to truncate if you shrink the window width"></bit-option>
          <bit-option value="value2" label="Value 2 very long label though so it will truncate on small screen" icon="bwi-shared-folder"></bit-option>
          <bit-option value="value3" label="Value 3" icon="bwi-shared-folder"></bit-option>
          <bit-option value="value4" label="Value 4" icon="bwi-shared-folder" disabled></bit-option>
        </bit-select>
      </bit-form-field>
    `,
  }),
  args: {},
};

export const Disabled: Story = {
  ...Default,
  args: {
    disabled: true,
  },
};

export const DisableSearch: Story = {
  render: (args) => ({
    props: {
      ...args,
    },
    template: /*html*/ `
      <bit-form-field>
        <bit-label>Rows per page</bit-label>
        <bit-select disableSearch>
          <bit-option [value]="10" label="10 rows"></bit-option>
          <bit-option [value]="25" label="25 rows"></bit-option>
          <bit-option [value]="50" label="50 rows"></bit-option>
          <bit-option [value]="100" label="100 rows"></bit-option>
        </bit-select>
      </bit-form-field>
    `,
  }),
  args: {},
  play: async ({ canvasElement }) => {
    const combobox = within(canvasElement).getByRole("combobox", { name: "Rows per page" });
    await userEvent.click(combobox);
    await userEvent.keyboard("5");
    const fifty = await screen.findByRole("option", { name: "50 rows" });
    await waitFor(() => expect(combobox).toHaveAttribute("aria-activedescendant", fifty.id));
    await expect(screen.getAllByRole("option")).toHaveLength(4);
  },
};

export const Card: Story = {
  render: (args) => ({
    props: {
      ...args,
    },
    template: /*html*/ `
      <div class="tw-flex tw-flex-col tw-gap-2">
        <bit-select-card icon="bwi-palette">
          <bit-select [disabled]="disabled" disableSearch>
            <bit-option value="system" label="System default"></bit-option>
            <bit-option value="light" label="Light"></bit-option>
            <bit-option value="dark" label="Dark"></bit-option>
          </bit-select>
          <bit-label>Theme</bit-label>
          <bit-hint>Change the application's color theme</bit-hint>
        </bit-select-card>
        <bit-form-control-card icon="bwi-eye">
          <bit-switch [disabled]="disabled"></bit-switch>
          <bit-label>Show website icons</bit-label>
          <bit-hint>Show a recognizable image next to each login</bit-hint>
        </bit-form-control-card>
      </div>
    `,
  }),
  args: {},
  play: async ({ canvasElement }) => {
    const combobox = within(canvasElement).getByRole("combobox", { name: "Theme" });
    await expect(combobox).toHaveAccessibleDescription("Change the application's color theme");
  },
};

export const IconTiles: Story = {
  render: (args) => ({
    props: {
      ...args,
    },
    template: /*html*/ `
      <bit-form-field>
        <bit-label>Choose a value</bit-label>
        <bit-select [disabled]="disabled">
          <bit-option value="login" label="Login" [iconTile]="{ icon: 'bwi-globe', variant: 'brand' }" description="Very cool hint text that is also incredibly long, so helpful that it will need to truncate if you shrink the window width"></bit-option>
          <bit-option value="card" label="Card with a very long label though so it will truncate on small screens" [iconTile]="{ icon: 'bwi-credit-card', variant: 'teal' }"></bit-option>
          <bit-option value="identity" label="Identity" [iconTile]="{ icon: 'bwi-id-card', variant: 'purple', emphasis: 'bold' }"></bit-option>
          <bit-option value="note" label="Note with a custom color" [iconTile]="{ icon: 'bwi-sticky-note', color: '#f8e71c' }"></bit-option>
          <bit-option value="sshKey" label="SSH key" [iconTile]="{ icon: 'bwi-key', variant: 'green' }" disabled></bit-option>
        </bit-select>
      </bit-form-field>
    `,
  }),
  args: {},
};
