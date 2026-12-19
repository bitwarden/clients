import { DestroyRef, Directive, ElementRef, inject, NgZone } from "@angular/core";

type DodgeState = "shown" | "bar" | "open";

const NEAR_PX = 12;
const BAR_REACH_PX = 8;

/**
 * Keeps the toasts out of the user's way. When the pointer comes near, they glide up into a thin
 * bar at the top of the popup that still shows the time left. Pointing at the bar opens them
 * there, under the pointer, which pauses them; moving off them or out of the popup shrinks them
 * back into the bar. A new toast shows in full. The styles live in `popup.scss`.
 */
@Directive({
  selector: "[popupToastDodge]",
})
export class PopupToastDodgeDirective {
  constructor() {
    const host: HTMLElement = inject(ElementRef).nativeElement;
    const pane = () => host.querySelector<HTMLElement>(".toast-container");

    let state: DodgeState = "shown";
    const setState = (next: DodgeState) => {
      state = next;
      host.setAttribute("data-toast-dodge", next);
    };

    const onPointerMove = ({ clientY: y }: PointerEvent) => {
      const toasts = pane();
      if (!toasts?.childElementCount) {
        return;
      }
      // Layout offsets ignore the transform, so these are the toasts' resting spot and size.
      const top = toasts.offsetTop;
      const height = toasts.offsetHeight;
      if (state === "shown" && y > top - NEAR_PX && y < top + height + NEAR_PX) {
        setState("bar");
      } else if (state === "bar" && y < BAR_REACH_PX) {
        setState("open");
      } else if (state === "open" && y > height) {
        setState("bar");
      }
    };

    const onPointerLeave = () => {
      if (state === "open") {
        setState("bar");
      }
    };

    let count = 0;
    const observer = new MutationObserver(() => {
      const next = pane()?.childElementCount ?? 0;
      if (next === 0 || next > count) {
        setState("shown");
      }
      count = next;
    });

    inject(NgZone).runOutsideAngular(() => {
      document.addEventListener("pointermove", onPointerMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onPointerLeave);
      observer.observe(host, { childList: true, subtree: true });
    });
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener("pointerleave", onPointerLeave);
      observer.disconnect();
    });
  }
}
