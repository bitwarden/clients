import { ChangeDetectionStrategy, Component } from "@angular/core";
import { provideRouter, withHashLocation } from "@angular/router";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { of } from "rxjs";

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
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  BottomNavigationButton,
  BottomNavigationComponent,
  I18nMockService,
  IconButtonModule,
  ItemModule,
} from "@bitwarden/components";
import { CoachmarkService } from "@bitwarden/vault";

import { PremiumTrialFeature } from "./premium-trial-progress.service";
import { PremiumTrialTourComponent } from "./premium-trial-tour.component";
import { PremiumTrialTourService } from "./premium-trial-tour.service";

/** Stands in for the vault list's item menu, which the share via link coach mark points at. */
@Component({
  selector: "app-item-more-options",
  template: `<button
    type="button"
    bitIconButton="bwi-ellipsis-v"
    size="small"
    label="More options"
  ></button>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconButtonModule],
})
class ItemMoreOptionsStandInComponent {}

/** A popup-sized page with two vault items and the extension's tabs, for the tour to point at. */
@Component({
  selector: "app-premium-trial-tour-story",
  template: `
    <div
      class="tw-flex tw-h-[600px] tw-w-[380px] tw-flex-col tw-border tw-border-solid tw-border-secondary-300"
    >
      <div class="tw-grow tw-p-3 tw-pt-64">
        <bit-item-group>
          @for (name of ["Amazon", "Instagram"]; track name) {
            <bit-item>
              <bit-item-content>
                {{ name }}
                <span slot="secondary">derekfinnegan&#64;example.com</span>
              </bit-item-content>
              <app-item-more-options slot="end"></app-item-more-options>
            </bit-item>
          }
        </bit-item-group>
      </div>
      <bit-bottom-navigation [navButtons]="navButtons"></bit-bottom-navigation>
    </div>
    <app-premium-trial-tour [enabled]="true"></app-premium-trial-tour>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BottomNavigationComponent,
    ItemModule,
    ItemMoreOptionsStandInComponent,
    PremiumTrialTourComponent,
  ],
})
class PremiumTrialTourStoryComponent {
  protected readonly navButtons: BottomNavigationButton[] = [
    { label: "vault", page: "/tabs/vault", icon: VaultInactive, iconActive: VaultActive },
    {
      label: "generator",
      page: "/tabs/generator",
      icon: GeneratorInactive,
      iconActive: GeneratorActive,
    },
    { label: "send", page: "/tabs/send", icon: SendInactive, iconActive: SendActive },
    { label: "health", page: "/tabs/health", icon: HealthInactive, iconActive: HealthActive },
    {
      label: "settings",
      page: "/tabs/settings",
      icon: SettingsInactive,
      iconActive: SettingsActive,
    },
  ];
}

const i18n = () =>
  new I18nMockService({
    close: "Close",
    vault: "Vault",
    generator: "Generator",
    send: "Send",
    health: "Health",
    settings: "Settings",
    shareViaLink: "Share via link",
    premiumTrialTourHealthTitle: "Check your vault health",
    premiumTrialTourHealthBody:
      "Find and fix passwords that are exposed in a breach, weak, or reused in your vault.",
    premiumTrialTourShareTitle: "Share an item with a link",
    premiumTrialTourShareBody:
      "Share an item with anyone for a set amount of time using a secure link. Click More options by any item and select __$1__.",
    premiumTrialTourSendTitle: "Send a file securely",
    premiumTrialTourSendBody:
      "Send files like tax returns, contracts, and IDs securely. Skip the risky email attachments.",
  });

/** Each story makes one stop of the tour due. */
const withDueStop = (stop: PremiumTrialFeature | null) =>
  moduleMetadata({
    providers: [
      {
        provide: PremiumTrialTourService,
        useValue: { dueStop$: () => of(stop), markShown: async (): Promise<void> => {} },
      },
    ],
  });

const meta: Meta<PremiumTrialTourStoryComponent> = {
  title: "Browser/Billing/Premium Trial/Tour",
  component: PremiumTrialTourStoryComponent,
  parameters: {
    docs: {
      description: {
        component:
          "The coach marks that introduce the top premium features to a user in a reverse Premium trial, on the extension's vault tab. One is shown for each visit, each after the feature before it has been tried. The design's illustrations are not built.",
      },
    },
  },
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    moduleMetadata({
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
        { provide: CoachmarkService, useValue: { isRunning: () => false } },
        { provide: I18nService, useFactory: i18n },
      ],
    }),
  ],
};

export default meta;

type Story = StoryObj<PremiumTrialTourStoryComponent>;

/** Stop 1, shown after an import succeeds: points at the Health tab. */
export const Health: Story = { decorators: [withDueStop(PremiumTrialFeature.Health)] };

/** Stop 2, shown once a Health scan has been run: points at the first item's menu. */
export const ShareViaLink: Story = { decorators: [withDueStop(PremiumTrialFeature.ShareViaLink)] };

/** Stop 3, shown once an item has been shared by link: points at the Send tab. */
export const SendFiles: Story = { decorators: [withDueStop(PremiumTrialFeature.SendFiles)] };

/** Nothing is due: the page is left alone. */
export const NothingDue: Story = { decorators: [withDueStop(null)] };
