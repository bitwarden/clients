import { ChangeDetectionStrategy, Component, inject, input } from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { combineLatest, map, of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BerryComponent } from "@bitwarden/components";

import { PremiumTrialBerry, PremiumTrialBerryService } from "./premium-trial-berry.service";

/**
 * Wraps a button that can carry the reverse Premium trial's teal dot, a pulsing premium
 * `bit-berry`. Shows the dot at the button's top right corner while it is due, and clears it the
 * first time the button is selected.
 * For anyone not in a trial it only wraps.
 *
 * @example
 * ```html
 * <app-premium-trial-berry-anchor berry="importItems">
 *   <button type="button" bitButton>Import items</button>
 * </app-premium-trial-berry-anchor>
 * ```
 */
@Component({
  selector: "app-premium-trial-berry-anchor",
  template: `
    <ng-content></ng-content>
    @if (visible()) {
      <!-- Decorative: pinned to the button's top right corner and hidden from screen readers. -->
      <bit-berry
        type="status"
        variant="premium"
        pulse
        aria-hidden="true"
        data-testid="premium-trial-berry"
        class="tw-pointer-events-none tw-absolute -tw-right-1 -tw-top-1"
      ></bit-berry>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BerryComponent],
  host: {
    class: "tw-relative tw-inline-flex",
    "(click)": "clear()",
  },
})
export class PremiumTrialBerryAnchorComponent {
  private readonly accountService = inject(AccountService);
  private readonly premiumTrialBerryService = inject(PremiumTrialBerryService);

  /** Which of the trial's dots this button carries. Null when it carries none. */
  readonly berry = input.required<PremiumTrialBerry | null>();

  private readonly userId = toSignal(
    this.accountService.activeAccount$.pipe(map((account) => account?.id)),
  );

  protected readonly visible = toSignal(
    combineLatest([toObservable(this.berry), this.accountService.activeAccount$]).pipe(
      switchMap(([berry, account]) =>
        account && berry != null
          ? this.premiumTrialBerryService
              .visible$(account.id)
              .pipe(map((berries) => berries.has(berry)))
          : of(false),
      ),
    ),
    { initialValue: false },
  );

  protected async clear(): Promise<void> {
    const userId = this.userId();
    const berry = this.berry();
    if (userId && berry != null && this.visible()) {
      await this.premiumTrialBerryService.clear(userId, berry);
    }
  }
}
