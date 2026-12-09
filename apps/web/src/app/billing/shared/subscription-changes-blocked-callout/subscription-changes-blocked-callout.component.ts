import { ChangeDetectionStrategy, Component } from "@angular/core";

import { ButtonModule, CalloutComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/**
 * Warns that the organization's subscription can't be changed self-serve because an update has
 * already been scheduled, and links to support.
 */
@Component({
  selector: "app-subscription-changes-blocked-callout",
  templateUrl: "./subscription-changes-blocked-callout.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, CalloutComponent, I18nPipe],
})
export class SubscriptionChangesBlockedCalloutComponent {}
