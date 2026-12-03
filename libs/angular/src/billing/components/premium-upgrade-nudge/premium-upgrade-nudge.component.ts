import { CurrencyPipe, NgTemplateOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { catchError, firstValueFrom, map, of } from "rxjs";

import { ClientType } from "@bitwarden/client-type";
import {
  PremiumUpgradeNudgeImage,
  PremiumUpgradeNudgeOptions,
} from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import {
  AsyncActionsModule,
  ButtonModule,
  DIALOG_DATA,
  DialogConfig,
  DialogModule,
  DialogRef,
  DialogService,
  IconModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DarkImageSourceDirective } from "../../../directives/dark-image-source.directive";
import { PremiumPillComponent } from "../premium-pill";

type NudgeImage = { light: string; dark: string; width: number; height: number };

const NUDGE_IMAGES: Record<PremiumUpgradeNudgeImage, NudgeImage> = {
  totp: {
    light: "images/premium/premium-nudge-totp-light.png",
    dark: "images/premium/premium-nudge-totp-dark.png",
    width: 339,
    height: 138,
  },
};

export const PremiumUpgradeNudgeDialogResult = Object.freeze({
  UpgradeStarted: "upgradeStarted",
  UpgradeFailed: "upgradeFailed",
  Dismissed: "dismissed",
} as const);
export type PremiumUpgradeNudgeDialogResult =
  (typeof PremiumUpgradeNudgeDialogResult)[keyof typeof PremiumUpgradeNudgeDialogResult];

export type PremiumUpgradeNudgeDialogData = {
  options: PremiumUpgradeNudgeOptions;
  upgrade: () => Promise<boolean>;
};

@Component({
  selector: "billing-premium-upgrade-nudge",
  templateUrl: "./premium-upgrade-nudge.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CurrencyPipe,
    NgTemplateOutlet,
    AsyncActionsModule,
    ButtonModule,
    DialogModule,
    IconModule,
    TypographyModule,
    I18nPipe,
    DarkImageSourceDirective,
    PremiumPillComponent,
  ],
})
export class PremiumUpgradeNudgeComponent {
  private readonly data = inject<PremiumUpgradeNudgeDialogData>(DIALOG_DATA);
  private readonly dialogRef = inject<DialogRef<PremiumUpgradeNudgeDialogResult>>(DialogRef);
  private readonly subscriptionPricingService = inject(SubscriptionPricingServiceAbstraction);
  private readonly platformUtilsService = inject(PlatformUtilsService);

  protected readonly options = this.data.options;
  protected readonly image = this.options.image ? NUDGE_IMAGES[this.options.image] : undefined;
  private readonly clientType = this.platformUtilsService.getClientType();
  protected readonly sheet = this.clientType === ClientType.Browser;
  protected readonly externalCheckout =
    this.clientType === ClientType.Browser || this.clientType === ClientType.Desktop;

  protected readonly monthlyPrice = toSignal(
    this.subscriptionPricingService.getPremiumSubscriptionPricingTier$().pipe(
      map(({ passwordManager: { annualPrice } }) =>
        annualPrice != null ? annualPrice / 12 : undefined,
      ),
      catchError(() => of(undefined)),
    ),
  );

  protected readonly upgrade = async (): Promise<void> => {
    const started = await this.data.upgrade();
    await this.dialogRef.close(
      started
        ? PremiumUpgradeNudgeDialogResult.UpgradeStarted
        : PremiumUpgradeNudgeDialogResult.UpgradeFailed,
    );
  };

  protected dismiss(): void {
    void this.dialogRef.close(PremiumUpgradeNudgeDialogResult.Dismissed);
  }

  static open(
    dialogService: DialogService,
    config: DialogConfig<PremiumUpgradeNudgeDialogData> & { data: PremiumUpgradeNudgeDialogData },
    onDismissed?: () => void,
  ): DialogRef<PremiumUpgradeNudgeDialogResult, PremiumUpgradeNudgeComponent> {
    const dialogRef = dialogService.open<
      PremiumUpgradeNudgeDialogResult,
      PremiumUpgradeNudgeDialogData,
      PremiumUpgradeNudgeComponent
    >(PremiumUpgradeNudgeComponent, config);
    if (onDismissed != null) {
      void firstValueFrom(dialogRef.closed).then((result) => {
        if (result !== PremiumUpgradeNudgeDialogResult.UpgradeStarted) {
          onDismissed();
        }
      });
    }
    return dialogRef;
  }
}
