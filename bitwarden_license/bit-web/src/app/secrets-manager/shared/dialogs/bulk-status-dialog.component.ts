// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Component, Inject, OnInit, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";

import { BulkOperationStatus } from "@bitwarden/bit-sm";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { DialogRef, DIALOG_DATA } from "@bitwarden/components";

export interface BulkStatusDetails {
  title: string;
  subTitle: string;
  columnTitle: string;
  message: string;
  details: BulkOperationStatus[];
}

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  templateUrl: "./bulk-status-dialog.component.html",
  standalone: false,
})
export class BulkStatusDialogComponent implements OnInit {
  // remove when SmTableV2 flag is removed
  protected readonly tableV2Enabled = toSignal(
    inject(ConfigService).getFeatureFlag$(FeatureFlag.SmTableV2),
    { initialValue: false },
  );

  constructor(
    public dialogRef: DialogRef,
    @Inject(DIALOG_DATA) public data: BulkStatusDetails,
  ) {}

  ngOnInit(): void {
    // TODO remove null checks once strictNullChecks in TypeScript is turned on.
    if (
      !this.data.title ||
      !this.data.subTitle ||
      !this.data.columnTitle ||
      !this.data.message ||
      !(this.data.details?.length >= 1)
    ) {
      void this.dialogRef.close();
      throw new Error(
        "The bulk status dialog was not called with the appropriate operation values.",
      );
    }
  }
}
