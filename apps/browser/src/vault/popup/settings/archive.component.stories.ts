import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { Router } from "@angular/router";
import { applicationConfig, componentWrapperDecorator, Meta, StoryObj } from "@storybook/angular";
import { BehaviorSubject, of } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { DialogService, I18nMockService, ToastService } from "@bitwarden/components";
import { LogService } from "@bitwarden/logging";
import { PasswordRepromptService } from "@bitwarden/vault";

import { PopupRouterCacheService } from "../../../platform/popup/view-cache/popup-router-cache.service";

import { ArchiveComponent } from "./archive.component";

function login(id: string, name: string, username: string): CipherView {
  const cipher = new CipherView();
  cipher.id = id;
  cipher.name = name;
  cipher.type = CipherType.Login;
  cipher.login = new LoginView();
  cipher.login.username = username;
  return cipher;
}

const ARCHIVED_ITEMS = [
  login("cipher-1", "Old bank account", "pat@example.com"),
  login("cipher-2", "Gym membership", "pat@example.com"),
];

const TRIAL_ENDED: PremiumTrial = {
  endDate: new Date("2026-12-01T00:00:00Z"),
  status: PremiumTrialStatus.Ended,
  daysRemaining: 0,
};

function buildProviders(premiumTrial: PremiumTrial | null) {
  return [
    provideNoopAnimations(),
    { provide: Router, useValue: { navigate: () => Promise.resolve(true) } },
    {
      provide: AccountService,
      useValue: { activeAccount$: new BehaviorSubject({ id: "user-id" }) },
    },
    {
      provide: BillingAccountProfileStateService,
      useValue: { premiumTrial$: () => of(premiumTrial) },
    },
    { provide: PasswordRepromptService, useValue: { showPasswordPrompt: async () => true } },
    {
      provide: OrganizationService,
      useValue: { hasOrganizations: () => of(false), organizations$: () => of([]) },
    },
    { provide: CollectionService, useValue: { decryptedCollections$: () => of([]) } },
    { provide: CipherService, useValue: {} },
    {
      provide: CipherArchiveService,
      useValue: {
        userHasPremium$: () => of(false),
        archivedCiphers$: () => of(ARCHIVED_ITEMS),
        userCanArchive$: () => of(false),
        showSubscriptionEndedMessaging$: () => of(true),
      },
    },
    { provide: ToastService, useValue: { showToast: () => {} } },
    { provide: DialogService, useValue: {} },
    { provide: PopupRouterCacheService, useValue: { back: () => Promise.resolve() } },
    { provide: PlatformUtilsService, useValue: { getClientType: () => "browser" } },
    { provide: LogService, useValue: { error: () => {} } },
    {
      provide: EnvironmentService,
      useValue: { environment$: of({ getIconsUrl: () => "https://icons.example.com" }) },
    },
    { provide: DomainSettingsService, useValue: { showFavicons$: of(false) } },
    { provide: CipherAuthorizationService, useValue: { canDeleteCipher$: () => of(true) } },
    { provide: ConfigService, useValue: { getFeatureFlag$: () => of(false) } },
    {
      provide: I18nService,
      useFactory: () =>
        new I18nMockService({
          archiveNoun: "Archive",
          back: "Back",
          popOutNewWindow: "Pop out to a new window",
          loading: "Loading",
          itemsInArchive: "Items in archive",
          noItemsInArchive: "No items in archive",
          noItemsInArchiveDesc:
            "Archived items will appear here and will be excluded from general search results and autofill suggestions.",
          premiumSubscriptionEnded: "Your Premium subscription ended",
          archivePremiumRestart:
            "To regain access to your archive, restart your Premium subscription. If you edit details for an archived item before restarting, it'll be moved back into your vault.",
          restartPremium: "Restart Premium",
          premiumTrialEndedArchiveTitle: "Your Premium trial ended",
          premiumTrialEndedArchiveDesc:
            "To regain access to your archive, upgrade to Premium. If you edit details for an archived item before upgrading, it'll be moved back into your vault.",
          upgradeToPremium: "Upgrade to Premium",
          viewItemTitle: (name: string) => `View item - ${name}`,
          moreOptionsTitle: (name: string) => `More options - ${name}`,
          options: "Options",
          attachments: "Attachments",
          edit: "Edit",
          clone: "Clone",
          unArchive: "Unarchive",
          assignToCollections: "Assign to collections",
          delete: "Delete",
        }),
    },
  ];
}

const popupFrame = componentWrapperDecorator(
  (story) =>
    `<div class="tw-flex tw-flex-col" style="width: 380px; height: 600px">
       <div class="tw-flex tw-flex-col tw-flex-1 tw-min-h-0 [&>*]:tw-flex-1 [&>*]:tw-min-h-0">${story}</div>
     </div>`,
);

export default {
  title: "Browser/Vault/Archive/Premium Ended Notice",
  component: ArchiveComponent,
} as Meta<ArchiveComponent>;

type Story = StoryObj<ArchiveComponent>;

/** A user whose reverse Premium trial ended without a purchase. */
export const TrialEnded: Story = {
  decorators: [applicationConfig({ providers: buildProviders(TRIAL_ENDED) }), popupFrame],
};

/** A user whose paid Premium subscription ended: the wording is unchanged. */
export const SubscriptionEnded: Story = {
  decorators: [applicationConfig({ providers: buildProviders(null) }), popupFrame],
};
