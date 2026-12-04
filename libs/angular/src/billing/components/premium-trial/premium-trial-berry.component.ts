import { ChangeDetectionStrategy, Component } from "@angular/core";

/**
 * The teal dot that draws a user in a reverse Premium trial to something worth selecting: 8px of
 * bright teal with a 2px outline, 12px overall. A halo pulses out of it three times and stops.
 * With reduced motion there is no pulse, only the dot.
 *
 * Place it inside a `tw-relative` wrapper around the element it sits on; it pins itself to the
 * wrapper's top right corner. It is decorative, so it is hidden from screen readers.
 *
 * `bit-berry` is not used: its teal variant is a darker teal, and it has no outline or pulse. The
 * design proposes a `border-accent-primary-stronger` token (teal 900) for the outline, which the
 * theme does not have, so the outline uses `border-accent-primary`.
 */
@Component({
  selector: "app-premium-trial-berry",
  template: `
    <!-- The halo. It is styled by position, as component styles may not add class names. -->
    <span class="tw-absolute tw-inset-0 tw-rounded-full tw-bg-bg-accent-primary"></span>
    <span
      class="tw-relative tw-box-border tw-block tw-size-3 tw-rounded-full tw-border-2 tw-border-solid tw-border-border-accent-primary tw-bg-bg-accent-primary"
    ></span>
  `,
  styles: `
    @keyframes premium-trial-berry-pulse {
      from {
        opacity: 0.7;
        transform: scale(1);
      }
      to {
        opacity: 0;
        transform: scale(2);
      }
    }

    /* Invisible at rest, so nothing is left behind after the third pulse. */
    :host > span:first-child {
      opacity: 0;
      animation: premium-trial-berry-pulse 1.5s ease-out 3;
    }

    @media (prefers-reduced-motion: reduce) {
      :host > span:first-child {
        animation: none;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: "tw-pointer-events-none tw-absolute -tw-right-1 -tw-top-1 tw-block tw-size-3",
    "aria-hidden": "true",
    "data-testid": "premium-trial-berry",
  },
})
export class PremiumTrialBerryComponent {}
