import { ChangeDetectionStrategy, Component } from "@angular/core";

import { ButtonModule, DialogModule, DialogService, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/**
 * Confirms to a user who chose the Free plan when their reverse Premium trial ended that nothing
 * was deleted, and says how to upgrade later.
 */
@Component({
  template: `
    <bit-simple-dialog hideIcon>
      <span bitDialogTitle>{{ "premiumTrialFreePlanTitle" | i18n }}</span>
      <div bitDialogContent>
        <p bitTypography="body1" class="tw-mt-0 tw-mb-4">
          {{ "premiumTrialFreePlanBody" | i18n }}
        </p>
        <p
          bitTypography="body1"
          class="tw-m-0"
          data-testid="premium-trial-free-plan-how-to-upgrade"
        >
          {{ "premiumTrialFreePlanHowToUpgrade" | i18n }}
        </p>
      </div>
      <ng-container bitDialogFooter>
        <button
          type="button"
          bitButton
          buttonType="primary"
          bitDialogClose
          data-testid="premium-trial-free-plan-got-it"
        >
          {{ "gotIt" | i18n }}
        </button>
      </ng-container>
    </bit-simple-dialog>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, DialogModule, I18nPipe, TypographyModule],
})
export class PremiumTrialFreePlanDialogComponent {
  static open(dialogService: DialogService) {
    return dialogService.open(PremiumTrialFreePlanDialogComponent);
  }
}
