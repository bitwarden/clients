import { provideRouter, withHashLocation } from "@angular/router";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { Observable, of, throwError } from "rxjs";

import {
  PremiumTrialHubFeatures,
  PremiumTrialTopFeatures,
} from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import { PersonalSubscriptionPricingTierIds } from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { DialogRef, DialogService, I18nMockService } from "@bitwarden/components";

import { PremiumTrialChipComponent } from "./premium-trial-chip.component";
import { PremiumTrialHubComponent } from "./premium-trial-hub.component";

// A fixed date keeps the stories identical from one run to the next.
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

/** Each story provides its own trial in a child injector, so stories stay isolated on the Docs page. */
const withTrial = (trial: PremiumTrial | null) =>
  moduleMetadata({
    providers: [
      { provide: BillingAccountProfileStateService, useValue: { premiumTrial$: () => of(trial) } },
    ],
  });

const i18n = () =>
  new I18nMockService({
    close: "Close",
    premiumTrialEmergencyAccess: "Emergency access",
    loading: "Loading",
    premiumTrialDaysRemaining: "__$1__ days",
    premiumTrialOneDayRemaining: "1 day",
    premiumTrialEnded: "Trial ended",
    premiumTrialChipDaysLabel: "Premium trial, __$1__ days left",
    premiumTrialChipOneDayLabel: "Premium trial, 1 day left",
    premiumTrialChipEndedLabel: "Premium trial ended",
    premiumTrialHubTitle: "Bitwarden Premium trial",
    premiumTrialHubSubtitle: "Day __$1__ of __$2__ · No payment required",
    premiumTrialNoPaymentRequired: "No payment required",
    premiumTrialTopFeatures: "Top Premium features",
    premiumTrialHealthReports: "Health reports",
    premiumTrialHealthReportsDesc: "Check for weak, reused, or exposed passwords.",
    premiumTrialShareViaLink: "Share via link",
    premiumTrialShareViaLinkDesc: "Share an item with anyone for a limited time.",
    premiumTrialSendFiles: "Send files",
    premiumTrialSendFilesDesc: "Send an uploaded file securely to another person.",
    premiumTrialAlsoIncluded: "Also included in your trial",
    premiumTrialVerificationCodes: "Verification codes",
    premiumTrialFileAttachments: "File attachments",
    premiumTrialArchive: "Archive",
    premiumTrialKeepPremium: "Keep Premium",
    premiumTrialKeepPremiumPerMonth: "Keep Premium – __$1__ / month",
  });

const sharedProviders = [
  { provide: PlatformUtilsService, useValue: { isSafari: () => false } },
  { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
  { provide: I18nService, useFactory: i18n },
  { provide: DialogService, useValue: { open: () => {} } },
  // Provided by the host app's root injector in production.
  { provide: PremiumUpgradePromptService, useValue: { promptForPremium: async () => {} } },
  { provide: PremiumUpgradeNudgeService, useValue: { openPremiumCheckout: async () => {} } },
];

const chipOnNavBar = () => ({
  template: `
    <div class="tw-inline-flex tw-items-center tw-rounded tw-bg-bg-nav tw-p-3">
      <app-premium-trial-chip></app-premium-trial-chip>
    </div>
  `,
});

const chipMeta: Meta<PremiumTrialChipComponent> = {
  title: "Billing/Premium Trial/Chip",
  component: PremiumTrialChipComponent,
  parameters: {
    docs: {
      description: {
        component:
          "Shown to a user in a reverse Premium trial: a 30-day grant of premium access given to some new Free accounts. It shows the days remaining and opens the trial hub. It renders nothing for anyone who has no trial to show.",
      },
    },
  },
  decorators: [
    moduleMetadata({
      imports: [PremiumTrialChipComponent],
      providers: sharedProviders,
    }),
  ],
  render: chipOnNavBar,
};

export default chipMeta;

type ChipStory = StoryObj<PremiumTrialChipComponent>;

/** The first day of the trial. */
export const ThirtyDays: ChipStory = { decorators: [withTrial(activeTrial(30))] };

/** Part-way through the trial. */
export const TwentyFiveDays: ChipStory = { decorators: [withTrial(activeTrial(25))] };

/** The last day uses the singular. */
export const OneDay: ChipStory = { decorators: [withTrial(activeTrial(1))] };

/** After the end date the chip stays, and opens the upgrade prompt instead of the hub. */
export const TrialEnded: ChipStory = { decorators: [withTrial(endedTrial)] };

/** No trial: nothing is rendered inside the bar. */
export const NoTrial: ChipStory = { decorators: [withTrial(null)] };

/** The yearly premium price the hub divides by 12. */
const priceLoads = () =>
  of({ id: PersonalSubscriptionPricingTierIds.Premium, passwordManager: { annualPrice: 19.8 } });

const priceFails = () => throwError(() => new Error("Pricing service unavailable"));

const hubProviders = (
  trial: PremiumTrial,
  pricingTiers: () => Observable<unknown>,
  includeHealth = true,
) =>
  moduleMetadata({
    imports: [PremiumTrialHubComponent],
    providers: [
      ...sharedProviders,
      { provide: BillingAccountProfileStateService, useValue: { premiumTrial$: () => of(trial) } },
      {
        provide: SubscriptionPricingServiceAbstraction,
        useValue: { getPremiumSubscriptionPricingTier$: pricingTiers },
      },
      { provide: DialogRef, useValue: { close: async () => {} } },
      {
        provide: PremiumTrialHubFeatures,
        useValue: {
          topFeatures$: () =>
            of([
              ...(includeHealth ? [PremiumTrialTopFeatures.health(["/health"])] : []),
              PremiumTrialTopFeatures.shareViaLink(["/vault"]),
              PremiumTrialTopFeatures.sendFiles(["/send"]),
            ]),
        },
      },
    ],
  });

const hub = () => ({
  // The hub is a dialog; rendered directly so the story shows its content without a trigger.
  template: `<div class="tw-max-w-md"><ng-container *ngComponentOutlet="hub"></ng-container></div>`,
  props: { hub: PremiumTrialHubComponent },
});

type HubStory = StoryObj<PremiumTrialHubComponent>;

/** Day 6 of 30, with the monthly price loaded. */
export const Hub: HubStory = {
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    hubProviders(activeTrial(25), priceLoads),
  ],
  render: hub,
};

/** The price could not be loaded: the upgrade button drops it and still works. */
export const HubWithoutPrice: HubStory = {
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    hubProviders(activeTrial(1), priceFails),
  ],
  render: hub,
};

/** The host app left out a feature this user cannot open, such as Health in the extension. */
export const HubWithoutHealth: HubStory = {
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    hubProviders(activeTrial(25), priceLoads, false),
  ],
  render: hub,
};
