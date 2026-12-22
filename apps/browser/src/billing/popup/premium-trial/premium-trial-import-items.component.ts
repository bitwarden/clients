import { ChangeDetectionStrategy, Component, inject, output } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { map, of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BerryComponent, ButtonModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { PremiumTrialBerry, PremiumTrialBerryService } from "./premium-trial-berry.service";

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
    <button
      type="button"
      bitButton
      buttonType="primary"
      startIcon="bwi-external-link"
      data-testid="premium-trial-import-items"
      (click)="select()"
    >
      {{ "importItems" | i18n }}
      <span class="tw-sr-only">{{ "popOutNewWindow" | i18n }}</span>
      @if (berry()) {
        <bit-berry
          type="status"
          variant="premium"
          pulse
          aria-hidden="true"
          data-testid="premium-trial-berry"
        ></bit-berry>
      }
    </button>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BerryComponent, ButtonModule, I18nPipe],
  host: { class: "tw-inline-flex" },
})
export class PremiumTrialImportItemsComponent {
  private readonly accountService = inject(AccountService);
  private readonly premiumTrialBerryService = inject(PremiumTrialBerryService);

  /** Emits when the button is selected. */
  readonly selected = output<void>();

  private readonly account = toSignal(this.accountService.activeAccount$, { initialValue: null });

  protected readonly berry = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account
          ? this.premiumTrialBerryService
              .visible$(account.id)
              .pipe(map((berries) => berries.has(PremiumTrialBerry.ImportItems)))
          : of(false),
      ),
    ),
    { initialValue: false },
  );

  protected async select(): Promise<void> {
    const account = this.account();
    if (account && this.berry()) {
      await this.premiumTrialBerryService.clear(account.id, PremiumTrialBerry.ImportItems);
    }
    this.selected.emit();
  }
}
