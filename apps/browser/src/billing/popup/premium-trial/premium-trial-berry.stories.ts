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
import {
  BottomNavigationButton,
  BottomNavigationComponent,
  ButtonModule,
  I18nMockService,
} from "@bitwarden/components";

import { PremiumTrialBerryAnchorComponent } from "./premium-trial-berry-anchor.component";
import { PremiumTrialBerry, PremiumTrialBerryService } from "./premium-trial-berry.service";

/** The two places a dot shows outside the header: on a button, and on the extension's tabs. */
@Component({
  selector: "app-premium-trial-berry-story",
  template: `
    <div
      class="tw-flex tw-w-96 tw-flex-col tw-gap-8 tw-border tw-border-solid tw-border-secondary-300"
    >
      <div class="tw-flex tw-justify-center tw-p-8">
        <app-premium-trial-berry-anchor berry="createSend">
          <button type="button" bitButton buttonType="secondary">Create Send</button>
        </app-premium-trial-berry-anchor>
      </div>
      <bit-bottom-navigation [navButtons]="navButtons()"></bit-bottom-navigation>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BottomNavigationComponent, ButtonModule, PremiumTrialBerryAnchorComponent],
})
class PremiumTrialBerryStoryComponent {
  /** Whether the Health and Send tabs carry the trial's dot. */
  readonly tabDots = input(false);

  protected navButtons(): BottomNavigationButton[] {
    const dot: Partial<BottomNavigationButton> = this.tabDots()
      ? { showBerry: true, berryVariant: "accentPrimary" }
      : {};
    return [
      { label: "vault", page: "/tabs/vault", icon: VaultInactive, iconActive: VaultActive },
      { label: "send", page: "/tabs/send", icon: SendInactive, iconActive: SendActive, ...dot },
      {
        label: "health",
        page: "/tabs/health",
        icon: HealthInactive,
        iconActive: HealthActive,
        ...dot,
      },
      {
        label: "settings",
        page: "/tabs/settings",
        icon: SettingsInactive,
        iconActive: SettingsActive,
        // A notification's red dot, for comparison.
        showBerry: true,
      },
    ];
  }
}

const withDots = (...berries: PremiumTrialBerry[]) =>
  moduleMetadata({
    providers: [
      {
        provide: PremiumTrialBerryService,
        useValue: { visible$: () => of(new Set(berries)), clear: async (): Promise<void> => {} },
      },
    ],
  });

const meta: Meta<PremiumTrialBerryStoryComponent> = {
  title: "Browser/Billing/Premium Trial/Teal Dots",
  component: PremiumTrialBerryStoryComponent,
  parameters: {
    docs: {
      description: {
        component:
          "The teal dots that mark the way back to a feature a reverse Premium trial user was pointed at. On a button the dot is the design system's premium berry with its pulse: 8px of bright teal with a 2px outline and a halo that pulses three times. On a tab it is the design system's teal status berry, which has no outline or pulse.",
      },
    },
  },
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    moduleMetadata({
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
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

/** The Send coach mark has been shown: dots on the Send tab and on "Create Send". */
export const Dots: Story = {
  args: { tabDots: true },
  decorators: [withDots(PremiumTrialBerry.CreateSend)],
};

/** Nothing is due: the button and tabs are as they are for any user. */
export const NoDots: Story = { args: { tabDots: false }, decorators: [withDots()] };
