import { CurrencyPipe, DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, resource } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import {
  BadgeComponent,
  BadgeVariant,
  ButtonModule,
  SegmentedCardComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { premiumDate, premiumDateKeys } from "./premium-billing-dates";
import { BillingEnvironment, DesktopPremiumBillingService } from "./premium-billing.service";

export const PremiumStatus = Object.freeze({
  Loading: "loading",
  Personal: "personal",
  Organization: "organization",
  Free: "free",
} as const);
export type PremiumStatus = (typeof PremiumStatus)[keyof typeof PremiumStatus];

@Component({
  selector: "app-settings-premium-billing-premium",
  templateUrl: "settings-premium-billing-premium.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BadgeComponent,
    ButtonModule,
    CurrencyPipe,
    DatePipe,
    I18nPipe,
    SegmentedCardComponent,
    TypographyModule,
  ],
})
export class SettingsPremiumBillingPremiumComponent {
  private readonly billingService = inject(DesktopPremiumBillingService);
  private readonly premiumUpgradePromptService = inject(PremiumUpgradePromptService);
  private readonly logService = inject(LogService);

  protected readonly PremiumStatus = PremiumStatus;
  protected readonly storeBuild = this.billingService.isStoreBuild();
  private readonly environment = toSignal(this.billingService.billingEnvironment$);
  protected readonly selfHost = computed(
    () => this.environment() === BillingEnvironment.SelfHosted,
  );

  private readonly premiumState = toSignal(this.billingService.premiumState$);
  private readonly subscriptionVersion = toSignal(this.billingService.subscriptionVersion$, {
    initialValue: 0,
  });

  protected readonly status = computed<PremiumStatus>(() => {
    const state = this.premiumState();
    if (state == null) {
      return PremiumStatus.Loading;
    }
    if (state.personal) {
      return PremiumStatus.Personal;
    }
    return state.fromOrganization ? PremiumStatus.Organization : PremiumStatus.Free;
  });

  private readonly subscription = resource({
    params: () => {
      const state = this.premiumState();
      const version = this.subscriptionVersion();
      // Unknown environments make no billing request.
      const environment = this.environment();
      const known =
        environment === BillingEnvironment.Cloud || environment === BillingEnvironment.SelfHosted;
      return known && state?.personal && state.userId != null
        ? { userId: state.userId, version }
        : undefined;
    },
    loader: async ({ params: { userId } }) => {
      try {
        return await this.billingService.getSubscription(userId);
      } catch (error: unknown) {
        // On self-hosted servers the License card owns the failure message and the log entry.
        if (!this.selfHost()) {
          this.logService.error(
            "[SettingsPremiumBillingPremium] Failed to load subscription",
            error,
          );
        }
        throw error;
      }
    },
  });

  protected readonly subscriptionError = computed(
    () => !this.selfHost() && this.subscription.error() != null,
  );

  protected readonly date = computed(() => {
    if (this.status() !== PremiumStatus.Personal || this.subscription.error() != null) {
      return null;
    }
    const value = premiumDate(this.subscription.value() ?? null, this.selfHost());
    return value == null
      ? null
      : { key: premiumDateKeys[value.kind], date: value.date, amount: value.amount };
  });

  protected readonly badgeVariant = computed<BadgeVariant>(() =>
    this.status() === PremiumStatus.Free ? "subtle" : "success",
  );

  /** Upgrade is a purchase: never offered in store builds, and self-hosted servers use a license. */
  protected readonly showUpgrade = computed(
    () =>
      this.status() === PremiumStatus.Free &&
      !this.storeBuild &&
      this.environment() === BillingEnvironment.Cloud,
  );

  readonly available = computed(() => this.status() !== PremiumStatus.Loading);

  protected async upgrade(): Promise<void> {
    await this.premiumUpgradePromptService.promptForPremium();
  }
}
