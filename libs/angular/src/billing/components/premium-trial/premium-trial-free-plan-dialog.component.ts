import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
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
          @for (part of howToUpgradeParts; track $index) {
            <span [class.tw-font-bold]="part.bold">{{ part.text }}</span>
          }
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
  private readonly i18nService = inject(I18nService);

  /** The upgrade instructions, split so that the names of the tab and setting are bold. A client whose copy does not name them shows plain text. */
  protected readonly howToUpgradeParts = this.splitNames(
    this.i18nService.t(
      "premiumTrialFreePlanHowToUpgrade",
      this.i18nService.t("settings"),
      this.i18nService.t("moreFromBitwarden"),
    ),
    [this.i18nService.t("settings"), this.i18nService.t("moreFromBitwarden")],
  );

  private splitNames(text: string, names: string[]): { text: string; bold: boolean }[] {
    const escaped = names
      .filter((name) => name !== "")
      .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return text
      .split(new RegExp(`(${escaped.join("|")})`))
      .filter((part) => part !== "")
      .map((part) => ({ text: part, bold: names.includes(part) }));
  }

  static open(dialogService: DialogService) {
    return dialogService.open(PremiumTrialFreePlanDialogComponent);
  }
}
