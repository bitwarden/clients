import { ChangeDetectionStrategy, Component, input } from "@angular/core";

import { Fingerprint } from "@bitwarden/sdk-internal";

import { SharedModule } from "../../shared/shared.module";

@Component({
  selector: "app-account-fingerprint",
  templateUrl: "account-fingerprint.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SharedModule],
})
export class AccountFingerprintComponent {
  readonly fingerprint = input.required<Fingerprint>();
  readonly fingerprintLabel = input.required<string>();
}
