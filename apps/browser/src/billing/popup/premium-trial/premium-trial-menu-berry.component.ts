import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
} from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { combineLatest, firstValueFrom, map, of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { CipherId } from "@bitwarden/common/types/guid";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { BerryComponent } from "@bitwarden/components";
import { SafeInjectionToken } from "@bitwarden/ui-common";

import {
  ITEM_COACH_MARK_BERRIES,
  PremiumTrialBerry,
  PremiumTrialBerryService,
  PremiumTrialItemCoachMark,
  PremiumTrialItemMenuDots,
} from "./premium-trial-berry.service";
import { PremiumTrialItemMenuAnchors } from "./premium-trial-item-menu-anchors.service";

/**
 * The trial's berry service, provided app-wide by the extension's popup. Optional: pages, tests
 * and stories that do not provide it show no dot and build none of the trial's services.
 */
export const OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE =
  new SafeInjectionToken<PremiumTrialBerryService>("OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE");

/** The places in an item's menu that can carry the trial's teal dot. */
export type PremiumTrialMenuBerryPlace = "moreOptions" | "edit";

/** The dots due on one item's "..." button: those of the coach marks that pointed at the item. */
function moreOptionsDots(dots: PremiumTrialItemMenuDots, itemId: CipherId): PremiumTrialBerry[] {
  return Object.values(PremiumTrialItemCoachMark)
    .filter((coachMark) => dots.pointed[coachMark] === itemId)
    .map((coachMark) => ITEM_COACH_MARK_BERRIES[coachMark])
    .filter((berry) => dots.due.has(berry));
}

/**
 * The reverse Premium trial's teal dot for a button in an item's menu, which takes a projected
 * `bit-berry`. Place it inside the button with `ngProjectAs="bit-berry"`. Shows the dot while it is
 * due, and clears it the first time the button is selected.
 *
 * On the "..." button the dot pulses, as dots on buttons do, and shows only on the item a coach
 * mark pointed at, on the row where the coach mark finds it: the item's topmost button on screen.
 * On "Edit" the dot is static, as on menu entries, and shows in any item's menu.
 */
@Component({
  selector: "app-premium-trial-menu-berry",
  // Lays out as the dot alone, so the button's berry slot places it as it would its own.
  host: { class: "tw-contents" },
  template: `
    @if (visible()) {
      <bit-berry
        type="status"
        variant="premium"
        aria-hidden="true"
        data-testid="premium-trial-berry"
        [pulse]="place() === 'moreOptions'"
      ></bit-berry>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BerryComponent],
})
export class PremiumTrialMenuBerryComponent {
  private readonly accountService = inject(AccountService);
  private readonly anchors = inject(PremiumTrialItemMenuAnchors);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly premiumTrialBerryService = inject<PremiumTrialBerryService | null>(
    OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE,
    { optional: true },
  );

  /** Which place in the item's menu this is. */
  readonly place = input.required<PremiumTrialMenuBerryPlace>();

  /** The id of the item whose menu this is. Needed on the "..." button. */
  readonly itemId = input<CipherViewLike["id"]>();

  private readonly dueBerries = toSignal(
    combineLatest([
      this.accountService.activeAccount$,
      toObservable(this.place),
      toObservable(this.itemId),
    ]).pipe(
      switchMap(([account, place, itemId]) => {
        const service = this.premiumTrialBerryService;
        if (account == null || service == null || (place === "moreOptions" && itemId == null)) {
          return of([] as PremiumTrialBerry[]);
        }
        return service
          .itemMenuDots$(account.id)
          .pipe(
            map((dots) =>
              place === "moreOptions"
                ? moreOptionsDots(dots, itemId as CipherId)
                : [PremiumTrialBerry.AttachmentsEdit].filter((berry) => dots.due.has(berry)),
            ),
          );
      }),
    ),
    { initialValue: [] as PremiumTrialBerry[] },
  );

  private readonly button = signal<HTMLElement | undefined>(undefined);

  private readonly onPointedRow = computed(() => {
    const itemId = this.itemId();
    const button = this.button();
    return itemId != null && button != null && this.anchors.button(itemId as CipherId)() === button;
  });

  protected readonly visible = computed(
    () => this.dueBerries().length > 0 && (this.place() === "edit" || this.onPointedRow()),
  );

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const button = this.host.nativeElement.closest<HTMLElement>("button, a");
      if (button == null) {
        return;
      }
      this.button.set(button);
      const itemId = this.itemId();
      if (this.place() === "moreOptions" && itemId != null) {
        destroyRef.onDestroy(this.anchors.register(itemId as CipherId, button));
      }
      const clear = (): void => void this.clear();
      button.addEventListener("click", clear);
      destroyRef.onDestroy(() => button.removeEventListener("click", clear));
    });
  }

  /** Clears the dots that are showing. */
  private async clear(): Promise<void> {
    const service = this.premiumTrialBerryService;
    if (service == null) {
      return;
    }
    const due = this.visible() ? this.dueBerries() : [];
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    for (const berry of due) {
      await service.clear(userId, berry);
    }
  }
}
