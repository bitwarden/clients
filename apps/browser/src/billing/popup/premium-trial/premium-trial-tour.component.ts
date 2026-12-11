import { Dialog } from "@angular/cdk/dialog";
import { DOCUMENT } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  signal,
  viewChild,
} from "@angular/core";
import { takeUntilDestroyed, toObservable } from "@angular/core/rxjs-interop";
import { combineLatest, filter, firstValueFrom, map, of, switchMap, take } from "rxjs";

import {
  BitSvg,
  PremiumTrialTourArchive,
  PremiumTrialTourFileAttachments,
  PremiumTrialTourHealth,
  PremiumTrialTourSendFiles,
  PremiumTrialTourShareViaLink,
} from "@bitwarden/assets/svg";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { UserId } from "@bitwarden/common/types/guid";
import {
  IconModule,
  PopoverComponent,
  PopoverModule,
  PopoverRef,
  PopoverService,
  PositionIdentifier,
  SvgModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import { CoachmarkService } from "@bitwarden/vault";

import { PremiumTrialFeature } from "./premium-trial-progress.service";
import {
  PremiumTrialCoachMark,
  PremiumTrialExploreCoachMark,
  PremiumTrialTourService,
} from "./premium-trial-tour.service";

/**
 * Something set into a coach mark's body where its translation has a placeholder: the name of a
 * menu option in bold, or the icon of an item's "More options" button.
 */
type BodyInsert = { bold: string } | "moreOptionsIcon";

type BodyPart =
  { kind: "text" | "bold"; text: string } | { kind: "moreOptionsIcon"; text?: undefined };

type TourStop = {
  titleKey: string;
  bodyKey: string;
  /** What goes at the body's placeholders, in their order. At most three. */
  bodyInserts?: BodyInsert[];
  /** The design's illustration, shown above the title. Decorative. */
  illustration: BitSvg;
  /** Finds the element in the popup that the coach mark points at. */
  anchorSelector: string;
  position: PositionIdentifier;
};

/**
 * Stand in for the inserts while a body is translated, to find where each goes. From the private
 * use area, so none can be part of a translation.
 */
const INSERT_MARKS = ["\uE000", "\uE001", "\uE002"];
const INSERT_MARK_PATTERN = /([\uE000-\uE002])/;

/** The first item in the list stands for "any item". */
const FIRST_ITEM_MORE_OPTIONS = "app-item-more-options button";

const TOUR_STOPS: Record<PremiumTrialCoachMark, TourStop> = {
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
    bodyInserts: [{ bold: "shareViaLink" }],
    illustration: PremiumTrialTourShareViaLink,
    anchorSelector: FIRST_ITEM_MORE_OPTIONS,
    position: "above-end",
  },
  [PremiumTrialFeature.SendFiles]: {
    titleKey: "premiumTrialTourSendTitle",
    bodyKey: "premiumTrialTourSendBody",
    illustration: PremiumTrialTourSendFiles,
    anchorSelector: 'bit-bottom-navigation [data-nav-page="/tabs/send"]',
    position: "above-center",
  },
  [PremiumTrialExploreCoachMark.FileAttachments]: {
    titleKey: "premiumTrialTourAttachmentsTitle",
    bodyKey: "premiumTrialTourAttachmentsBody",
    bodyInserts: ["moreOptionsIcon", { bold: "edit" }, { bold: "attachments" }],
    illustration: PremiumTrialTourFileAttachments,
    anchorSelector: FIRST_ITEM_MORE_OPTIONS,
    position: "above-end",
  },
  [PremiumTrialExploreCoachMark.Archive]: {
    titleKey: "premiumTrialTourArchiveTitle",
    bodyKey: "premiumTrialTourArchiveBody",
    bodyInserts: ["moreOptionsIcon", { bold: "archiveVerb" }],
    illustration: PremiumTrialTourArchive,
    anchorSelector: FIRST_ITEM_MORE_OPTIONS,
    position: "above-end",
  },
};

/** How long to wait for the element a coach mark points at, such as the first item in the list. */
const ANCHOR_WAIT_MS = 2000;
const ANCHOR_POLL_MS = 100;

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
              <strong>{{ part.text }}</strong>
            }
            @case ("moreOptionsIcon") {
              <span
                class="tw-inline-flex tw-size-4 tw-items-center tw-justify-center tw-rounded tw-bg-bg-brand-soft tw-align-text-bottom tw-text-xs"
                data-testid="premium-trial-tour-more-options-icon"
              >
                <bit-icon
                  name="bwi-ellipsis-h"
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
  private readonly logService = inject(LogService);
  private readonly popoverService = inject(PopoverService);
  private readonly premiumTrialTourService = inject(PremiumTrialTourService);

  /**
   * Set by the page once it has finished opening its own first-run prompts, so a coach mark does
   * not open underneath one of them.
   */
  readonly enabled = input(false);

  private readonly popover = viewChild.required(PopoverComponent);

  private readonly stop = signal<PremiumTrialCoachMark | null>(null);
  private readonly popoverRef = signal<PopoverRef | undefined>(undefined);

  /** The coach mark being put on screen, if any. The next one waits for it. */
  private readonly opening = signal<Promise<void>>(Promise.resolve());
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
    return this.i18nService
      .t(bodyKey, ...marks)
      .split(INSERT_MARK_PATTERN)
      .filter((text) => text !== "")
      .map((text): BodyPart => {
        const insert = bodyInserts[INSERT_MARKS.indexOf(text)];
        if (insert == null) {
          return { kind: "text", text };
        }
        return insert === "moreOptionsIcon"
          ? { kind: "moreOptionsIcon" }
          : { kind: "bold", text: this.i18nService.t(insert.bold) };
      });
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.destroyed.set(true));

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
      .subscribe((due) => this.inTurn(() => this.show(due.userId, due.stop)));

    combineLatest([
      toObservable(this.enabled),
      this.accountService.activeAccount$,
      this.premiumTrialTourService.requested$,
    ])
      .pipe(
        map(([enabled, account, requested]) => (enabled && account ? requested : null)),
        filter((requested) => requested != null),
        // Waits for the hub, which is closing as it makes the request.
        switchMap((requested) =>
          this.dialog.afterAllClosed.pipe(
            take(1),
            map(() => requested),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((requested) => this.inTurn(() => this.showRequested(requested)));
  }

  /**
   * Puts coach marks on screen one at a time. A stop of the tour and a coach mark asked for from
   * the hub can both be ready on the same visit, and each waits on state and on the page before
   * it opens; taking turns keeps one from opening on top of the other.
   *
   * A coach mark that fails to open is reported and does not hold up the next. The report carries
   * the error alone, which comes from state or the overlay and holds no Vault Data.
   */
  private inTurn(open: () => Promise<void>): void {
    const report = (error: unknown): void =>
      this.logService.error("A Premium trial coach mark failed to open.", error);
    this.opening.update((before) => before.then(() => open().catch(report)));
  }

  private async show(userId: UserId, stop: PremiumTrialFeature): Promise<void> {
    // The user has asked for another coach mark on this visit, which takes this one's place.
    // This stop stays due for the next visit.
    const requested = await firstValueFrom(this.premiumTrialTourService.requested$);
    if (this.requestAnswered() || requested != null) {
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
    if (this.destroyed()) {
      return;
    }
    this.popoverRef.set(
      this.popoverService.open(this.popover(), anchor, { position: TOUR_STOPS[stop].position }),
    );
  }

  /**
   * Shows a coach mark the user asked for from the hub. Unlike a stop of the tour it is not
   * recorded as shown: it opens each time it is asked for.
   */
  private async showRequested(coachMark: PremiumTrialExploreCoachMark): Promise<void> {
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
    this.popoverRef.set(
      this.popoverService.open(this.popover(), anchor, {
        position: TOUR_STOPS[coachMark].position,
      }),
    );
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
    return null;
  }
}
