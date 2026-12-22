import { Dialog } from "@angular/cdk/dialog";
import { DOCUMENT } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import { takeUntilDestroyed, toObservable } from "@angular/core/rxjs-interop";
import {
  catchError,
  combineLatest,
  concatMap,
  distinctUntilChanged,
  EMPTY,
  filter,
  map,
  merge,
  of,
  switchMap,
  take,
  withLatestFrom,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { UserId } from "@bitwarden/common/types/guid";
import {
  IconModule,
  PopoverAnchorRef,
  PopoverComponent,
  PopoverModule,
  PopoverRef,
  PopoverService,
  SvgModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import { CoachmarkService } from "@bitwarden/vault";

import { PremiumTrialBerryService, PremiumTrialItemCoachMark } from "./premium-trial-berry.service";
import { PremiumTrialFirstRunService } from "./premium-trial-first-run.service";
import { PremiumTrialItemMenuAnchors } from "./premium-trial-item-menu-anchors.service";
import { OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE } from "./premium-trial-menu-berry.component";
import { PremiumTrialTourStop } from "./premium-trial-progress.service";
import { BodyPart, INSERT_MARKS, splitBody, TOUR_STOPS } from "./premium-trial-tour-stops";
import {
  PremiumTrialCoachMark,
  PremiumTrialExploreCoachMark,
  PremiumTrialTourService,
} from "./premium-trial-tour.service";

/** How long to wait for the element a coach mark points at, such as the first item in the list. */
const ANCHOR_WAIT_MS = 2000;
const ANCHOR_POLL_MS = 100;

const ITEM_COACH_MARKS: ReadonlySet<string> = new Set(Object.values(PremiumTrialItemCoachMark));

/** Whether a coach mark points at an item's "..." button, where it leaves its teal dot. */
function isItemCoachMark(coachMark: PremiumTrialCoachMark): coachMark is PremiumTrialItemCoachMark {
  return ITEM_COACH_MARKS.has(coachMark);
}

/**
 * Shows the coach mark for the stop of the reverse Premium trial tour that is due, pointing at
 * the Health tab, an item's "More options" button, or the Send tab. Also shows the File
 * attachments or Archive coach mark when the hub's "Explore more" asks for it; both point at an
 * item's "More options" button. Placed on the vault tab, where every coach mark appears. Renders
 * nothing itself: the coach mark is an overlay.
 *
 * `CoachmarkComponent` and `CoachmarkService` from `@bitwarden/vault` are not used. They run a
 * tour the user steps through with Back and Next and a step counter, one stop straight after
 * another. These coach marks have no counter or buttons, and appear one at a time over several
 * visits, each after the feature before it has been tried.
 */
@Component({
  selector: "app-premium-trial-tour",
  template: `
    <bit-popover [title]="title()" (closed)="close()">
      @if (illustration(); as content) {
        <bit-popover-header>
          <!-- Decorative, so bit-svg hides it from assistive technology. It is inline, so the
               coach mark is its full height when it is positioned. -->
          <bit-svg
            slot="media"
            class="tw-w-full"
            data-testid="premium-trial-tour-illustration"
            [content]="content"
          ></bit-svg>
        </bit-popover-header>
      }
      <!-- bit-popover puts the opening focus on its title, so nothing here asks for it. -->
      <span class="tw-block" data-testid="premium-trial-tour-body">
        <!-- Each part is an element, so the template's own line breaks add no spaces. -->
        @for (part of body(); track $index) {
          @switch (part.kind) {
            @case ("bold") {
              <strong>{{ part.key | i18n }}</strong>
            }
            @case ("moreOptionsIcon") {
              <span
                class="tw-inline-flex tw-size-4 tw-items-center tw-justify-center tw-rounded tw-bg-bg-brand-soft tw-align-text-bottom tw-text-xs"
                data-testid="premium-trial-tour-more-options-icon"
              >
                <!-- The same icon as the item's More options button; the two change together. -->
                <bit-icon
                  name="bwi-ellipsis-v"
                  [ariaLabel]="'moreOptionsLabelNoPlaceholder' | i18n"
                ></bit-icon>
              </span>
            }
            @default {
              <span>{{ part.text }}</span>
            }
          }
        }
      </span>
    </bit-popover>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, IconModule, PopoverModule, SvgModule],
  // Keeps the empty host from taking up room as a flex item on the page it is placed in.
  host: { class: "tw-hidden" },
})
export class PremiumTrialTourComponent {
  private readonly accountService = inject(AccountService);
  private readonly coachmarkService = inject(CoachmarkService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = inject(Dialog);
  private readonly document = inject(DOCUMENT);
  private readonly i18nService = inject(I18nService);
  private readonly itemMenuAnchors = inject(PremiumTrialItemMenuAnchors);
  private readonly logService = inject(LogService);
  private readonly popoverService = inject(PopoverService);
  // Optional, like the dots it brings in: pages and stories that do not provide it record no item.
  private readonly premiumTrialBerryService = inject<PremiumTrialBerryService | null>(
    OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE,
    { optional: true },
  );
  private readonly premiumTrialTourService = inject(PremiumTrialTourService);

  /** Ready once the page has finished opening its own first-run prompts. */
  private readonly enabled = inject(PremiumTrialFirstRunService).ready;

  private readonly popover = viewChild.required(PopoverComponent);

  private readonly stop = signal<PremiumTrialCoachMark | null>(null);
  private readonly popoverRef = signal<PopoverRef | undefined>(undefined);

  /** A coach mark asked for from the hub has been answered on this visit to the page. */
  private readonly requestAnswered = signal(false);
  /** The page has been left. A coach mark still on its way to the screen stops where it is. */
  private readonly destroyed = signal(false);

  protected readonly title = computed(() => {
    const stop = this.stop();
    return stop ? this.i18nService.t(TOUR_STOPS[stop].titleKey) : "";
  });

  protected readonly illustration = computed(() => {
    const stop = this.stop();
    return stop ? TOUR_STOPS[stop].illustration : null;
  });

  /**
   * The body in parts, split where its translation has a placeholder, so a menu option's name can
   * be set in bold and an icon set inline without markup in the translation.
   */
  protected readonly body = computed((): BodyPart[] => {
    const stop = this.stop();
    if (stop == null) {
      return [];
    }
    const { bodyKey, bodyInserts = [] } = TOUR_STOPS[stop];
    const marks = INSERT_MARKS.slice(0, bodyInserts.length) as [string?, string?, string?];
    return splitBody(this.i18nService.t(bodyKey, ...marks), bodyInserts);
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.destroyed.set(true));

    const dueStop$ = combineLatest([
      toObservable(this.enabled),
      this.accountService.activeAccount$,
    ]).pipe(
      switchMap(([enabled, account]) =>
        enabled && account
          ? this.premiumTrialTourService
              .dueStop$(account.id)
              .pipe(map((stop) => ({ stop, userId: account.id })))
          : of(null),
      ),
      filter((due): due is { stop: PremiumTrialTourStop; userId: UserId } => due?.stop != null),
      // At most one stop of the tour for each visit to the page.
      take(1),
    );
    // Unlike a stop of the tour, a coach mark asked for from the hub opens every time.
    const requested$ = combineLatest([
      toObservable(this.enabled),
      this.accountService.activeAccount$,
      this.premiumTrialTourService.requested$,
    ]).pipe(
      map(([enabled, account, requested]) =>
        enabled && account && requested != null
          ? { coachMark: requested, userId: account.id }
          : null,
      ),
      distinctUntilChanged((a, b) => a?.coachMark === b?.coachMark),
      filter(
        (next): next is { coachMark: PremiumTrialExploreCoachMark; userId: UserId } => next != null,
      ),
    );

    // Coach marks go on screen one at a time, in the order they became ready. Both kinds can be
    // ready on the same visit, and each waits on state and on the page before it opens; taking
    // turns keeps one from opening on top of the other.
    merge(dueStop$, requested$)
      .pipe(
        concatMap((next) =>
          // Waits for a dialog that is open: the result of the import that began the tour, or the
          // hub, which is closing as it makes its request.
          this.dialog.afterAllClosed.pipe(
            take(1),
            withLatestFrom(this.premiumTrialTourService.requested$),
            concatMap(([, requested]) =>
              "coachMark" in next
                ? this.showRequested(next.userId, next.coachMark)
                : this.show(next.userId, next.stop, requested != null),
            ),
            // A coach mark that fails to open is reported and does not hold up the next. The
            // report carries the error alone, which comes from state or the overlay and holds no
            // Vault Data.
            catchError((error: unknown) => {
              this.logService.error("A Premium trial coach mark failed to open.", error);
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  /**
   * Shows a stop of the tour, unless the user has asked for another coach mark on this visit,
   * which takes its place. The stop then stays due for the next visit.
   */
  private async show(
    userId: UserId,
    stop: PremiumTrialTourStop,
    requestWaiting: boolean,
  ): Promise<void> {
    if (this.requestAnswered() || requestWaiting) {
      return;
    }
    // The redesigned-vault tour is on screen. This stop stays due for the next visit.
    if (this.coachmarkService.isRunning()) {
      return;
    }
    const anchor = await this.findAnchor(TOUR_STOPS[stop].anchorSelector);
    // The page was left while this waited: the stop stays due for the next visit.
    if (anchor == null || this.destroyed()) {
      return;
    }

    this.stop.set(stop);
    // Recorded before it opens, so closing the popup with the coach mark on screen does not bring
    // it back the next time.
    await this.premiumTrialTourService.markShown(userId, stop);
    const target = await this.pointAtItem(userId, stop, anchor);
    if (this.destroyed()) {
      return;
    }
    this.popoverRef.set(
      this.popoverService.open(this.popover(), target, { position: TOUR_STOPS[stop].position }),
    );
  }

  /**
   * Shows a coach mark the user asked for from the hub. Unlike a stop of the tour it is not
   * recorded as shown: it opens each time it is asked for.
   */
  private async showRequested(
    userId: UserId,
    coachMark: PremiumTrialExploreCoachMark,
  ): Promise<void> {
    // Answered once, whether or not there is anything to point at.
    this.premiumTrialTourService.clearRequest();
    this.requestAnswered.set(true);
    if (this.coachmarkService.isRunning()) {
      return;
    }
    const anchor = await this.findAnchor(TOUR_STOPS[coachMark].anchorSelector);
    if (anchor == null || this.destroyed()) {
      return;
    }

    this.close();
    this.stop.set(coachMark);
    const target = await this.pointAtItem(userId, coachMark, anchor);
    if (this.destroyed()) {
      return;
    }
    this.popoverRef.set(
      this.popoverService.open(this.popover(), target, {
        position: TOUR_STOPS[coachMark].position,
      }),
    );
  }

  /**
   * For a coach mark that points at an item's "..." button: records the item, which brings in its
   * teal dot, and points at that item's button from then on, so the coach mark follows the item
   * as the list rebuilds its rows. Any other coach mark keeps the element it found.
   */
  private async pointAtItem(
    userId: UserId,
    coachMark: PremiumTrialCoachMark,
    anchor: HTMLElement,
  ): Promise<PopoverAnchorRef> {
    if (!isItemCoachMark(coachMark)) {
      return anchor;
    }
    const itemId = this.itemMenuAnchors.itemOf(anchor);
    if (itemId == null || this.premiumTrialBerryService == null) {
      return anchor;
    }
    await this.premiumTrialBerryService.pointAt(userId, coachMark, itemId);
    return this.itemMenuAnchors.button(itemId);
  }

  protected close(): void {
    this.popoverRef()?.close();
  }

  /** The element may not be rendered yet: the item list loads after the page does. */
  private async findAnchor(selector: string): Promise<HTMLElement | null> {
    for (let waited = 0; waited <= ANCHOR_WAIT_MS && !this.destroyed(); waited += ANCHOR_POLL_MS) {
      const anchor = this.document.querySelector<HTMLElement>(selector);
      if (anchor != null) {
        return anchor;
      }
      await new Promise((resolve) => setTimeout(resolve, ANCHOR_POLL_MS));
    }
    // The page was left: nothing is missing.
    if (!this.destroyed()) {
      this.logService.info(`A Premium trial coach mark found nothing matching "${selector}".`);
    }
    return null;
  }
}
