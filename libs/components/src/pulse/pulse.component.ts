import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";

export type PulseColor = "accentPrimary" | "brand";

/**
 * Draws attention to the element it wraps, such as an icon, with a halo that pulses three times
 * on render. The halo sits behind the wrapped element and is hidden when reduced motion is
 * preferred.
 *
 * @internal
 */
@Component({
  selector: "bit-pulse",
  template: `<ng-content />`,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    @keyframes ping {
      from {
        opacity: 1;
        transform: scale(1);
      }
      to {
        opacity: 0;
        transform: scale(1.5);
      }
    }
    @media (prefers-reduced-motion: no-preference) {
      :host::before {
        animation: ping 1.5s cubic-bezier(0, 0, 0.2, 1) 3;
      }
    }
  `,
  host: {
    // The halo starts 2px out so it clears the premium berry's ring instead of hiding behind it.
    class:
      "tw-relative tw-isolate tw-inline-flex tw-align-middle before:tw-absolute before:-tw-inset-0.5 before:-tw-z-10 before:tw-rounded-full before:tw-opacity-0",
    "[class]": "colorClass()",
  },
})
export class PulseComponent {
  /**
   * The color of the halo
   */
  readonly color = input<PulseColor>("accentPrimary");

  protected readonly colorClass = computed(() => {
    const colorClasses: Record<PulseColor, string> = {
      accentPrimary: "before:tw-bg-bg-accent-primary",
      brand: "before:tw-bg-bg-brand",
    };
    return colorClasses[this.color()];
  });
}
