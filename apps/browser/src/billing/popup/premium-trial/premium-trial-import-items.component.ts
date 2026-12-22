import { ChangeDetectionStrategy, Component, output } from "@angular/core";

import { ButtonModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { PremiumTrialBerryAnchorComponent } from "./premium-trial-berry-anchor.component";

/**
 * The "Import items" button an empty vault offers a user in a running reverse Premium trial, with
 * the trial's teal dot.
 *
 * @example
 * ```html
 * <app-premium-trial-import-items slot="empty-add-item" (selected)="navigateToImport()" />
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
        startIcon="bwi-external-link"
        data-testid="premium-trial-import-items"
        (click)="selected.emit()"
      >
        {{ "importItems" | i18n }}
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
