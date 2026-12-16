import { booleanAttribute, ChangeDetectionStrategy, Component, input } from "@angular/core";

import { IconModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { injectPremiumTrialActive } from "./premium-trial-active";

/**
 * A small teal tile with a diamond, set after the name of a premium feature to show a user in an
 * active reverse Premium trial that the feature is included in their trial. Renders nothing, and
 * takes no space, for anyone else.
 *
 * It is not the premium badge: that badge offers an upgrade and stays hidden during a trial. This
 * tile only marks a feature, so it is not interactive.
 *
 * It is drawn in the trial chip's colors rather than as a `bit-icon-tile`, whose teal is the
 * decorative teal and is set inline, so it cannot take the accent tokens the design uses.
 *
 * Screen readers announce it as "Included in your trial". Set `decorative` where that text is
 * already shown beside it, so it is not announced twice.
 */
@Component({
  selector: "app-premium-trial-feature-tile",
  // With nothing to show, the tile must take no space: an empty element in a flex row still takes
  // the row's gap.
  host: {
    class: "tw-align-middle",
    "[class.tw-inline-flex]": "active()",
    "[class.tw-hidden]": "!active()",
  },
  template: `
    @if (active()) {
      <span
        class="tw-inline-flex tw-size-4 tw-shrink-0 tw-items-center tw-justify-center tw-rounded tw-border tw-border-solid tw-border-border-accent-primary-soft tw-bg-bg-accent-primary-soft tw-text-fg-accent-primary-strong"
        data-testid="premium-trial-feature-tile"
        [attr.role]="decorative() ? null : 'img'"
        [attr.aria-label]="decorative() ? null : ('premiumTrialIncluded' | i18n)"
        [attr.aria-hidden]="decorative() ? 'true' : null"
      >
        <bit-icon name="bwi-premium" class="tw-text-xxs tw-leading-none"></bit-icon>
      </span>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, IconModule],
})
export class PremiumTrialFeatureTileComponent {
  /** Hide the tile from screen readers, where "Included in your trial" is shown beside it. */
  readonly decorative = input(false, { transform: booleanAttribute });

  protected readonly active = injectPremiumTrialActive();
}
