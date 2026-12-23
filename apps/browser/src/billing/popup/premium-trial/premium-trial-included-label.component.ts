import { ChangeDetectionStrategy, Component } from "@angular/core";

import { TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { injectPremiumTrialActive } from "./premium-trial-active";

/**
 * "Included in your trial", for the end of a premium feature page's title bar.
 * Renders nothing, and takes no space, outside an active reverse Premium trial.
 */
@Component({
  selector: "app-premium-trial-included-label",
  host: { "[class.tw-hidden]": "!active()" },
  template: `
    @if (active()) {
      <span
        bitTypography="helper"
        class="tw-text-fg-body"
        data-testid="premium-trial-included-label"
      >
        {{ "premiumTrialIncluded" | i18n }}
      </span>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, TypographyModule],
})
export class PremiumTrialIncludedLabelComponent {
  protected readonly active = injectPremiumTrialActive();
}
