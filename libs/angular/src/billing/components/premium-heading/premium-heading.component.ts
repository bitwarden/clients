import { ChangeDetectionStrategy, Component } from "@angular/core";

import { IconTileComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

@Component({
  selector: "app-premium-heading",
  template: `
    <div class="tw-flex tw-items-center tw-gap-3">
      <bit-icon-tile icon="bwi-premium" variant="teal" size="sm" />
      <span class="tw-text-lg tw-font-medium">{{ "premium" | i18n }}</span>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconTileComponent, I18nPipe],
})
export class PremiumHeadingComponent {}
