import { Component, Inject, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";

import { SecretsManagerImportError, SecretsManagerImportErrorLine } from "@bitwarden/bit-sm";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DialogRef, DIALOG_DATA } from "@bitwarden/components";

export interface SecretsManagerImportErrorDialogOperation {
  error: SecretsManagerImportError;
}

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  templateUrl: "./sm-import-error-dialog.component.html",
  standalone: false,
})
export class SecretsManagerImportErrorDialogComponent {
  // remove when SmTableV2 flag is removed
  protected readonly tableV2Enabled = toSignal(
    inject(ConfigService).getFeatureFlag$(FeatureFlag.SmTableV2),
    { initialValue: false },
  );

  errorLines: SecretsManagerImportErrorLine[];

  constructor(
    public dialogRef: DialogRef,
    private i18nService: I18nService,
    @Inject(DIALOG_DATA) public data: SecretsManagerImportErrorDialogOperation,
  ) {
    this.errorLines = data.error.lines;
  }
}
