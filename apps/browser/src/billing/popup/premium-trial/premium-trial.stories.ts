import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { provideRouter, withHashLocation } from "@angular/router";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { Observable, of, throwError } from "rxjs";

import {
  PremiumTrialEndedDialogComponent,
  PremiumTrialEndPromptService,
  PremiumTrialExploreFeatures,
  PremiumTrialFreePlanDialogComponent,
  PremiumTrialHubFeatures,
  PremiumTrialReminderDialogComponent,
  PremiumTrialTopFeatures,
} from "@bitwarden/angular/billing/components/premium-trial";
import { ClientType } from "@bitwarden/client-type";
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
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { DIALOG_DATA, DialogRef, DialogService, I18nMockService } from "@bitwarden/components";

import { PopupHeaderComponent } from "../../../platform/popup/layout/popup-header.component";
import { PopupRouterCacheService } from "../../../platform/popup/view-cache/popup-router-cache.service";

import { PremiumTrialChipComponent } from "./premium-trial-chip.component";
import { PremiumTrialFeatureTileComponent } from "./premium-trial-feature-tile.component";
import { PremiumTrialHubComponent } from "./premium-trial-hub.component";
import { PremiumTrialIncludedLabelComponent } from "./premium-trial-included-label.component";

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
      // In production the chip asks this service; here it is visible whenever there is a trial.
      {
        provide: PremiumTrialEndPromptService,
        useValue: { chipVisible$: () => of(trial != null), openTrialEnded: async () => {} },
      },
    ],
  });

const i18n = () =>
  new I18nMockService({
    appLogoLabel: "Bitwarden logo",
    back: "Back",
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
    premiumTrialEndedTitle: "Your Premium trial has ended",
    premiumTrialEndedBody:
      "You can still upgrade to keep using the Premium features you love, or downgrade to the Bitwarden Free plan.",
    premiumTrialEndedLoseAccess: "You'll lose access to",
    premiumTrialEndedDowngrade: "Downgrade to Free",
    premiumTrialEndedTotpWarning: "Verification codes for __$1__ logins will stop generating",
    premiumTrialEndedTotpWarningOne: "Verification codes for 1 login will stop generating",
    premiumTrialFreePlanTitle: "You're on a Free plan now",
    premiumTrialFreePlanBody:
      "Nothing was deleted. Your Premium data is just paused. Upgrade anytime to pick up where you left off.",
    premiumTrialFreePlanHowToUpgrade: "To upgrade, go to __$1__ and select __$2__.",
    settings: "Settings",
    moreFromBitwarden: "More from Bitwarden",
    premiumTrialReminderTitle: "Your Premium trial ends in __$1__ days",
    premiumTrialReminderBody:
      "Upgrade now to keep using the Premium features you love. If you choose not to, you'll be downgraded to the Free plan.",
    premiumTrialAlmostOverTitle: "Your Premium trial is almost over",
    premiumTrialAlmostOverSubtitle:
      "Day __$1__ of __$2__ · Your access to Premium ends in __$3__ days",
    premiumTrialAlmostOverSubtitleOneDay:
      "Day __$1__ of __$2__ · Your access to Premium ends in 1 day",
    gotIt: "Got it",
    notNow: "Not now",
    premiumTrialKeepPremiumPerMonth: "Keep Premium – __$1__ / month",
    premiumTrialFeatureCompleted: "Completed",
    premiumTrialFeaturesComplete: "__$1__ of __$2__ complete",
    premiumTrialExploreMore: "Explore more",
    premiumTrialFileAttachmentsDesc: "Attach files like images or notes to any item.",
    premiumTrialArchiveDesc: "Move items out of your vault without deleting them.",
    premiumTrialVerificationCodesDesc: "Store TOTP codes with your logins.",
    premiumTrialEmergencyAccessDesc: "Add a trusted contact as a backup.",
    premiumTrialPrioritySupport: "Priority support",
    premiumTrialPrioritySupportDesc: "Get faster answers from our team.",
    learnMore: "Learn more",
    premiumTrialIncluded: "Included in your trial",
    premiumTrialLearnMoreAbout: "Learn more about __$1__",
  });

const sharedProviders = [
  {
    provide: PlatformUtilsService,
    useValue: { isSafari: () => false, getClientType: () => ClientType.Browser },
  },
  { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
  { provide: I18nService, useFactory: i18n },
  { provide: DialogService, useValue: { open: () => {} } },
  // Provided by the host app's root injector in production.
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
      // The trial's simple dialogs fade in.
      imports: [PremiumTrialChipComponent, NoopAnimationsModule],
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

/** For 7 days after the end date the chip stays, and opens the trial-ended prompt instead of the hub. */
export const TrialEnded: ChipStory = { decorators: [withTrial(endedTrial)] };

/** No trial: nothing is rendered inside the bar. */
export const NoTrial: ChipStory = { decorators: [withTrial(null)] };

/** The yearly premium price the hub divides by 12. */
const priceLoads = () =>
  of({ id: PersonalSubscriptionPricingTierIds.Premium, passwordManager: { annualPrice: 19.8 } });

const priceFails = () => throwError(() => new Error("Pricing service unavailable"));

/**
 * How far the user has got through the top features, whether the client has more to offer, and
 * how many of those the user has tried.
 */
type HubProgress = { tried: number; exploreMore: boolean; explored?: number };

const hubProviders = (
  trial: PremiumTrial,
  pricingTiers: () => Observable<unknown>,
  includeHealth = true,
  progress: HubProgress = { tried: 0, exploreMore: false },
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
            of(
              [
                ...(includeHealth ? [PremiumTrialTopFeatures.health(["/health"])] : []),
                PremiumTrialTopFeatures.shareViaLink(["/vault"]),
                PremiumTrialTopFeatures.sendFiles(["/send"]),
              ].map((feature, index) => ({ ...feature, completed: index < progress.tried })),
            ),
          ...(progress.exploreMore
            ? {
                exploreMoreFeatures$: () =>
                  of([
                    ...[
                      PremiumTrialExploreFeatures.fileAttachments(["/vault"]),
                      PremiumTrialExploreFeatures.archive(["/archive"]),
                      PremiumTrialExploreFeatures.verificationCodes(),
                    ].map((feature, index) => ({
                      ...feature,
                      completed: index < (progress.explored ?? 0),
                    })),
                    PremiumTrialExploreFeatures.emergencyAccess(),
                    PremiumTrialExploreFeatures.prioritySupport(),
                  ]),
              }
            : {}),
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

/** In the last two days the hub's title and sub-line say how long is left. */
export const HubAlmostOver: HubStory = {
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    hubProviders(activeTrial(2), priceLoads),
  ],
  render: hub,
};

/** The last day uses the one-day wording. */
export const HubLastDay: HubStory = {
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    hubProviders(activeTrial(1), priceLoads),
  ],
  render: hub,
};

/** The user has run a Health scan: the row greys out and is marked "Completed". */
export const HubOneTried: HubStory = {
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    hubProviders(activeTrial(25), priceLoads, true, { tried: 1, exploreMore: true }),
  ],
  render: hub,
};

/** Health and share via link are tried; send files is still offered. */
export const HubTwoTried: HubStory = {
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    hubProviders(activeTrial(25), priceLoads, true, { tried: 2, exploreMore: true }),
  ],
  render: hub,
};

/**
 * All three are tried: the top features fold to a "3 of 3 complete" row that can be unfolded, and
 * "Explore more" replaces "Also included in your trial".
 */
export const HubAllTried: HubStory = {
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    hubProviders(activeTrial(25), priceLoads, true, { tried: 3, exploreMore: true }),
  ],
  render: hub,
};

/** File attachments has been tried from "Explore more", so its row reads "Completed". */
export const HubExploreMoreOneTried: HubStory = {
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    hubProviders(activeTrial(25), priceLoads, true, { tried: 3, exploreMore: true, explored: 1 }),
  ],
  render: hub,
};

/** Every top feature and every "Explore more" feature with a completed state is tried. */
export const HubExploreMoreAllTried: HubStory = {
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    hubProviders(activeTrial(25), priceLoads, true, { tried: 3, exploreMore: true, explored: 3 }),
  ],
  render: hub,
};

/** A user who cannot open Health has two features to try, and the count says so. */
export const HubAllTriedWithoutHealth: HubStory = {
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    hubProviders(activeTrial(25), priceLoads, false, { tried: 2, exploreMore: true }),
  ],
  render: hub,
};

/** A client that supplies nothing more to explore keeps "Also included in your trial". */
export const HubAllTriedNothingToExplore: HubStory = {
  decorators: [
    applicationConfig({ providers: [provideRouter([], withHashLocation())] }),
    hubProviders(activeTrial(25), priceLoads, true, { tried: 3, exploreMore: false }),
  ],
  render: hub,
};

// A dialog is rendered directly so each story shows its content without a trigger.
const dialog = (component: unknown) => () => ({
  template: `<div class="tw-max-w-md"><ng-container *ngComponentOutlet="dialog"></ng-container></div>`,
  props: { dialog: component },
});

const login = (totp: string | null) => ({
  type: CipherType.Login,
  isDeleted: false,
  login: { totp },
});

const endedProviders = (loginsWithVerificationCodes: number) =>
  moduleMetadata({
    providers: [
      {
        provide: SubscriptionPricingServiceAbstraction,
        useValue: { getPremiumSubscriptionPricingTier$: priceLoads },
      },
      { provide: DialogRef, useValue: { close: async () => {} } },
      {
        provide: CipherService,
        useValue: {
          cipherViews$: () =>
            of(Array.from({ length: loginsWithVerificationCodes }, () => login("totp"))),
        },
      },
      {
        provide: PremiumTrialHubFeatures,
        useValue: {
          topFeatures$: () =>
            of([
              PremiumTrialTopFeatures.health(["/health"]),
              PremiumTrialTopFeatures.shareViaLink(["/vault"]),
              PremiumTrialTopFeatures.sendFiles(["/send"]),
            ]),
        },
      },
    ],
  });

/**
 * Shown on the day the trial ends and for 7 days after, until the user chooses the Free plan. The
 * design's calendar illustration is not built.
 */
export const TrialEndedPrompt: StoryObj<PremiumTrialEndedDialogComponent> = {
  decorators: [endedProviders(0)],
  render: dialog(PremiumTrialEndedDialogComponent),
};

/** A user with verification codes saved is told how many logins will stop generating them. */
export const TrialEndedPromptWithVerificationCodes: StoryObj<PremiumTrialEndedDialogComponent> = {
  decorators: [endedProviders(3)],
  render: dialog(PremiumTrialEndedDialogComponent),
};

/** Shown after the user chooses the Free plan. */
export const FreePlanConfirmation: StoryObj<PremiumTrialFreePlanDialogComponent> = {
  render: dialog(PremiumTrialFreePlanDialogComponent),
};

/** Shown once, the first time the app is opened with 3 to 5 days left. */
export const TrialReminder: StoryObj<PremiumTrialReminderDialogComponent> = {
  decorators: [
    moduleMetadata({
      providers: [
        {
          provide: SubscriptionPricingServiceAbstraction,
          useValue: { getPremiumSubscriptionPricingTier$: priceLoads },
        },
        { provide: DIALOG_DATA, useValue: { daysRemaining: 5 } },
        { provide: DialogRef, useValue: { close: async () => {} } },
      ],
    }),
  ],
  render: dialog(PremiumTrialReminderDialogComponent),
};

/** The tile beside the names of premium features, as in an item's menu and on its Edit screen. */
const featureTiles = () => ({
  template: `
    <ul class="tw-m-0 tw-flex tw-w-48 tw-list-none tw-flex-col tw-gap-3 tw-p-3 tw-text-sm tw-font-medium tw-text-main">
      <li>Share via link <app-premium-trial-feature-tile class="tw-ms-1"></app-premium-trial-feature-tile></li>
      <li>Archive <app-premium-trial-feature-tile class="tw-ms-1"></app-premium-trial-feature-tile></li>
      <li class="tw-flex tw-items-center tw-gap-2">Attachments <app-premium-trial-feature-tile></app-premium-trial-feature-tile></li>
    </ul>
  `,
});

const featureTileProviders = (trial: PremiumTrial | null) =>
  moduleMetadata({
    imports: [PremiumTrialFeatureTileComponent],
    providers: [
      { provide: BillingAccountProfileStateService, useValue: { premiumTrial$: () => of(trial) } },
    ],
  });

/** During an active trial, premium features carry the teal diamond tile. */
export const FeatureTile: StoryObj<PremiumTrialFeatureTileComponent> = {
  decorators: [featureTileProviders(activeTrial(25))],
  render: featureTiles,
};

/** Once the trial has ended the tile is gone, and takes no space. */
export const FeatureTileTrialEnded: StoryObj<PremiumTrialFeatureTileComponent> = {
  decorators: [featureTileProviders(endedTrial)],
  render: featureTiles,
};

/** The title bar of each premium feature's page. */
const featurePageHeaders = () => ({
  template: `
    <div class="tw-flex tw-w-[380px] tw-flex-col tw-gap-4">
      <popup-header pageTitle="Health">
        <app-premium-trial-feature-tile slot="title-start" decorative />
        <app-premium-trial-included-label slot="title-end" />
      </popup-header>
      @for (title of ["Share", "New file", "Attachments", "Archive"]; track title) {
        <popup-header [pageTitle]="title" showBackButton>
          <app-premium-trial-feature-tile slot="title-start" class="-tw-ms-2" decorative />
          <app-premium-trial-included-label slot="title-end" />
        </popup-header>
      }
    </div>
  `,
});

const featurePageHeaderProviders = (trial: PremiumTrial | null) =>
  moduleMetadata({
    imports: [
      PopupHeaderComponent,
      PremiumTrialFeatureTileComponent,
      PremiumTrialIncludedLabelComponent,
    ],
    providers: [
      { provide: BillingAccountProfileStateService, useValue: { premiumTrial$: () => of(trial) } },
      { provide: PopupRouterCacheService, useValue: { back: async () => {} } },
    ],
  });

/** During an active trial, each premium feature's page says it is included. */
export const FeaturePageHeaders: StoryObj<PremiumTrialIncludedLabelComponent> = {
  decorators: [featurePageHeaderProviders(activeTrial(25))],
  render: featurePageHeaders,
};

/** Once the trial has ended the title bars are as they are for any user. */
export const FeaturePageHeadersTrialEnded: StoryObj<PremiumTrialIncludedLabelComponent> = {
  decorators: [featurePageHeaderProviders(endedTrial)],
  render: featurePageHeaders,
};
