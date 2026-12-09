import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, resource } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { firstValueFrom } from "rxjs";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  BadgeComponent,
  ButtonModule,
  DialogService,
  SegmentedCardComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { PremiumLicenseUploadDialogComponent } from "./dialogs/premium-license-upload-dialog.component";
import { DesktopPremiumBillingService } from "./premium-billing.service";

/**
 * Self-hosted only: Premium on a self-hosted server comes from a license file issued by the
 * user's bitwarden.com account. Upload and status are handled here; getting the file is not.
 */
@Component({
  selector: "app-settings-premium-billing-license",
  templateUrl: "settings-premium-billing-license.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BadgeComponent,
    ButtonModule,
    DatePipe,
    I18nPipe,
    SegmentedCardComponent,
    TypographyModule,
  ],
})
export class SettingsPremiumBillingLicenseComponent {
  private readonly billingService = inject(DesktopPremiumBillingService);
  private readonly dialogService = inject(DialogService);
  private readonly logService = inject(LogService);

  /** Getting a license means buying on bitwarden.com, so the link is a purchase surface. */
  protected readonly showCloudLink = !this.billingService.isStoreBuild();

  private readonly premiumState = toSignal(this.billingService.premiumState$);
  private readonly subscriptionVersion = toSignal(this.billingService.subscriptionVersion$, {
    initialValue: 0,
  });

  protected readonly personal = computed(() => this.premiumState()?.personal === true);

  private readonly selfHost = toSignal(this.billingService.selfHost$);

  readonly available = computed(
    () => this.selfHost() === true && this.premiumState()?.userId != null,
  );

  private readonly subscription = resource({
    params: () => {
      const state = this.premiumState();
      const version = this.subscriptionVersion();
      return this.available() && state?.personal && state.userId != null
        ? { userId: state.userId, version }
        : undefined;
    },
    loader: async ({ params: { userId } }) => {
      try {
        return await this.billingService.getSubscription(userId);
      } catch (error: unknown) {
        this.logService.error(
          "[SettingsPremiumBillingLicense] Failed to load license status",
          error,
        );
        throw error;
      }
    },
  });

  protected readonly loadError = computed(() => this.subscription.error() != null);

  protected readonly expiration = computed(() =>
    this.subscription.error() != null ? null : (this.subscription.value()?.expiration ?? null),
  );

  protected readonly expired = computed(() => {
    const expiration = this.expiration();
    if (expiration == null) {
      return false;
    }
    const date = new Date(expiration);
    return !isNaN(date.getTime()) && date <= new Date();
  });

  protected async uploadLicense(): Promise<void> {
    await firstValueFrom(PremiumLicenseUploadDialogComponent.open(this.dialogService).closed);
  }

  protected async openCloudSubscription(): Promise<void> {
    this.billingService.launchUri(await this.billingService.getCloudSubscriptionUrl());
  }
}
