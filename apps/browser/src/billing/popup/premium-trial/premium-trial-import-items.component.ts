import { ChangeDetectionStrategy, Component, output } from "@angular/core";

import { ButtonModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { PremiumTrialBerryAnchorComponent } from "./premium-trial-berry-anchor.component";

/**
 * The "Import items" button the empty vault offers a user in a running reverse Premium trial,
 * with the trial's teal dot. The page decides when to show it and opens the importer.
 *
 * @example
 * ```html
 * <app-premium-trial-import-items slot="button" (selected)="navigateToImport()" />
 * ```
 */
@Component({
  selector: "app-premium-trial-import-items",
  template: `
    <app-premium-trial-berry-anchor berry="importItems">
      <button
        type="button"
        bitButton
        buttonType="primary"
        endIcon="bwi-popout"
        data-testid="premium-trial-import-items"
        (click)="selected.emit()"
      >
        {{ "importItems" | i18n }}
        <!-- The end icon says the importer opens in a new window; this says it to a screen reader. -->
        <span class="tw-sr-only">{{ "popOutNewWindow" | i18n }}</span>
      </button>
    </app-premium-trial-berry-anchor>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, I18nPipe, PremiumTrialBerryAnchorComponent],
  host: { class: "tw-inline-flex" },
})
export class PremiumTrialImportItemsComponent {
  /** Emits when the button is selected. */
  readonly selected = output<void>();
}
