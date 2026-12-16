import { importProvidersFrom, signal } from "@angular/core";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { RouterModule } from "@angular/router";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { Observable, of } from "rxjs";

import {
  PremiumTrialEndPromptService,
  PremiumTrialHubFeatures,
} from "@bitwarden/angular/billing/components/premium-trial";
import { PasswordManagerLogo } from "@bitwarden/assets/svg";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AvatarService } from "@bitwarden/common/auth/abstractions/avatar.service";
import { LogoutService } from "@bitwarden/common/auth/logout";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import {
  VaultTimeoutAction,
  VaultTimeoutSettingsService,
} from "@bitwarden/common/key-management/vault-timeout";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { ProviderService } from "@bitwarden/common/provider";
import { UserId } from "@bitwarden/common/types/guid";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import {
  DialogService,
  I18nMockService,
  LayoutComponent,
  NavigationModule,
  StorybookGlobalStateProvider,
} from "@bitwarden/components";
// eslint-disable-next-line no-restricted-imports
import { positionFixedWrapperDecorator } from "@bitwarden/components/src/stories/storybook-decorators";
import { GlobalStateProvider } from "@bitwarden/state";
import { enabledFlags } from "@bitwarden/storybook";
import { LockService } from "@bitwarden/unlock";
import { CoachmarkService, Vfo1TourCalloutService } from "@bitwarden/vault";

import { UpgradeFlowService } from "../billing/individual/upgrade/services/upgrade-flow.service";

import { ProductSwitcherService } from "./product-switcher/shared/product-switcher.service";
import { WebSideNavComponent } from "./web-side-nav.component";

// A fixed date keeps the stories identical from one run to the next.
const END_DATE = new Date("2027-01-31T08:30:00.000Z");

const activeTrial = (daysRemaining: number): PremiumTrial => ({
  endDate: END_DATE,
  status: PremiumTrialStatus.Active,
  daysRemaining,
  lengthDays: 30,
});

/** Each story provides its own trial in a child injector, so stories stay isolated on the Docs page. */
const withTrial = (trial: PremiumTrial | null) =>
  moduleMetadata({
    providers: [
      {
        provide: BillingAccountProfileStateService,
        useValue: {
          premiumTrial$: (): Observable<PremiumTrial | null> => of(trial),
          hasPremiumFromAnySource$: (): Observable<boolean> => of(trial != null),
          hasPremiumFromPaidOrOrganization$: (): Observable<boolean> => of(false),
        },
      },
      // In production the side nav and the chip ask this service whether the chip has anything to
      // show; here it is visible whenever there is a trial.
      {
        provide: PremiumTrialEndPromptService,
        useValue: {
          chipVisible$: (): Observable<boolean> => of(trial != null),
          openTrialEnded: async (): Promise<void> => {},
        },
      },
    ],
  });

const translations: Record<string, string> = {
  moreFromBitwarden: "More from Bitwarden",
  getSecretsManager: "Get Secrets Manager",
  secureYourInfrastructure: "Secure your infrastructure",
  protectYourFamilyOrBusiness: "Protect your family or business",
  switchProducts: "Switch products",
  skipToContent: "Skip to content",
  toggleSideNavigation: "Toggle side navigation",
  resizeSideNavigation: "Resize side navigation",
  submenu: "submenu",
  toggleCollapse: "toggle collapse",
  close: "Close",
  loading: "Loading",
  sideNavigation: "Side navigation",
  skipLink: "Skip link",
  upgradeYourPlan: "Upgrade your plan",
  upgradeNow: "Upgrade now",
  getAdvancedOnlineSecurityWithBitwardenPremiumCapitalized:
    "Get advanced online security with Bitwarden Premium.",
  loggedInAs: "Logged in as",
  accountSettings: "Account settings",
  getHelp: "Get help",
  getApps: "Get the apps",
  lockNow: "Lock now",
  logOut: "Log out",
  premiumTrialDaysRemaining: "__$1__ days",
  premiumTrialOneDayRemaining: "1 day",
  premiumTrialEnded: "Trial ended",
  premiumTrialChipDaysLabel: "Premium trial, __$1__ days left",
  premiumTrialChipOneDayLabel: "Premium trial, 1 day left",
  premiumTrialChipEndedLabel: "Premium trial ended",
};

export default {
  title: "Web/Side Nav/Premium Trial Chip",
  component: WebSideNavComponent,
  parameters: {
    docs: {
      description: {
        component:
          "The web vault's side navigation with the reverse Premium trial chip. The chip is only added for a user who was given a trial. The side nav has two layouts that render different slots, so the chip goes in the footer of the current layout and the callout slot of the redesigned one.",
      },
    },
  },
  decorators: [
    positionFixedWrapperDecorator(),
    moduleMetadata({
      imports: [NavigationModule, RouterModule, LayoutComponent, WebSideNavComponent],
      providers: [
        {
          provide: OrganizationService,
          useValue: { organizations$: () => of([]), hasOrganizations: () => of(false) },
        },
        {
          provide: AccountService,
          useValue: {
            activeAccount$: of({
              id: "test-user-id" as UserId,
              name: "Test User 1",
              email: "test@email.com",
              emailVerified: true,
              creationDate: new Date("2024-01-01T00:00:00.000Z"),
            }),
          },
        },
        { provide: ProviderService, useValue: { providers$: () => of([]) } },
        { provide: SyncService, useValue: { getLastSync: async () => new Date() } },
        { provide: PlatformUtilsService, useValue: { isSelfHost: () => false } },
        {
          provide: VaultTimeoutSettingsService,
          useValue: { availableVaultTimeoutActions$: () => of([VaultTimeoutAction.Lock]) },
        },
        { provide: LogoutService, useValue: { logout: async (): Promise<undefined> => undefined } },
        { provide: LockService, useValue: { lock: async (): Promise<void> => {} } },
        { provide: AvatarService, useValue: { avatarColor$: of("#175ddc") } },
        ProductSwitcherService,
        { provide: I18nService, useFactory: () => new I18nMockService(translations) },
        { provide: PolicyService, useValue: { policyAppliesToUser$: () => of(false) } },
        {
          provide: UpgradeFlowService,
          useValue: {
            // Dismissed, so the stories show the chip on its own.
            calloutDismissed$: of(true),
            upgrade: () => Promise.resolve(),
            dismissCallout: () => Promise.resolve(),
          },
        },
        {
          provide: CoachmarkService,
          useValue: {
            activeStepId: signal(null),
            currentStepNumber: signal(0),
            totalSteps: signal(0),
            isRunning: signal(false),
            isStepActive: () => false,
            getStepPosition: (): undefined => undefined,
            getStepTitle: () => "",
            getStepDescription: () => "",
            getStepLearnMoreUrl: (): undefined => undefined,
            previousStep: () => Promise.resolve(),
            nextStep: () => Promise.resolve(),
            completeTour: () => Promise.resolve(),
          },
        },
        // The tour callout is not part of these stories: it never shows and never claims the slot.
        {
          provide: Vfo1TourCalloutService,
          useValue: { claimsSlot$: () => of(false), show$: () => of(false) },
        },
        // The chip gets these three from the web vault's root injector in production.
        { provide: DialogService, useValue: { open: (): void => {} } },
        {
          provide: PremiumUpgradePromptService,
          useValue: { promptForPremium: async (): Promise<void> => {} },
        },
        { provide: PremiumTrialHubFeatures, useValue: { topFeatures$: () => of([]) } },
      ],
    }),
    applicationConfig({
      providers: [
        provideNoopAnimations(),
        importProvidersFrom(RouterModule.forRoot([], { useHash: true })),
        { provide: GlobalStateProvider, useClass: StorybookGlobalStateProvider },
      ],
    }),
  ],
  render: () => ({
    props: { logo: PasswordManagerLogo },
    template: `
      <bit-layout>
        <app-side-nav slot="side-nav">
          <bit-nav-logo [openIcon]="logo" route="." label="Password Manager"></bit-nav-logo>
          <bit-nav-item text="Vaults" icon="bwi-vault"></bit-nav-item>
          <bit-nav-item text="Send" icon="bwi-send"></bit-nav-item>
          <bit-nav-item text="Tools" icon="bwi-wrench"></bit-nav-item>
          <bit-nav-item text="Reports" icon="bwi-sliders"></bit-nav-item>
          <bit-nav-item text="Settings" icon="bwi-cog"></bit-nav-item>
        </app-side-nav>
      </bit-layout>
    `,
  }),
} as Meta<WebSideNavComponent>;

type Story = StoryObj<WebSideNavComponent>;

/** The layout in use today: the chip sits in the footer, below the product switcher. */
export const CurrentLayout: Story = { decorators: [withTrial(activeTrial(25))] };

/** The redesigned layout behind `vfo1-foundation`: the chip sits in the callout slot, above the account row. */
export const RedesignedLayout: Story = {
  decorators: [withTrial(activeTrial(25))],
  globals: enabledFlags(FeatureFlag.VFO1Foundation),
};

/** A user without a reverse Premium trial: no chip. */
export const NoTrial: Story = { decorators: [withTrial(null)] };
