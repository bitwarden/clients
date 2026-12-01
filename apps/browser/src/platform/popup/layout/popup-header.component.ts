import { NgTemplateOutlet } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  booleanAttribute,
  computed,
  effect,
  inject,
  input,
  viewChild,
} from "@angular/core";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { BitwardenLogo, BitwardenLogoBeta } from "@bitwarden/assets/svg";
import { flagEnabled } from "@bitwarden/common/platform/misc/flags";
import {
  AsyncActionsModule,
  ButtonType,
  CollapseRegion,
  FunctionReturningAwaitable,
  IconButtonModule,
  ScrollCollapseService,
  ScrollLayoutService,
  settledHeight,
  SvgModule,
  TypographyModule,
} from "@bitwarden/components";

import { PopupRouterCacheService } from "../view-cache/popup-router-cache.service";

@Component({
  selector: "popup-header",
  templateUrl: "popup-header.component.html",
  imports: [
    NgTemplateOutlet,
    TypographyModule,
    IconButtonModule,
    JslibModule,
    AsyncActionsModule,
    SvgModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PopupHeaderComponent {
  private readonly popupRouterCacheService = inject(PopupRouterCacheService);
  private readonly scrollCollapse = inject(ScrollCollapseService);
  private readonly scrollLayout = inject(ScrollLayoutService);

  protected readonly logo = flagEnabled("prereleaseBuild") ? BitwardenLogoBeta : BitwardenLogo;

  /**
   * Background treatment of the page title bar.
   *
   * - `"default"` sits on an opaque background with a bottom border
   * - `"alt"` is transparent and borderless, for pages that paint their own background
   */
  readonly background = input<"default" | "alt">("default");

  /** Display the back button, which uses Location.back() to go back one page in history */
  readonly showBackButton = input(false, { transform: booleanAttribute });

  /**
   * Hide the page title bar for pages that title themselves in their own content. The back button
   * moves into the app bar.
   */
  readonly hideTitleBar = input(false, { transform: booleanAttribute });

  /** Title string that will be inserted as an h1 */
  readonly pageTitle = input.required<string>();

  /**
   * Async action that occurs when clicking the back button
   *
   * If unset, will call `location.back()`
   **/
  readonly backAction = input<FunctionReturningAwaitable>(async () => {
    return this.popupRouterCacheService.back();
  });

  private readonly titleBar = viewChild<ElementRef<HTMLElement>>("titleBar");

  /**
   * The bar's collapsible height, which gates every region's collapse on this page. Settled
   * rather than live, since the height moves with compact mode and with a title that wraps.
   */
  private readonly height = settledHeight(
    this.titleBar,
    computed(() => !this.titleBarHidden()),
  );

  /**
   * No `seam`: the bar's bottom border is its structural edge rather than a scroll affordance, so
   * it draws unconditionally and the page's seam belongs to a region below.
   */
  private readonly region: CollapseRegion = { height: this.height };

  constructor() {
    // Counted only while the bar can actually collapse, so it doesn't inflate the collapsible
    // height for the regions that can.
    effect((onCleanup) => {
      if (this.hideTitleBar()) {
        return;
      }

      this.scrollCollapse.register(this.region);
      onCleanup(() => this.scrollCollapse.unregister(this.region));
    });
  }

  /**
   * The popup viewport is short, so the title bar gets out of the way while the user reads down the
   * page. The app bar stays pinned.
   *
   * Shared via `ScrollCollapseService` so every region collapsing on this page makes one decision;
   * each collapse gives its height back to the scroller, so per-region signals would fight.
   */
  private readonly scrollDirection = this.scrollCollapse.direction;

  /** The title bar is gone for the life of the page, so the back button moves to the app bar. */
  protected readonly titleBarSuppressed = this.hideTitleBar;

  /** The app bar sits on the nav background, which only `side-nav` is legible against. */
  protected readonly backButtonType = computed<ButtonType>(() =>
    this.titleBarSuppressed() ? "side-nav" : "primaryGhost",
  );

  protected readonly titleBarHidden = computed(
    () =>
      !this.hideTitleBar() &&
      // A restored scroll position reports `"down"` through the service.
      this.scrollDirection() === "down",
  );

  /**
   * The bar's own account of where it is, published on `data-state` so anything watching the bar
   * reads the state rather than inferring it from the classes that happen to implement it.
   */
  protected readonly titleBarState = computed(() => {
    if (this.titleBarSuppressed()) {
      return "suppressed";
    }

    return this.titleBarHidden() ? "collapsed" : "expanded";
  });

  protected readonly titleBarClasses = computed(() => {
    // `display: none` rather than an `@if`: destroying the bar would take the `end` slot's
    // projected content with it, since the same `ng-content` serves both bars.
    if (this.titleBarSuppressed()) {
      return "tw-hidden";
    }

    // The bar is a single-row grid, collapsed by animating that row between `1fr` and `0fr`. There
    // is no height ceiling to guess: the expanded bar is whatever height its content needs.
    const classes = [
      "tw-grid",
      "tw-overflow-hidden",
      "tw-border-0",
      "tw-border-b",
      "tw-border-solid",
    ];

    // A restore re-establishes a state the page held, so the bar arrives collapsed.
    if (!this.scrollLayout.restoredScrolled()) {
      classes.push(
        "motion-safe:tw-transition-[grid-template-rows,padding]",
        "tw-duration-200",
        "tw-ease-out",
      );
    }

    // The transparent bar keeps the border box so both treatments collapse to the same height.
    classes.push(
      ...(this.background() === "alt"
        ? ["tw-bg-transparent", "tw-border-transparent"]
        : ["tw-bg-bg-tertiary", "tw-border-border-base"]),
    );

    /** The back button's own padding stands in for the title bar's start padding. */
    if (this.showBackButton()) {
      classes.push("tw-ps-1", "bit-compact:tw-ps-0");
    }

    if (this.titleBarHidden()) {
      // The block padding collapses alongside the row so visible motion starts on the first frame.
      // `focus-within` keeps the collapsed bar reachable, and visible, by Shift+Tab — its extra
      // pseudo-class outweighs the collapsed values, so no `!` is needed.
      classes.push(
        "tw-grid-rows-[0fr]",
        "tw-px-3",
        "bit-compact:tw-px-2",
        "tw-py-0",
        "focus-within:tw-grid-rows-[1fr]",
        "focus-within:tw-py-3",
        "bit-compact:focus-within:tw-py-2",
      );
    } else {
      classes.push("tw-grid-rows-[1fr]", "tw-p-3", "bit-compact:tw-p-2");
    }

    return classes.join(" ");
  });
}
