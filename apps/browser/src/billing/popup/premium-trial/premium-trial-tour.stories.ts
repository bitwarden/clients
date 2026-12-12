import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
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
import { PopupWidthOptions } from "@bitwarden/browser/platform/browser/browser-popup-utils";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  BottomNavigationComponent,
  BottomNavItemComponent,
  I18nMockService,
  IconButtonModule,
  ItemModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import { CoachmarkService } from "@bitwarden/vault";

import { PremiumTrialFirstRunService } from "./premium-trial-first-run.service";
import { PremiumTrialTourStop } from "./premium-trial-progress.service";
import { PremiumTrialTourComponent } from "./premium-trial-tour.component";
import {
  PremiumTrialExploreCoachMark,
  PremiumTrialTourService,
} from "./premium-trial-tour.service";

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

/**
 * A page with two vault items and the extension's tabs, for the tour to point at. It fills the
 * viewport, as the popup's page does, because a coach mark is kept inside the viewport and not
 * inside any frame drawn on the page. Chromatic renders it at the popup's default and narrow widths.
 */
@Component({
  selector: "app-premium-trial-tour-story",
  template: `
    <!-- The negative margin takes off the padding Storybook puts round every story. -->
    <div class="-tw-mx-5 tw-flex tw-flex-col">
      <div class="tw-grow tw-p-3 tw-pb-12 tw-pt-96">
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
      <bit-bottom-navigation>
        @for (tab of tabs; track tab.page) {
          <!-- The attribute is what the tour finds a tab by, as on the popup's own tabs. -->
          <bit-bottom-nav-item
            [route]="tab.page"
            [icon]="tab.icon"
            [iconActive]="tab.iconActive"
            [attr.data-nav-page]="tab.page"
          >
            {{ tab.label | i18n }}
          </bit-bottom-nav-item>
        }
      </bit-bottom-navigation>
    </div>
    <app-premium-trial-tour></app-premium-trial-tour>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BottomNavigationComponent,
    BottomNavItemComponent,
    I18nPipe,
    ItemModule,
    ItemMoreOptionsStandInComponent,
    PremiumTrialTourComponent,
  ],
})
class PremiumTrialTourStoryComponent {
  protected readonly tabs = [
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
    edit: "Edit",
    attachments: "Attachments",
    archiveVerb: "Archive",
    moreOptionsLabelNoPlaceholder: "More options",
    premiumTrialTourHealthTitle: "Check your vault health",
    premiumTrialTourHealthBody:
      "Find and fix passwords that are exposed in a breach, weak, or reused in your vault.",
    premiumTrialTourShareTitle: "Share an item with a link",
    premiumTrialTourShareBody:
      "Share an item with anyone for a set amount of time using a secure link. Click __$1__ by any item in your vault and select __$2__.",
    premiumTrialTourSendTitle: "Send a file securely",
    premiumTrialTourSendBody:
      "Send files like tax returns, contracts, and IDs securely. Skip the risky email attachments.",
    premiumTrialTourAttachmentsTitle: "Attach files to any item",
    premiumTrialTourAttachmentsBody:
      "Store documents like IDs and receipts with your items. Click __$1__ by any item, select __$2__, then __$3__.",
    premiumTrialTourArchiveTitle: "Archive items you don't need",
    premiumTrialTourArchiveBody:
      "Remove items you don't want to see in search results without losing them forever. Click __$1__ by any item in your vault and select __$2__.",
  });

/** Each story makes one stop of the tour due, or has the hub ask for one coach mark. */
const withCoachMark = (
  stop: PremiumTrialTourStop | null,
  requested: PremiumTrialExploreCoachMark | null = null,
) =>
  moduleMetadata({
    providers: [
      // The stories have no first-run prompts to wait for.
      { provide: PremiumTrialFirstRunService, useValue: { ready: signal(true) } },
      {
        provide: PremiumTrialTourService,
        useValue: {
          dueStop$: () => of(stop),
          markShown: async (): Promise<void> => {},
          requested$: of(requested),
          clearRequest: () => {},
        },
      },
    ],
  });
const withDueStop = (stop: PremiumTrialTourStop | null) => withCoachMark(stop);

const meta: Meta<PremiumTrialTourStoryComponent> = {
  title: "Browser/Billing/Premium Trial/Tour",
  component: PremiumTrialTourStoryComponent,
  parameters: {
    // No margin round the page: the coach mark is placed against the viewport's edges.
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "The coach marks that introduce premium features to a user in a reverse Premium trial, on the extension's vault tab. The three for the top features make a tour: one is shown for each visit, each after the feature before it has been tried. File attachments and Archive are shown when the user selects that feature in the hub's Explore more. The illustrations are exported from the design in Figma and take the theme's colours.",
      },
    },
    // The narrow width is included because the coach mark fills it, and its arrow then misses
    // the Health tab. That is a known limit, not a snapshot to accept as correct.
    chromatic: { viewports: [PopupWidthOptions.default, PopupWidthOptions.narrow] },
  },
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    moduleMetadata({
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
        { provide: CoachmarkService, useValue: { isRunning: () => false } },
        { provide: I18nService, useFactory: i18n },
        { provide: LogService, useValue: { error: () => {} } },
      ],
    }),
  ],
};

export default meta;

type Story = StoryObj<PremiumTrialTourStoryComponent>;

/** Stop 1, shown after an import succeeds: points at the Health tab. */
export const Health: Story = { decorators: [withDueStop(PremiumTrialTourStop.Health)] };

/** Stop 2, shown once a Health scan has been run: points at the first item's menu. */
export const ShareViaLink: Story = { decorators: [withDueStop(PremiumTrialTourStop.ShareViaLink)] };

/** Stop 3, shown once an item has been shared by link: points at the Send tab. */
export const SendFiles: Story = { decorators: [withDueStop(PremiumTrialTourStop.SendFiles)] };

/** Asked for from the hub's "Explore more": points at the first item's menu. */
export const FileAttachments: Story = {
  decorators: [withCoachMark(null, PremiumTrialExploreCoachMark.FileAttachments)],
};

/** Asked for from the hub's "Explore more": points at the first item's menu. */
export const Archive: Story = {
  decorators: [withCoachMark(null, PremiumTrialExploreCoachMark.Archive)],
};

/** Nothing is due: the page is left alone. */
export const NothingDue: Story = { decorators: [withDueStop(null)] };
