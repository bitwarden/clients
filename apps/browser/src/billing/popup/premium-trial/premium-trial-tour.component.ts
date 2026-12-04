import { Dialog } from "@angular/cdk/dialog";
import { DOCUMENT } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from "@angular/core";
import { takeUntilDestroyed, toObservable } from "@angular/core/rxjs-interop";
import { combineLatest, filter, map, of, switchMap, take } from "rxjs";

import {
  BitSvg,
  PremiumTrialTourHealth,
  PremiumTrialTourSendFiles,
  PremiumTrialTourShareViaLink,
} from "@bitwarden/assets/svg";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";
import {
  PopoverComponent,
  PopoverModule,
  PopoverRef,
  PopoverService,
  PositionIdentifier,
  SvgModule,
} from "@bitwarden/components";
import { CoachmarkService } from "@bitwarden/vault";

import { PremiumTrialFeature } from "./premium-trial-progress.service";
import { PremiumTrialTourService } from "./premium-trial-tour.service";

type TourStop = {
  titleKey: string;
  bodyKey: string;
  /** The design's illustration, shown above the title. Decorative. */
  illustration: BitSvg;
  /** Finds the element in the popup that the coach mark points at. */
  anchorSelector: string;
  position: PositionIdentifier;
};

/** Stands in for the feature name while the body is translated, to find where it goes. */
const FEATURE_NAME_MARK = "\u0000";

const TOUR_STOPS: Record<PremiumTrialFeature, TourStop> = {
  [PremiumTrialFeature.Health]: {
    titleKey: "premiumTrialTourHealthTitle",
    bodyKey: "premiumTrialTourHealthBody",
    illustration: PremiumTrialTourHealth,
    anchorSelector: 'bit-bottom-navigation [data-nav-page="/tabs/health"]',
    // Health is the fourth of five tabs. Centred on it, the coach mark would run off the popup
    // and be pushed back in, which leaves its arrow, fixed at the middle, off the tab. Opening
    // towards the start keeps the arrow on Health at the popup's default and wide widths. At the
    // narrow width the coach mark fills the popup and no placement puts the arrow on the tab.
    position: "above-end",
  },
  [PremiumTrialFeature.ShareViaLink]: {
    titleKey: "premiumTrialTourShareTitle",
    bodyKey: "premiumTrialTourShareBody",
    illustration: PremiumTrialTourShareViaLink,
    // The first item in the list stands for "any item".
    anchorSelector: "app-item-more-options button",
    position: "above-end",
  },
  [PremiumTrialFeature.SendFiles]: {
    titleKey: "premiumTrialTourSendTitle",
    bodyKey: "premiumTrialTourSendBody",
    illustration: PremiumTrialTourSendFiles,
    anchorSelector: 'bit-bottom-navigation [data-nav-page="/tabs/send"]',
    position: "above-center",
  },
};

/** How long to wait for the element a coach mark points at, such as the first item in the list. */
const ANCHOR_WAIT_MS = 2000;
const ANCHOR_POLL_MS = 100;

/**
 * Shows the coach mark for the stop of the reverse Premium trial tour that is due, pointing at
 * the Health tab, an item's "More options" button, or the Send tab. Placed on the vault tab, where
 * every stop of the tour appears. Renders nothing itself: the coach mark is an overlay.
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
      <!-- Takes the focus when the coach mark opens. Otherwise it lands on the close button, whose
           tooltip then shows over the coach mark each time one opens. -->
      <span
        cdkFocusInitial
        tabindex="-1"
        class="tw-block focus-visible:tw-outline-none"
        data-testid="premium-trial-tour-body"
      >
        {{ body().before }}
        @if (body().featureName; as featureName) {
          <strong>{{ featureName }}</strong
          >{{ body().after }}
        }
      </span>
    </bit-popover>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PopoverModule, SvgModule],
  // Keeps the empty host from taking up room as a flex item on the page it is placed in.
  host: { class: "tw-hidden" },
})
export class PremiumTrialTourComponent {
  private readonly accountService = inject(AccountService);
  private readonly coachmarkService = inject(CoachmarkService);
  private readonly dialog = inject(Dialog);
  private readonly document = inject(DOCUMENT);
  private readonly i18nService = inject(I18nService);
  private readonly popoverService = inject(PopoverService);
  private readonly premiumTrialTourService = inject(PremiumTrialTourService);

  /**
   * Set by the page once it has finished opening its own first-run prompts, so a coach mark does
   * not open underneath one of them.
   */
  readonly enabled = input(false);

  private readonly popover = viewChild.required(PopoverComponent);

  private readonly stop = signal<PremiumTrialFeature | null>(null);
  private readonly popoverRef = signal<PopoverRef | undefined>(undefined);

  protected readonly title = computed(() => {
    const stop = this.stop();
    return stop ? this.i18nService.t(TOUR_STOPS[stop].titleKey) : "";
  });

  protected readonly illustration = computed(() => {
    const stop = this.stop();
    return stop ? TOUR_STOPS[stop].illustration : null;
  });

  /**
   * The body, split around the feature name where it has one so the name can be set in bold
   * without markup in the translation.
   */
  protected readonly body = computed(() => {
    const stop = this.stop();
    if (stop == null) {
      return { before: "" };
    }
    const bodyKey = TOUR_STOPS[stop].bodyKey;
    if (stop !== PremiumTrialFeature.ShareViaLink) {
      return { before: this.i18nService.t(bodyKey) };
    }
    const [before, after = ""] = this.i18nService
      .t(bodyKey, FEATURE_NAME_MARK)
      .split(FEATURE_NAME_MARK);
    return { before, featureName: this.i18nService.t("shareViaLink"), after };
  });

  constructor() {
    combineLatest([toObservable(this.enabled), this.accountService.activeAccount$])
      .pipe(
        switchMap(([enabled, account]) =>
          enabled && account
            ? this.premiumTrialTourService
                .dueStop$(account.id)
                .pipe(map((stop) => ({ stop, userId: account.id })))
            : of(null),
        ),
        filter((due): due is { stop: PremiumTrialFeature; userId: UserId } => due?.stop != null),
        // At most one coach mark for each visit to the page.
        take(1),
        // Waits for a dialog that is open, such as the result of the import that began the tour.
        switchMap((due) =>
          this.dialog.afterAllClosed.pipe(
            take(1),
            map(() => due),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((due) => void this.show(due.userId, due.stop));
  }

  private async show(userId: UserId, stop: PremiumTrialFeature): Promise<void> {
    // The redesigned-vault tour is on screen. This stop stays due for the next visit.
    if (this.coachmarkService.isRunning()) {
      return;
    }
    const anchor = await this.findAnchor(TOUR_STOPS[stop].anchorSelector);
    if (anchor == null) {
      return;
    }

    this.stop.set(stop);
    // Recorded before it opens, so closing the popup with the coach mark on screen does not bring
    // it back the next time.
    await this.premiumTrialTourService.markShown(userId, stop);
    this.popoverRef.set(
      this.popoverService.open(this.popover(), anchor, { position: TOUR_STOPS[stop].position }),
    );
  }

  protected close(): void {
    this.popoverRef()?.close();
  }

  /** The element may not be rendered yet: the item list loads after the page does. */
  private async findAnchor(selector: string): Promise<HTMLElement | null> {
    for (let waited = 0; waited <= ANCHOR_WAIT_MS; waited += ANCHOR_POLL_MS) {
      const anchor = this.document.querySelector<HTMLElement>(selector);
      if (anchor != null) {
        return anchor;
      }
      await new Promise((resolve) => setTimeout(resolve, ANCHOR_POLL_MS));
    }
    return null;
  }
}
