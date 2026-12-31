import { Component, Inject, OnInit } from "@angular/core";
import { FormControl, FormGroup } from "@angular/forms";

import { SecretExpirationStatus, SecretService } from "@bitwarden/bit-sm";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { DIALOG_DATA } from "@bitwarden/components";

export interface SecretViewDialogParams {
  organizationId: string;
  secretId: string;
}

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  templateUrl: "./secret-view-dialog.component.html",
  standalone: false,
})
export class SecretViewDialogComponent implements OnInit {
  protected loading = true;
  protected formGroup = new FormGroup({
    name: new FormControl(""),
    value: new FormControl(""),
    notes: new FormControl(""),
  });
  protected secretExpirationEnabled = false;
  /** When the secret expires, as a UTC date string. Null when it never expires. */
  protected expiresAt: string | null = null;
  protected expired = false;

  constructor(
    private secretService: SecretService,
    @Inject(DIALOG_DATA) private params: SecretViewDialogParams,
    private configService: ConfigService,
  ) {}

  async ngOnInit() {
    this.loading = true;
    this.secretExpirationEnabled = await this.configService.getFeatureFlag(
      FeatureFlag.SecretExpiration,
    );
    const secret = await this.secretService.getBySecretId(this.params.secretId);
    this.formGroup.setValue({
      name: secret.name,
      value: secret.value,
      notes: secret.note,
    });
    this.formGroup.disable();
    this.expiresAt = secret.expiresAt ?? null;
    // Trust the status from the server when there is one; otherwise compare the date with now.
    this.expired =
      this.expiresAt != null &&
      (secret.expirationStatus != null
        ? secret.expirationStatus === SecretExpirationStatus.Expired
        : new Date(this.expiresAt) <= new Date());
    this.loading = false;
  }
}
