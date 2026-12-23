import { moduleMetadata, Meta, StoryObj } from "@storybook/angular";
import { Observable, of, throwError } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import {
  PersonalSubscriptionPricingTier,
  PersonalSubscriptionPricingTierIds,
  SubscriptionCadenceIds,
} from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { I18nMockService } from "@bitwarden/components";

import { DesktopPremiumTrialCardComponent } from "./desktop-premium-trial-card.component";

const END_DATE = new Date("2027-01-31T08:30:00.000Z");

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

const priceLoads = (): Observable<PersonalSubscriptionPricingTier> =>
  of({
    id: PersonalSubscriptionPricingTierIds.Premium,
    name: "Premium",
    description: "",
    availableCadences: [SubscriptionCadenceIds.Annually],
    passwordManager: {
      type: "standalone",
      annualPrice: 19.8,
      annualPricePerAdditionalStorageGB: 4,
      providedStorageGB: 1,
      features: [],
    },
  });

const withTrial = (
  trial: PremiumTrial | null,
  pricingTiers: () => Observable<PersonalSubscriptionPricingTier> = priceLoads,
) =>
  moduleMetadata({
    providers: [
      { provide: BillingAccountProfileStateService, useValue: { premiumTrial$: () => of(trial) } },
      {
        provide: PremiumTrialEndPromptService,
        useValue: { chipVisible$: () => of(trial != null) },
      },
      {
        provide: SubscriptionPricingServiceAbstraction,
        useValue: { getPremiumSubscriptionPricingTier$: pricingTiers },
      },
    ],
  });

const meta: Meta<DesktopPremiumTrialCardComponent> = {
  title: "Desktop/Billing/Premium Trial/Side Nav Card",
  component: DesktopPremiumTrialCardComponent,
  decorators: [
    moduleMetadata({
      imports: [DesktopPremiumTrialCardComponent],
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              close: "Close",
              premiumTrialCardDaysLeft: "Premium trial • __$1__ days left",
              premiumTrialCardOneDayLeft: "Premium trial • 1 day left",
              premiumTrialCardEnded: "Premium trial has ended",
              premiumTrialCardBody: "Keep your Premium features for __$1__ / month.",
              premiumTrialCardBodyNoPrice: "Keep your Premium features.",
              premiumTrialKeepPremium: "Keep Premium",
            }),
        },
        { provide: PremiumUpgradeNudgeService, useValue: { openPremiumCheckout: async () => {} } },
      ],
    }),
  ],
  render: () => ({
    template: `
      <div class="tw-w-[296px] tw-bg-bg-nav tw-p-3">
        <app-desktop-premium-trial-card></app-desktop-premium-trial-card>
      </div>
    `,
  }),
};

export default meta;

type Story = StoryObj<DesktopPremiumTrialCardComponent>;

/** The first day of the trial. */
export const ThirtyDays: Story = { decorators: [withTrial(activeTrial(30))] };

/** The last day uses the singular. */
export const OneDay: Story = { decorators: [withTrial(activeTrial(1))] };

/** After the trial ends, until the user chooses or the trial-ended window closes. */
export const TrialEnded: Story = { decorators: [withTrial(endedTrial)] };

/** When the price cannot be loaded the card still offers Keep Premium. */
export const PriceUnavailable: Story = {
  decorators: [
    withTrial(activeTrial(25), () => throwError(() => new Error("Pricing service unavailable"))),
  ],
};

/** No trial: nothing is rendered. */
export const NoTrial: Story = { decorators: [withTrial(null)] };
