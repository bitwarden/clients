import { Component, Inject, OnInit, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";

import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { DialogRef, DIALOG_DATA } from "@bitwarden/components";

export interface BulkConfirmationDetails {
  title: string;
  columnTitle: string;
  message: string;
  details: BulkConfirmationStatus[];
}

export interface BulkConfirmationStatus {
  id: string;
  name: string;
  description: string;
}

// FIXME: update to use a const object instead of a typescript enum
// eslint-disable-next-line @bitwarden/platform/no-enums
export enum BulkConfirmationResult {
  Continue,
  Cancel,
}

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "sm-bulk-confirmation-dialog",
  templateUrl: "./bulk-confirmation-dialog.component.html",
  standalone: false,
})
export class BulkConfirmationDialogComponent implements OnInit {
  // remove when SmTableV2 flag is removed
  protected readonly tableV2Enabled = toSignal(
    inject(ConfigService).getFeatureFlag$(FeatureFlag.SmTableV2),
    { initialValue: false },
  );

  constructor(
    public dialogRef: DialogRef,
    @Inject(DIALOG_DATA) public data: BulkConfirmationDetails,
  ) {}

  protected bulkConfirmationResult = BulkConfirmationResult;

  ngOnInit(): void {
    // TODO remove null checks once strictNullChecks in TypeScript is turned on.
    if (
      !this.data.title ||
      !this.data.columnTitle ||
      !this.data.message ||
      !(this.data.details?.length >= 1)
    ) {
      void this.dialogRef.close();
      throw new Error(
        "The bulk confirmation dialog was not called with the appropriate operation values.",
      );
    }
  }
}
