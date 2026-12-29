import { hasModifierKey } from "@angular/cdk/keycodes";
import {
  ConnectedPosition,
  FlexibleConnectedPositionStrategy,
  Overlay,
  OverlayConfig,
  OverlayRef,
} from "@angular/cdk/overlay";
import { TemplatePortal } from "@angular/cdk/portal";
import {
  Directive,
  ElementRef,
  HostBinding,
  HostListener,
  OnDestroy,
  ViewContainerRef,
  inject,
  input,
  signal,
} from "@angular/core";
import { outputToObservable } from "@angular/core/rxjs-interop";
import { fromEvent, merge, Subscription } from "rxjs";
import { filter, skip, take, takeUntil } from "rxjs/operators";

import { TooltipDirective } from "../tooltip/tooltip.directive";

import { MenuPositionIdentifier, defaultPositions } from "./default-positions";
import { MenuComponent } from "./menu.component";

/** Gap in px between an anchored menu and the anchor's edge it opens beside. */
const ANCHORED_OFFSET_Y = 4;

/** Default preferred width in px of a menu opened from an anchored trigger, unless the trigger is wider. */
const ANCHORED_WIDTH = 300;

/** Page left uncovered below an anchored menu, in px, so there is somewhere to click to dismiss it. */
const ANCHORED_BOTTOM_MARGIN = 64;

/** 16px from every edge; CDK counts overflow from 0 against the narrowed viewport, so start/top cover end/bottom too. */
const viewportMargin = { start: 16, top: 16 };

@Directive({
  selector: "[bitMenuTriggerFor]",
  exportAs: "menuTrigger",
  host: {
    "[attr.role]": "this.role()",
    "[attr.aria-expanded]": "isOpen()",
  },
})
export class MenuTriggerForDirective implements OnDestroy {
  private readonly _isOpen = signal(false);

  /**
   * Whether the menu is currently open.
   *
   * A signal so that consumers styling the trigger off its open state stay in sync: the menu
   * can close from events outside the trigger's view (backdrop click, escape), which would
   * otherwise leave an `OnPush` host unaware that the state changed.
   */
  readonly isOpen = this._isOpen.asReadonly();

  @HostBinding("attr.aria-haspopup") get hasPopup(): "menu" | "dialog" {
    return this.menu()?.ariaRole() || "menu";
  }

  readonly role = input("button");

  readonly menu = input.required<MenuComponent>({ alias: "bitMenuTriggerFor" });

  /** Preferred opening position. CDK falls back through the remaining positions if the preferred one doesn't fit. */
  readonly menuPosition = input<MenuPositionIdentifier>();

  /**
   * Keeps the menu clear of this element (e.g. a whole filter row): it opens below the element's
   * bottom edge, or above its top edge when there is no room below, while staying aligned to the
   * trigger horizontally so it never covers sibling triggers.
   */
  readonly menuAnchor = input<HTMLElement | undefined>();

  /** Preferred width in px of an anchored menu; the trigger's own width wins when it is larger. */
  readonly menuAnchorWidth = input(ANCHORED_WIDTH);

  /**
   * Lets an anchored menu grow past {@link menuAnchorWidth} to fit its content, up to the viewport
   * minus the inset on each side, instead of clipping what doesn't fit. The preferred width becomes
   * a minimum.
   */
  readonly menuAnchorFitContent = input(false);

  /** Minimum distance in px kept between an anchored menu and the viewport edges. */
  readonly menuAnchorInset = input(0);

  private overlayRef: OverlayRef | null = null;

  /**
   * Host tooltip (if any) on the same element. Suppressed while the menu is open so
   * a `bitTooltip` can't pop over the active menu.
   */
  private readonly hostTooltip = inject(TooltipDirective, { self: true, optional: true });

  private get positions(): ConnectedPosition[] {
    const preferred = this.menuPosition();
    if (!preferred) {
      return defaultPositions;
    }
    const match = defaultPositions.find((p) => p.id === preferred);
    return match ? [match, ...defaultPositions.filter((p) => p !== match)] : defaultPositions;
  }

  /**
   * The trigger is the CDK origin, so the offsets are relative to it. The vertical one is measured
   * at open time to land the menu {@link ANCHORED_OFFSET_Y} past the anchor's edge. The horizontal
   * one is resolved here rather than by CDK's push, which measures its right edge without the
   * viewport margin's left half and so keeps twice the margin on that side.
   */
  private anchoredPositions(anchor: HTMLElement, width: number): ConnectedPosition[] {
    const trigger = this.elementRef.nativeElement.getBoundingClientRect();
    const rect = anchor.getBoundingClientRect();
    const margin = this.menuAnchorInset();
    const maxLeft = window.innerWidth - margin - width;
    let left = trigger.left;
    if (left > maxLeft) {
      left = trigger.right - width;
    }
    left = Math.max(margin, Math.min(left, maxLeft));
    const offsetX = left - trigger.left;
    const below = rect.bottom - trigger.bottom + ANCHORED_OFFSET_Y;
    const above = rect.top - trigger.top - ANCHORED_OFFSET_Y;
    return [
      {
        originX: "start",
        originY: "bottom",
        overlayX: "start",
        overlayY: "top",
        offsetX,
        offsetY: below,
      },
      {
        originX: "start",
        originY: "top",
        overlayX: "start",
        overlayY: "bottom",
        offsetX,
        offsetY: above,
      },
    ];
  }

  private anchoredWidth(): number {
    const trigger = this.elementRef.nativeElement.getBoundingClientRect().width;
    return Math.max(
      0,
      Math.min(Math.max(trigger, this.menuAnchorWidth()), this.anchoredMaxWidth()),
    );
  }

  private anchoredMaxWidth(): number {
    return Math.max(0, window.innerWidth - 2 * this.menuAnchorInset());
  }

  private anchoredStrategy: FlexibleConnectedPositionStrategy | null = null;
  private anchoredOpensAbove = false;

  /**
   * Re-places a content-sized anchored menu against the width it actually has, so one that grew
   * still end-aligns or stays inside the inset. Keeps to the side of the anchor it opened on.
   */
  private realignAnchored(anchor: HTMLElement) {
    const overlayRef = this.overlayRef;
    const strategy = this.anchoredStrategy;
    if (!overlayRef || !strategy) {
      return;
    }
    const width = overlayRef.overlayElement.getBoundingClientRect().width;
    const [below, above] = this.anchoredPositions(anchor, width);
    strategy.withPositions([this.anchoredOpensAbove ? above : below]);
  }

  private get defaultMenuConfig(): OverlayConfig {
    const anchor = this.menuAnchor();
    if (anchor) {
      const width = this.anchoredWidth();
      return {
        panelClass: ["bit-menu-panel", "[&>*]:tw-w-full"],
        hasBackdrop: true,
        backdropClass: ["tw-bg-black/15", "bit-menu-panel-backdrop"],
        scrollStrategy: this.overlay.scrollStrategies.reposition(),
        ...(this.menuAnchorFitContent()
          ? { minWidth: width, maxWidth: this.anchoredMaxWidth() }
          : { width }),
        positionStrategy: this.overlay
          .position()
          .flexibleConnectedTo(this.elementRef)
          .withPositions(this.anchoredPositions(anchor, width))
          .withFlexibleDimensions(false)
          .withPush(true),
      };
    }
    return {
      panelClass: "bit-menu-panel",
      hasBackdrop: true,
      backdropClass: ["cdk-overlay-transparent-backdrop", "bit-menu-panel-backdrop"],
      scrollStrategy: this.overlay.scrollStrategies.reposition(),
      positionStrategy: this.overlay
        .position()
        .flexibleConnectedTo(this.elementRef)
        .withPositions(this.positions)
        .withLockedPosition(true)
        .withFlexibleDimensions(false)
        .withPush(true)
        .withViewportMargin(viewportMargin),
    };
  }
  private resizeSub: Subscription | null = null;
  private closedEventsSub: Subscription | null = null;
  private keyDownEventsSub: Subscription | null = null;
  private menuCloseListenerSub: Subscription | null = null;
  private resizeObserver: ResizeObserver | null = null;

  constructor(
    private elementRef: ElementRef<HTMLElement>,
    private viewContainerRef: ViewContainerRef,
    private overlay: Overlay,
  ) {}

  @HostListener("click") toggleMenu() {
    this.isOpen() ? this.destroyMenu() : this.openMenu();
  }

  /**
   * Toggles the menu on right click event.
   * If the menu is already open, it updates the menu position.
   * @param event The MouseEvent from the right-click interaction
   */
  toggleMenuOnRightClick(event: MouseEvent) {
    event.preventDefault(); // Prevent default context menu
    this.isOpen() ? this.updateMenuPosition(event) : this.openMenu(event);
  }

  ngOnDestroy() {
    this.disposeAll();
  }

  private openMenu(event?: MouseEvent) {
    const menu = this.menu();
    if (menu == null) {
      throw new Error("Cannot find bit-menu element");
    }

    this._isOpen.set(true);
    this.hostTooltip?.suppressed.set(true);

    const baseConfig = this.defaultMenuConfig;
    // For a zero-size point anchor (right-click), originX/originY collapse onto the
    // click coordinate — only overlayX/overlayY drive placement, so the same positions
    // we use for element anchors work here too.
    const positionStrategy = event
      ? this.overlay
          .position()
          .flexibleConnectedTo({ x: event.clientX, y: event.clientY })
          .withPositions(this.positions)
          .withLockedPosition(false)
          .withFlexibleDimensions(false)
          .withPush(true)
          .withViewportMargin(viewportMargin)
      : baseConfig.positionStrategy;

    const config = { ...baseConfig, positionStrategy, hasBackdrop: !event };

    this.overlayRef = this.overlay.create(config);

    // A locked position also freezes its push, so pin the first placement instead: the menu
    // still can't flip, but re-pushes on-screen as its content resizes it.
    if (positionStrategy instanceof FlexibleConnectedPositionStrategy) {
      positionStrategy.positionChanges.pipe(take(1)).subscribe(({ connectionPair }) => {
        this.anchoredOpensAbove = connectionPair.overlayY === "bottom";
        positionStrategy.withPositions([connectionPair]).withLockedPosition(false);
      });
    }
    const anchor = this.menuAnchor();
    const fitsContent = !event && !!anchor && this.menuAnchorFitContent();
    this.anchoredStrategy =
      fitsContent && positionStrategy instanceof FlexibleConnectedPositionStrategy
        ? positionStrategy
        : null;

    const templatePortal = new TemplatePortal(menu.templateRef(), this.viewContainerRef);
    this.overlayRef.attach(templatePortal);
    if (!event) {
      this.limitHeightToViewport();
    }

    this.resizeObserver = new ResizeObserver(() => {
      if (anchor && fitsContent) {
        this.realignAnchored(anchor);
      }
      this.overlayRef?.updatePosition();
    });
    this.resizeObserver.observe(this.overlayRef.overlayElement);

    // Context menus are opened with a MouseEvent
    const isContextMenu = !!event;
    this.setupClosingActions(isContextMenu);
    this.setupMenuCloseListener();

    const menuKeyManager = menu.keyManager();
    if (menuKeyManager) {
      menuKeyManager.setFirstItemActive();
      this.keyDownEventsSub = this.overlayRef
        .keydownEvents()
        .subscribe((event: KeyboardEvent) => menuKeyManager.onKeydown(event));
    }
  }

  // Published as a CSS variable so the menu body can shrink and leave ANCHORED_BOTTOM_MARGIN uncovered.
  private limitHeightToViewport() {
    const anchor = this.menuAnchor();
    const overlayRef = this.overlayRef;
    if (!anchor || !overlayRef) {
      return;
    }
    const apply = () => {
      const rect = anchor.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - ANCHORED_OFFSET_Y - ANCHORED_BOTTOM_MARGIN;
      const above = rect.top - ANCHORED_OFFSET_Y - ANCHORED_BOTTOM_MARGIN;
      const available = Math.max(below, above);
      overlayRef.overlayElement.style.setProperty(
        "--bit-menu-available-height",
        `${Math.max(0, available)}px`,
      );
    };
    apply();
    this.resizeSub = fromEvent(window, "resize").subscribe(apply);
  }

  /**
   * Updates the position of the menu overlay based on the mouse event coordinates.
   * This is typically called when the menu is already open and the user right-clicks again,
   * allowing the menu to reposition itself to the new cursor location.
   * @param event The MouseEvent containing the new clientX and clientY coordinates
   */
  private updateMenuPosition(event: MouseEvent) {
    if (this.overlayRef == null) {
      return;
    }

    const positionStrategy = this.overlay
      .position()
      .flexibleConnectedTo({ x: event.clientX, y: event.clientY })
      .withPositions(this.positions);

    this.overlayRef.updatePositionStrategy(positionStrategy);
  }

  private destroyMenu() {
    if (this.overlayRef == null || !this.isOpen()) {
      return;
    }

    this._isOpen.set(false);
    this.hostTooltip?.suppressed.set(false);
    this.disposeAll();
    this.menu().closed.emit();
  }

  private setupClosingActions(isContextMenu: boolean) {
    if (!this.overlayRef) {
      return;
    }

    const keyEvents = this.overlayRef.keydownEvents().pipe(
      filter((event: KeyboardEvent) => {
        const keys = this.menu().ariaRole() === "menu" ? ["Escape", "Tab"] : ["Escape"];
        return keys.includes(event.key);
      }),
    );
    const menuClosed = outputToObservable(this.menu().closed);
    const detachments = this.overlayRef.detachments();

    const closeEvents = isContextMenu
      ? merge(detachments, keyEvents, menuClosed)
      : merge(detachments, keyEvents, this.overlayRef.backdropClick(), menuClosed);

    this.closedEventsSub = closeEvents
      .pipe(takeUntil(this.overlayRef.detachments()))
      .subscribe((event) => {
        // Closing the menu is handled in this.destroyMenu, so we want to prevent the escape key
        // from doing its normal default action, which would otherwise cause a parent component
        // (like a dialog) or extension window to close
        if (event instanceof KeyboardEvent && event.key === "Escape" && !hasModifierKey(event)) {
          event.preventDefault();
        }

        // Move focus to the menu trigger, since any active menu items are about to be destroyed
        this.elementRef.nativeElement.focus();

        this.destroyMenu();
      });
  }

  /**
   * Sets up a listener for clicks outside the menu overlay.
   * We skip(1) because the initial right-click event that opens the menu is also
   * considered an outside click event, which would immediately close the menu
   */
  private setupMenuCloseListener() {
    if (!this.overlayRef) {
      return;
    }

    this.menuCloseListenerSub = this.overlayRef
      .outsidePointerEvents()
      .pipe(skip(1), takeUntil(this.overlayRef.detachments()))
      .subscribe((_) => {
        this.destroyMenu();
      });
  }

  private disposeAll() {
    this.closedEventsSub?.unsubscribe();
    this.keyDownEventsSub?.unsubscribe();
    this.menuCloseListenerSub?.unsubscribe();
    this.resizeSub?.unsubscribe();
    this.resizeObserver?.disconnect();
    this.overlayRef?.dispose();
  }
}
