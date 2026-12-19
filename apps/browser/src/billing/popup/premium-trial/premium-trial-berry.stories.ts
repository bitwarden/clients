import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { provideRouter, withHashLocation } from "@angular/router";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";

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
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  BerryComponent,
  BottomNavigationComponent,
  BottomNavItemComponent,
  I18nMockService,
} from "@bitwarden/components";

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
  ] as const;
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
