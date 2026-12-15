import { OverlayModule } from "@angular/cdk/overlay";
import { Meta, StoryObj, moduleMetadata } from "@storybook/angular";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { BerryComponent } from "../berry";
import { ButtonModule } from "../button";
import { IconModule } from "../icon";
import { IconTileComponent } from "../icon-tile";
import { I18nMockService } from "../utils";

import { MenuTriggerForDirective } from "./menu-trigger-for.directive";
import { MenuModule } from "./menu.module";

export default {
  title: "Component Library/Menu",
  component: MenuTriggerForDirective,
  decorators: [
    moduleMetadata({
      imports: [
        MenuModule,
        OverlayModule,
        ButtonModule,
        IconModule,
        IconTileComponent,
        BerryComponent,
      ],
      providers: [
        {
          provide: I18nService,
          useValue: new I18nMockService({ loading: "Loading" }),
        },
      ],
    }),
  ],
  parameters: {
    design: {
      type: "figma",
      url: "https://www.figma.com/design/Zt3YSeb6E6lebAffrNLa0h/Tailwind-Component-Library?node-id=16329-40144&t=b5tDKylm5sWm2yKo-11",
    },
  },
} as Meta;

type Story = StoryObj<MenuTriggerForDirective>;

const DefaultMenuTemplate = `
  <bit-menu #myMenu>
    <a href="#" bitMenuItem>Anchor link</a>
    <a href="#" bitMenuItem>Another link</a>
    <button type="button" bitMenuItem>Button</button>
    <button type="button" bitMenuItem variant="danger">
      Danger button
    </button>
    <bit-menu-divider></bit-menu-divider>
    <button type="button" bitMenuItem>
      <bit-icon name="bwi-key" slot="start" />
      Button with icons
      <bit-icon name="bwi-angle-right" slot="end" />
    </button>
    <button type="button" bitMenuItem variant="danger">
      <bit-icon name="bwi-trash" slot="start" />
      Danger button with icon
    </button>
    <button type="button" bitMenuItem disabled>
      <bit-icon name="bwi-clone" slot="start" />
      Disabled button
    </button>
  </bit-menu>
`;

export const OpenMenu: Story = {
  render: () => ({
    template: /*html*/ `
      <div class="tw-h-72">
        <div class="cdk-overlay-pane bit-menu-panel">
          <ng-container *ngTemplateOutlet="myMenu.templateRef()"></ng-container>
        </div>
      </div>
      ${DefaultMenuTemplate}
      `,
  }),
};

export const ClosedMenu: Story = {
  render: () => ({
    template: /*html*/ `
      <div class="tw-h-80">
        <button type="button" bitButton buttonType="secondary" [bitMenuTriggerFor]="myMenu">Open menu</button>
      </div>
      ${DefaultMenuTemplate}
      `,
  }),
};

export const IconTileMenu: Story = {
  render: () => ({
    template: /*html*/ `
      <bit-menu #myMenu="menuComponent">
        <button type="button" bitMenuItem>
          <bit-icon-tile icon="bwi-globe" variant="brand" size="xs" slot="start" />
          Login
        </button>
        <button type="button" bitMenuItem>
          <bit-icon-tile icon="bwi-credit-card" variant="teal" size="xs" slot="start" />
          Card
        </button>
        <button type="button" bitMenuItem>
          <bit-icon-tile icon="bwi-id-card" variant="purple" size="xs" slot="start" />
          Identity
        </button>
        <button type="button" bitMenuItem>
          <bit-icon-tile icon="bwi-sticky-note" variant="orange" size="xs" slot="start" />
          Note
        </button>
        <button type="button" bitMenuItem>
          <bit-icon-tile icon="bwi-key" variant="green" size="xs" slot="start" />
          SSH Key
        </button>
        <bit-menu-divider></bit-menu-divider>
        <button type="button" bitMenuItem disabled>
          <bit-icon-tile icon="bwi-folder" variant="gray" size="xs" slot="start" />
          Disabled item
        </button>
      </bit-menu>

      <div class="tw-w-[200px]">
        <ng-container *ngTemplateOutlet="myMenu.templateRef()"></ng-container>
      </div>
      `,
  }),
};

export const ActionMenu: Story = {
  render: () => ({
    template: /*html*/ `
      <bit-menu #myMenu="menuComponent">
        <button type="button" bitMenuItem>
          <bit-icon name="bwi-globe" slot="start" />
          Login
        </button>
        <button type="button" bitMenuItem>
          <bit-icon name="bwi-credit-card" slot="start" />
          Card
        </button>
        <button type="button" bitMenuItem>
          <bit-icon name="bwi-id-card" slot="start" />
          Identity
        </button>
        <button type="button" bitMenuItem>
          <bit-icon name="bwi-sticky-note" slot="start" />
          Note
        </button>
        <button type="button" bitMenuItem>
          <bit-icon name="bwi-key" slot="start" />
          SSH Key
        </button>
        <bit-menu-divider></bit-menu-divider>
        <button type="button" bitMenuItem>
          <bit-icon name="bwi-folder" slot="start" />
          Folder
        </button>
        <button type="button" bitMenuItem>
          <bit-icon name="bwi-shared-folder" slot="start" />
          Shared folder
        </button>
      </bit-menu>

      <bit-menu #noIconsMenu="menuComponent">
        <button type="button" bitMenuItem>
          Autofill
        </button>
        <button type="button" bitMenuItem>
          Favorite
        </button>
        <button type="button" bitMenuItem>
          Edit
        </button>
        <button type="button" bitMenuItem>
          Clone
        </button>
        <button type="button" bitMenuItem>
          Add to shared folder
        </button>
        <bit-menu-divider></bit-menu-divider>
        <button type="button" bitMenuItem variant="danger">
          Delete
        </button>
      </bit-menu>

      <div class="tw-flex tw-gap-4">
        <div class="tw-w-[200px]">
          <ng-container *ngTemplateOutlet="myMenu.templateRef()"></ng-container>
        </div>
        <div class="tw-w-[200px]">
          <ng-container *ngTemplateOutlet="noIconsMenu.templateRef()"></ng-container>
        </div>
      </div>
      `,
  }),
};

export const WithBerry: Story = {
  render: () => ({
    template: /*html*/ `
      <div class="tw-h-64">
        <div class="cdk-overlay-pane bit-menu-panel">
          <ng-container *ngTemplateOutlet="berryMenu.templateRef()"></ng-container>
        </div>
      </div>
      <bit-menu #berryMenu>
        <button type="button" bitMenuItem>
          <bit-icon name="bwi-pencil-square" slot="start" />
          Edit
          <bit-berry type="status" variant="premium"></bit-berry>
        </button>
        <button type="button" bitMenuItem class="tw-test-hover">
          <bit-icon name="bwi-pencil-square" slot="start" />
          Edit
          <bit-berry type="status" variant="premium"></bit-berry>
        </button>
        <button type="button" bitMenuItem class="tw-test-focus-visible">
          <bit-icon name="bwi-pencil-square" slot="start" />
          Edit
          <bit-berry type="status" variant="premium"></bit-berry>
        </button>
        <button type="button" bitMenuItem disabled>
          <bit-icon name="bwi-pencil-square" slot="start" />
          Edit
          <bit-berry type="status" variant="premium"></bit-berry>
        </button>
        <button type="button" bitMenuItem>
          <bit-icon name="bwi-clone" slot="start" />
          Clone
          <bit-berry type="status" variant="premium"></bit-berry>
          <span slot="end">456</span>
        </button>
      </bit-menu>
    `,
  }),
  parameters: {
    chromatic: {
      modes: {
        light: { theme: "light" },
        dark: { theme: "dark" },
      },
    },
  },
};
