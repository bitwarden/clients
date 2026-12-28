import { DestroyRef, Directive, ElementRef, afterNextRender, inject } from "@angular/core";

/**
 * Marks a scroll container `data-compact` while its content is taller than the room it has, so a
 * stylesheet can drop optional decoration (an illustration, say) instead of leaving the last
 * control half-visible below the fold with nothing to say it scrolls.
 *
 * Measured with the marker removed, so the decision is always made against the full content and
 * the marker comes off again as soon as the room returns. Only the container is observed: the
 * marker changes the content's height, never the container's, so it can't retrigger itself.
 */
@Directive({
  selector: "[bitCompactWhenClipped]",
})
export class CompactWhenClippedDirective {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    afterNextRender(() => {
      const el = this.el.nativeElement;
      const update = () => {
        el.removeAttribute("data-compact");
        if (el.scrollHeight > el.clientHeight) {
          el.setAttribute("data-compact", "");
        }
      };
      update();

      // Absent under jsdom: the first measurement still applies.
      if (typeof ResizeObserver === "undefined") {
        return;
      }
      const observer = new ResizeObserver(update);
      observer.observe(el);
      this.destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}
