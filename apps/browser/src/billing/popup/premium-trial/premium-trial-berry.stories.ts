import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { provideRouter, withHashLocation } from "@angular/router";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { of } from "rxjs";

import {
  HealthActive,
  HealthInactive,
  SendActive,
  SendInactive,
  SettingsActive,
  SettingsInactive,
  VaultActive,
  VaultInactive,
} from "@bitwarden/assets/svg";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CipherId } from "@bitwarden/common/types/guid";
import {
  BerryComponent,
  BottomNavigationComponent,
  BottomNavItemComponent,
  I18nMockService,
  IconButtonModule,
  MenuModule,
} from "@bitwarden/components";

import { PremiumTrialBerry, PremiumTrialBerryService } from "./premium-trial-berry.service";
import {
  OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE,
  PremiumTrialMenuBerryComponent,
} from "./premium-trial-menu-berry.component";

/** The trial's dots on the extension's tabs. */
@Component({
  selector: "app-premium-trial-berry-story",
  template: `
    <div
      class="tw-flex tw-w-96 tw-flex-col tw-gap-8 tw-border tw-border-solid tw-border-secondary-300"
    >
      <bit-bottom-navigation>
        @for (tab of tabs; track tab.page) {
          <bit-bottom-nav-item [route]="tab.page" [icon]="tab.icon" [iconActive]="tab.iconActive">
            @if (tab.trial && tabDots()) {
              <bit-berry type="status" variant="premium" pulse></bit-berry>
            } @else if (tab.notification) {
              <!-- A notification's red dot, for comparison. -->
              <bit-berry type="status" variant="danger"></bit-berry>
            }
            {{ tab.label }}
          </bit-bottom-nav-item>
        }
      </bit-bottom-navigation>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BerryComponent, BottomNavigationComponent, BottomNavItemComponent],
})
class PremiumTrialBerryStoryComponent {
  /** Whether the Health and Send tabs carry the trial's dot. */
  readonly tabDots = input(false);

  protected readonly tabs = [
    { label: "Vault", page: "/tabs/vault", icon: VaultInactive, iconActive: VaultActive },
    {
      label: "Send",
      page: "/tabs/send",
      icon: SendInactive,
      iconActive: SendActive,
      trial: true,
    },
    {
      label: "Health",
      page: "/tabs/health",
      icon: HealthInactive,
      iconActive: HealthActive,
      trial: true,
    },
    {
      label: "Settings",
      page: "/tabs/settings",
      icon: SettingsInactive,
      iconActive: SettingsActive,
      notification: true,
    },
  ];
}

const meta: Meta<PremiumTrialBerryStoryComponent> = {
  title: "Browser/Billing/Premium Trial/Teal Dots",
  component: PremiumTrialBerryStoryComponent,
  parameters: {
    docs: {
      description: {
        component:
          "The teal dots that mark the way back to a feature a reverse Premium trial user was pointed at. On a tab the dot is the design system's premium berry with its pulse, projected into the tab: 8px of bright teal with a 2px outline and a halo that pulses three times.",
      },
    },
  },
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    moduleMetadata({
      providers: [
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              vault: "Vault",
              send: "Send",
              health: "Health",
              settings: "Settings",
              labelWithNotification: "__$1__: New Notification",
            }),
        },
      ],
    }),
  ],
};

export default meta;

type Story = StoryObj<PremiumTrialBerryStoryComponent>;

/** Dots on the Send and Health tabs. */
export const Dots: Story = { args: { tabDots: true } };

/** Nothing is due: the tabs are as they are for any user. */
export const NoDots: Story = { args: { tabDots: false } };

/** The "..." button of the item a coach mark pointed at, and its menu's Edit, with their dots due. */
@Component({
  selector: "app-premium-trial-item-menu-berry-story",
  template: `
    <div class="tw-flex tw-w-72 tw-flex-col tw-gap-4 tw-p-3">
      <div class="tw-flex tw-items-center tw-justify-between">
        <span class="tw-text-sm tw-font-medium tw-text-main">Instagram</span>
        <button type="button" bitIconButton="bwi-ellipsis-v" size="small" label="More options">
          <app-premium-trial-menu-berry
            ngProjectAs="bit-berry"
            place="moreOptions"
            itemId="item-1"
          />
        </button>
      </div>
      <div
        class="tw-flex tw-flex-col tw-rounded-lg tw-border tw-border-solid tw-border-secondary-300 tw-py-2"
      >
        <button type="button" bitMenuItem>View</button>
        <button type="button" bitMenuItem>
          Edit
          <app-premium-trial-menu-berry ngProjectAs="bit-berry" place="edit" />
        </button>
        <button type="button" bitMenuItem>Clone</button>
      </div>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconButtonModule, MenuModule, PremiumTrialMenuBerryComponent],
})
class PremiumTrialItemMenuBerryStoryComponent {}

/** The File attachments coach mark's dots: on the "..." button, and on Edit once the menu is open. */
export const ItemMenuDots: StoryObj<PremiumTrialItemMenuBerryStoryComponent> = {
  render: () => ({ template: `<app-premium-trial-item-menu-berry-story />` }),
  decorators: [
    moduleMetadata({
      imports: [PremiumTrialItemMenuBerryStoryComponent],
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
        {
          provide: OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE,
          useValue: {
            itemMenuDots$: () =>
              of({
                due: new Set([
                  PremiumTrialBerry.AttachmentsMoreOptions,
                  PremiumTrialBerry.AttachmentsEdit,
                ]),
                pointed: { fileAttachments: "item-1" as CipherId },
              }),
            clear: async (): Promise<void> => {},
          } satisfies Pick<PremiumTrialBerryService, "itemMenuDots$" | "clear">,
        },
      ],
    }),
  ],
};
