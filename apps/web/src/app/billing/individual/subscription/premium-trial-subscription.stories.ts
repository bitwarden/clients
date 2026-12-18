import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { provideRouter } from "@angular/router";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import { PersonalSubscriptionPricingTierIds } from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { DialogService, I18nMockService } from "@bitwarden/components";

import { PremiumTrialSubscriptionComponent } from "./premium-trial-subscription.component";

// A fixed date keeps the stories identical from one run to the next.
const END_DATE = new Date("2027-01-02T12:00:00.000Z");

const activeTrial = (daysRemaining: number): PremiumTrial => ({
  endDate: END_DATE,
  status: PremiumTrialStatus.Active,
  daysRemaining,
  lengthDays: 30,
});
const endedTrial: PremiumTrial = {
  endDate: END_DATE,
  status: PremiumTrialStatus.Ended,
  daysRemaining: 0,
  lengthDays: 30,
};

const withTrial = (trial: PremiumTrial) =>
  moduleMetadata({
    providers: [
      { provide: BillingAccountProfileStateService, useValue: { premiumTrial$: () => of(trial) } },
    ],
  });

export default {
  title: "Web/Billing/Premium Trial Subscription",
  component: PremiumTrialSubscriptionComponent,
  parameters: {
    docs: {
      description: {
        component:
          "The subscription page for a user in a reverse Premium trial, and for the days after it ends.",
      },
    },
  },
  decorators: [
    moduleMetadata({
      imports: [PremiumTrialSubscriptionComponent],
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
        {
          provide: SubscriptionPricingServiceAbstraction,
          useValue: {
            getPersonalSubscriptionPricingTiers$: () =>
              of([
                {
                  id: PersonalSubscriptionPricingTierIds.Premium,
                  passwordManager: { annualPrice: 19.8 },
                },
              ]),
          },
        },
        { provide: DialogService, useValue: { open: (): void => {} } },
        { provide: SyncService, useValue: { fullSync: async (): Promise<boolean> => true } },
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              premiumTrialSubscriptionTitle: "You have a Premium trial",
              premiumTrialSubscriptionSubtitle: "View and manage your Premium trial",
              premiumTrialSubscriptionEndedTitle: "You're on the Free plan",
              premiumTrialSubscriptionEndedSubtitle: "View your plan and upgrade anytime",
              premiumTrialSubscriptionCardTitle: "Premium trial",
              premiumTrialSubscriptionTrialBadge: "Trial",
              premiumTrialSubscriptionEndedBadge: "Ended",
              premiumTrialSubscriptionEndsOn: "Your free trial ends on __$1__ (__$2__ days left)",
              premiumTrialSubscriptionEndsOnOneDay: "Your free trial ends on __$1__ (1 day left)",
              premiumTrialSubscriptionEndedOn: "Your free trial ended on __$1__",
              premiumTrialSubscriptionWhatNext: "What happens next",
              premiumTrialSubscriptionNoCharge:
                "There's no payment method on file, so you won't be charged.",
              premiumTrialSubscriptionSwitchToFree:
                "On __$1__, you'll switch to the Free plan. All your data is kept.",
              premiumTrialSubscriptionWhatChanged: "What changed",
              premiumTrialSubscriptionPaused:
                "Premium features like TOTP codes, file attachments and Send are paused.",
              premiumTrialSubscriptionDataKept:
                "Your data is kept, including archived items and attachments.",
              premiumTrialSubscriptionPrice:
                "Premium is __$1__ / month, billed yearly. Upgrading ends your free trial.",
              premiumTrialSubscriptionPriceEnded: "Premium is __$1__ / month, billed yearly.",
              premiumTrialSubscriptionFeatureCodes: "Built-in verification codes",
              premiumTrialSubscriptionFeatureReports: "Reports on risky passwords",
              premiumTrialSubscriptionFeatureStorage: "Secure file storage and sharing",
              premiumTrialSubscriptionFeatureEmergency: "Trusted emergency contacts",
              prioritySupport247: "24/7 priority support",
              premiumTrialKeepPremium: "Keep Premium",
              upgradeToPremium: "Upgrade to Premium",
            }),
        },
      ],
    }),
    applicationConfig({ providers: [provideNoopAnimations(), provideRouter([])] }),
  ],
} as Meta<PremiumTrialSubscriptionComponent>;

type Story = StoryObj<PremiumTrialSubscriptionComponent>;

/** Part-way through the trial. */
export const TwentyFourDays: Story = { decorators: [withTrial(activeTrial(24))] };

/** The last day uses the singular. */
export const OneDay: Story = { decorators: [withTrial(activeTrial(1))] };

/** For the days after the trial ends, the page says so and offers Upgrade to Premium. */
export const TrialEnded: Story = { decorators: [withTrial(endedTrial)] };
