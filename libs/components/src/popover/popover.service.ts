import { hasModifierKey } from "@angular/cdk/keycodes";
import {
  ConnectedPosition,
  FlexibleConnectedPositionStrategy,
  Overlay,
  OverlayConfig,
  OverlayRef,
} from "@angular/cdk/overlay";
import { TemplatePortal } from "@angular/cdk/portal";
import { ViewportRuler } from "@angular/cdk/scrolling";
import {
  DestroyRef,
  ElementRef,
  Injectable,
  Injector,
  Signal,
  ViewContainerRef,
  computed,
  effect,
  inject,
  isSignal,
  signal,
  untracked,
} from "@angular/core";
import { outputToObservable } from "@angular/core/rxjs-interop";
import { Observable, Subscription, filter, mergeWith } from "rxjs";

import { PositionIdentifier, defaultPositions } from "./default-positions";
import { PopoverPanelComponent } from "./popover-panel.component";
import { PopoverRef } from "./popover-ref";
import type { PopoverComponent } from "./popover.component";
import { SpotlightService } from "./spotlight.service";

/** The gap a pushed popover keeps from the edges of the viewport. */
const VIEWPORT_MARGIN_PX = 8;

type PopoverAnchorElement = HTMLElement | ElementRef<HTMLElement> | null | undefined;

/** An element, or a signal of one such as a public `viewChild`. `undefined` while not rendered. */
export type PopoverAnchorRef = PopoverAnchorElement | Signal<PopoverAnchorElement>;

export interface PopoverOptions {
  /** Preferred position, e.g. "below-center". */
  position?: PositionIdentifier;
  /** Dim everything except the anchor. Defaults to false. */
  spotlight?: boolean;
  /** Whether clicking the backdrop closes the popover. Defaults to true. */
  closeOnBackdropClick?: boolean;
  /** Where the content renders in the component tree. Defaults to the popover's own location. */
  viewContainerRef?: ViewContainerRef;
}

/** Reads an anchor ref, tracking it when it's a signal. */
function resolveAnchor(anchor: PopoverAnchorRef): HTMLElement | undefined {
  const value = isSignal(anchor) ? anchor() : anchor;
  return (value instanceof ElementRef ? value.nativeElement : value) ?? undefined;
}

/** Finite animations running on the element or its ancestors, e.g. a dialog sliding in. */
function runningAnimations(element: HTMLElement): Animation[] {
  // `getAnimations` is missing in jsdom
  return (document.getAnimations?.() ?? []).filter((animation) => {
    const effect = animation.effect as KeyframeEffect | null;
    return effect?.target?.contains(element) && effect.getComputedTiming().endTime !== Infinity;
  });
}

/** Points the arrow at the anchor's centre. */
function pointArrowAt(pane: HTMLElement, anchor: HTMLElement, { originX }: ConnectedPosition) {
  const panel = pane.getBoundingClientRect();
  const target = anchor.getBoundingClientRect();
  // Beside the anchor a position connects to its start or end; above or below, to its centre
  const offset =
    originX !== "center"
      ? target.top + target.height / 2 - panel.top
      : target.left + target.width / 2 - panel.left;
  pane.style.setProperty("--bit-popover-arrow-offset", `${offset}px`);
}

/**
 * The CDK pushes before adding the offset, so a pushed start/end panel can overhang; returns its
 * side's centre position.
 */
function replacementForOverhang(
  pane: HTMLElement,
  position: ConnectedPosition,
): ConnectedPosition | undefined {
  const panel = pane.getBoundingClientRect();
  const { clientWidth, clientHeight } = pane.ownerDocument.documentElement;
  const overhangs =
    panel.left < 0 || panel.top < 0 || panel.right > clientWidth || panel.bottom > clientHeight;
  const replacement = overhangs
    ? defaultPositions.find(
        (candidate) =>
          candidate.panelClass === position.panelClass && candidate.id.endsWith("-center"),
      )
    : undefined;
  // A centred panel too big to fit stays put, so this doesn't re-pin forever
  return replacement === position ? undefined : replacement;
}

/**
 * Opens popovers from code. The popover waits for its anchor to render and finish animating in,
 * hides while the anchor is gone, and reattaches when it returns.
 *
 * @example
 * ```ts
 * private readonly toolbar = viewChild.required(BitTableToolbarComponent);
 * private readonly filtersPopover = viewChild.required<PopoverComponent>("filtersPopover");
 *
 * const ref = this.popoverService.open(this.filtersPopover(), this.toolbar().filterButton, {
 *   spotlight: true,
 * });
 * ```
 */
@Injectable({ providedIn: "root" })
export class PopoverService {
  private readonly overlay = inject(Overlay);
  private readonly injector = inject(Injector);
  private readonly spotlightService = inject(SpotlightService);
  private readonly viewportRuler = inject(ViewportRuler);

  open(
    popover: PopoverComponent | PopoverPanelComponent,
    anchor: PopoverAnchorRef,
    options: PopoverOptions = {},
  ): PopoverRef {
    // Callable from an effect, which can't create effects of its own
    return untracked(() => this.create(popover, anchor, options));
  }

  private overlayConfig(
    origin: HTMLElement,
    { position, spotlight = false }: PopoverOptions,
  ): OverlayConfig & { positionStrategy: FlexibleConnectedPositionStrategy } {
    const preferred = defaultPositions.find((candidate) => candidate.id === position);
    return {
      hasBackdrop: !spotlight, // Spotlight manages its own backdrop
      backdropClass: "cdk-overlay-transparent-backdrop",
      scrollStrategy: this.overlay.scrollStrategies.reposition(),
      positionStrategy: this.overlay
        .position()
        .flexibleConnectedTo(origin)
        .withPositions(preferred ? [preferred, ...defaultPositions] : defaultPositions)
        .withLockedPosition(true)
        .withFlexibleDimensions(false)
        .withPush(true)
        // Start and top only: the CDK also counts them against the end and bottom edges
        .withViewportMargin({ start: VIEWPORT_MARGIN_PX, top: VIEWPORT_MARGIN_PX }),
    };
  }

  private create(
    popover: PopoverComponent | PopoverPanelComponent,
    anchor: PopoverAnchorRef,
    options: PopoverOptions,
  ): PopoverRef {
    const { spotlight = false, closeOnBackdropClick = true } = options;
    const viewContainerRef = options.viewContainerRef ?? popover.viewContainerRef;

    let overlayRef: OverlayRef | null = null;
    let closeEvents: Subscription | null = null;
    let spotlightMoves: Subscription | null = null;
    let arrowMoves: Subscription | null = null;
    let attachedTo: HTMLElement | undefined;

    const ref = new PopoverRef(() => {
      settleEffect.destroy();
      attachEffect.destroy();
      stopOnDestroy();
      detach();
    });

    const target = computed(() => resolveAnchor(anchor));
    /** `target` once it has finished animating into place. */
    const settled = signal<HTMLElement | undefined>(undefined);

    const attach = (element: HTMLElement) => {
      // Create the spotlight border overlay first so the popover overlay sits above it in DOM order
      if (spotlight) {
        this.spotlightService.register(ref);
        this.spotlightService.showSpotlight(element);
      }
      attachedTo = element;
      const origin = (spotlight ? this.spotlightService.overlayElement : null) ?? element;
      const config = this.overlayConfig(origin, options);
      const created = this.overlay.create(config);
      overlayRef = created;
      created.attach(new TemplatePortal(popover.templateRef(), viewContainerRef));
      const { positionStrategy } = config;
      let placed: ConnectedPosition | undefined;
      const pointArrow = () => placed && pointArrowAt(created.overlayElement, origin, placed);
      arrowMoves = positionStrategy.positionChanges.subscribe(({ connectionPair }) => {
        const repinned = replacementForOverhang(created.overlayElement, connectionPair);
        if (repinned) {
          // Deferred: the CDK records its position after emitting. Unlocked once: a locked
          // position reuses the old push.
          queueMicrotask(() => {
            positionStrategy.withPositions([repinned]).withLockedPosition(false);
            created.updatePosition();
            positionStrategy.withLockedPosition(true);
          });
          return;
        }
        placed = connectionPair;
        pointArrow();
      });
      // A resize can push the panel without changing its position. Subscribed after `attach`, so
      // the overlay repositions first.
      arrowMoves.add(this.viewportRuler.change().subscribe(pointArrow));
      if (spotlight) {
        spotlightMoves = this.spotlightService.moved$.subscribe(() => {
          created.updatePosition();
          pointArrow();
        });
      }
      closeEvents = this.closeEvents(
        overlayRef,
        popover,
        spotlight,
        closeOnBackdropClick,
      ).subscribe((event) => {
        // Keeps Escape from also closing a parent, like a dialog or the extension window
        if (event instanceof KeyboardEvent && event.key === "Escape" && !hasModifierKey(event)) {
          event.preventDefault();
        }
        ref.close();
      });
    };

    const detach = () => {
      if (!overlayRef) {
        return;
      }
      // Unsubscribe first, so the detachment doesn't read as a close
      closeEvents?.unsubscribe();
      closeEvents = null;
      spotlightMoves?.unsubscribe();
      spotlightMoves = null;
      arrowMoves?.unsubscribe();
      arrowMoves = null;
      overlayRef.dispose();
      overlayRef = null;
      attachedTo = undefined;
      if (spotlight) {
        this.spotlightService.unregister(ref);
        this.spotlightService.hideSpotlight();
      }
    };

    // Measuring an anchor mid-animation would pin the popover to where it started
    const settleEffect = effect(
      () => {
        const element = target();
        const running = element ? runningAnimations(element) : [];
        if (!running.length) {
          settled.set(element);
          return;
        }
        settled.set(undefined);
        void Promise.allSettled(running.map((animation) => animation.finished)).then(() => {
          if (target() === element) {
            settled.set(element);
          }
        });
      },
      { injector: this.injector },
    );

    // Losing the anchor detaches without closing, so the popover returns with it
    const attachEffect = effect(
      () => {
        const element = settled();
        untracked(() => {
          if (element === attachedTo) {
            return;
          }
          detach();
          if (element) {
            attach(element);
          }
        });
      },
      { injector: this.injector },
    );

    const stopOnDestroy = viewContainerRef.injector.get(DestroyRef).onDestroy(() => ref.close());

    return ref;
  }

  private closeEvents(
    overlayRef: OverlayRef,
    popover: PopoverComponent | PopoverPanelComponent,
    spotlight: boolean,
    closeOnBackdropClick: boolean,
  ): Observable<unknown> {
    const escKey = overlayRef
      .keydownEvents()
      .pipe(filter((event) => event.key === "Escape" && !spotlight));
    const backdrop = overlayRef
      .backdropClick()
      .pipe(filter(() => !spotlight && closeOnBackdropClick));
    const popoverClosed = outputToObservable(popover.closed);

    return overlayRef.detachments().pipe(mergeWith(escKey, backdrop, popoverClosed));
  }
}
