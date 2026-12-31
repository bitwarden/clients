import { CommonModule } from "@angular/common";
import { ChangeDetectionStrategy, Component, importProvidersFrom } from "@angular/core";
import { RouterModule } from "@angular/router";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";

import {
  GeneratorActive,
  GeneratorInactive,
  HealthActive,
  HealthInactive,
  SendActive,
  SendInactive,
  SettingsActive,
  SettingsInactive,
  VaultActive,
  VaultInactive,
} from "@bitwarden/assets/svg";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { I18nPipe } from "@bitwarden/ui-common";

import { BerryComponent, BerryVariant } from "../berry";
import { ButtonModule } from "../button";
import { PopoverModule } from "../popover";
import { I18nMockService } from "../utils";

import { BottomNavItemComponent } from "./bottom-nav-item.component";
import { BottomNavigationComponent } from "./bottom-navigation.component";

@Component({
  selector: "story-container",
  template: `
    <div
      class="tw-h-[640px] tw-w-[480px] tw-flex tw-flex-col tw-border tw-border-solid tw-border-secondary-300"
    >
      <ng-content></ng-content>
    </div>
  `,
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StoryContainerComponent {}

@Component({
  selector: "story-page",
  template: `<div class="tw-p-4 tw-text-main">{{ name }} page</div>`,
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StoryPageComponent {
  name = "";
}

export default {
  title: "Component Library/Bottom Navigation",
  component: BottomNavigationComponent,
  decorators: [
    moduleMetadata({
      imports: [
        CommonModule,
        RouterModule,
        I18nPipe,
        BottomNavigationComponent,
        BottomNavItemComponent,
        BerryComponent,
        ButtonModule,
        PopoverModule,
        StoryContainerComponent,
        StoryPageComponent,
      ],
      providers: [
        {
          provide: I18nService,
          useFactory: () => {
            return new I18nMockService({
              vault: "Vault",
              generator: "Generator",
              send: "Send",
              health: "Health",
              settings: "Settings",
              close: "Close",
              labelWithNotification: (label: string | undefined) => `${label}: New Notification`,
            });
          },
        },
      ],
    }),
    applicationConfig({
      providers: [
        importProvidersFrom(
          RouterModule.forRoot(
            [
              { path: "", redirectTo: "tabs/vault", pathMatch: "full" },
              { path: "tabs/vault", component: StoryPageComponent },
              { path: "tabs/generator", component: StoryPageComponent },
              { path: "tabs/send", component: StoryPageComponent },
              { path: "tabs/health", component: StoryPageComponent },
              { path: "tabs/settings", component: StoryPageComponent },
              { path: "**", redirectTo: "tabs/vault" },
            ],
            { useHash: true },
          ),
        ),
      ],
    }),
  ],
} as Meta;

type Story = StoryObj<BottomNavigationComponent & { berry?: BerryVariant }>;

const navTemplate = /*html*/ `
  <story-container>
    <div class="tw-flex-1 tw-overflow-y-auto">
      <router-outlet></router-outlet>
    </div>
    <bit-bottom-navigation>
      <bit-bottom-nav-item route="/tabs/vault" [icon]="VaultInactive" [iconActive]="VaultActive">
        {{ "vault" | i18n }}
      </bit-bottom-nav-item>
      <bit-bottom-nav-item
        route="/tabs/generator"
        [icon]="GeneratorInactive"
        [iconActive]="GeneratorActive"
      >
        {{ "generator" | i18n }}
      </bit-bottom-nav-item>
      <bit-bottom-nav-item route="/tabs/send" [icon]="SendInactive" [iconActive]="SendActive">
        {{ "send" | i18n }}
      </bit-bottom-nav-item>
      <bit-bottom-nav-item route="/tabs/health" [icon]="HealthInactive" [iconActive]="HealthActive">
        {{ "health" | i18n }}
      </bit-bottom-nav-item>
      <bit-bottom-nav-item
        route="/tabs/settings"
        [icon]="SettingsInactive"
        [iconActive]="SettingsActive"
      >
        @if (berry) {
          <bit-berry type="status" [variant]="berry"></bit-berry>
        }
        {{ "settings" | i18n }}
      </bit-bottom-nav-item>
    </bit-bottom-navigation>
  </story-container>`;

const icons = {
  VaultInactive,
  VaultActive,
  GeneratorInactive,
  GeneratorActive,
  SendInactive,
  SendActive,
  HealthInactive,
  HealthActive,
  SettingsInactive,
  SettingsActive,
};

export const Default: Story = {
  render: (args) => ({
    props: { ...icons, ...args },
    template: navTemplate,
  }),
};

export const WithBerry: Story = {
  render: (args) => ({
    props: { ...icons, ...args },
    template: navTemplate,
  }),
  argTypes: {
    berry: {
      options: ["primary", "subtle", "success", "warning", "danger", "accentPrimary", "contrast"],
      control: { type: "select" },
    },
  },
  args: {
    berry: "danger",
  },
};

const popoverTemplate = /*html*/ `
  <story-container>
    <div class="tw-flex-1 tw-overflow-y-auto">
      <router-outlet></router-outlet>
    </div>
    <bit-bottom-navigation>
      <bit-bottom-nav-item route="/tabs/vault" [icon]="VaultInactive" [iconActive]="VaultActive">
        {{ "vault" | i18n }}
      </bit-bottom-nav-item>
      <bit-bottom-nav-item
        route="/tabs/generator"
        [icon]="GeneratorInactive"
        [iconActive]="GeneratorActive"
      >
        {{ "generator" | i18n }}
      </bit-bottom-nav-item>
      <bit-bottom-nav-item route="/tabs/send" [icon]="SendInactive" [iconActive]="SendActive">
        {{ "send" | i18n }}
      </bit-bottom-nav-item>
      <bit-bottom-nav-item
        route="/tabs/health"
        [icon]="HealthInactive"
        [iconActive]="HealthActive"
        [bitPopoverAnchorFor]="tabPopover"
        [popoverOpen]="true"
        [spotlight]="spotlight"
        position="above-center"
      >
        <bit-berry type="status" variant="danger"></bit-berry>
        {{ "health" | i18n }}
      </bit-bottom-nav-item>
      <bit-bottom-nav-item
        route="/tabs/settings"
        [icon]="SettingsInactive"
        [iconActive]="SettingsActive"
      >
        {{ "settings" | i18n }}
      </bit-bottom-nav-item>
    </bit-bottom-navigation>
  </story-container>

  <bit-popover [title]="'Check your vault health'" #tabPopover>
    See which of your passwords are weak, reused, or exposed in a data breach.
    <bit-popover-footer>
      <button type="button" bitButton buttonType="primary">Got it</button>
    </bit-popover-footer>
  </bit-popover>`;

/** A popover anchored to a tab, as a product tour or upsell would show it. */
export const WithPopover: StoryObj<{ spotlight: boolean }> = {
  render: (args) => ({
    props: { ...icons, ...args },
    template: popoverTemplate,
  }),
  args: {
    spotlight: false,
  },
};
