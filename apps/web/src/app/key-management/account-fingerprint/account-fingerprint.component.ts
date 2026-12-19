import { ChangeDetectionStrategy, Component, input, OnInit, signal } from "@angular/core";

import { SdkLoadService } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { PureCrypto } from "@bitwarden/sdk-internal";

import { SharedModule } from "../../shared/shared.module";

@Component({
  selector: "app-account-fingerprint",
  templateUrl: "account-fingerprint.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SharedModule],
})
export class AccountFingerprintComponent implements OnInit {
  readonly fingerprintMaterial = input.required<string>();
  readonly publicKeyBuffer = input.required<Uint8Array>();
  readonly fingerprintLabel = input.required<string>();

  protected readonly fingerprint = signal<string | undefined>(undefined);

  async ngOnInit() {
    // TODO - In the future, remove this code and use the fingerprint pipe once merged
    await SdkLoadService.Ready;
    this.fingerprint.set(
      PureCrypto.calculate_fingerprint(this.fingerprintMaterial(), this.publicKeyBuffer()),
    );
  }
}
