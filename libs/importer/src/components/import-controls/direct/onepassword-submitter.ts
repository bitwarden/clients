import { Injectable, inject } from "@angular/core";

import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { ToastService } from "@bitwarden/components";

import {
  OpenedOnePasswordAccount,
  onePasswordErrorDisplay,
  onePasswordErrorLogName,
} from "../../../sdk";
import {
  ImportStagingServiceAbstraction,
  ImportUpgradeServiceAbstraction,
  StagedImport,
} from "../../../services";
import { FinishedImportOutcome } from "../import-outcome";

/** Thrown by `runStaged` once the account is handed back to the step that collects it. */
export class ReturnedToOnePasswordStep extends Error {
  constructor() {
    super("The 1Password import returned to the account step.");
    this.name = "ReturnedToOnePasswordStep";
  }
}

/** Sends a downloaded 1Password account to the location the user chose, and shows what fails. */
@Injectable()
export class OnePasswordSubmitter {
  private readonly importService = inject(ImportUpgradeServiceAbstraction);
  private readonly stagingService = inject(ImportStagingServiceAbstraction);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly toastService = inject(ToastService);

  /** Submits an opened account. The failure is shown here, so it resolves with `undefined`. */
  async submit(
    opened: OpenedOnePasswordAccount,
    organizationId: OrganizationId | undefined,
    target: CollectionView | undefined,
    canAccessImportExport: boolean,
  ): Promise<FinishedImportOutcome | undefined> {
    try {
      const sdkSummary = await this.importService.submitOnePassword(
        opened,
        organizationId,
        target,
        canAccessImportExport,
      );
      return { kind: "importedWithSdk", sdkSummary };
    } catch (error) {
      this.logService.error(`1Password importer error: ${onePasswordErrorLogName(error)}`);
      this.toastService.showToast({
        variant: "error",
        title: undefined,
        message: this.i18nService.t(
          onePasswordErrorDisplay(error)?.messageKey ?? "onePasswordImportError",
        ),
      });
      return undefined;
    }
  }

  /**
   * The location step: submits the staged account to the chosen location. Resolves with `undefined`
   * when nothing was imported and the user stays on the step. A failure that used up the downloaded
   * account hands the account details back to step 2, to sign in again, and throws
   * `ReturnedToOnePasswordStep`.
   */
  async runStaged(
    staged: Extract<StagedImport, { kind: "onepassword" }>,
    organizationId: OrganizationId | undefined,
    target: CollectionView | undefined,
    canAccessImportExport: boolean,
  ): Promise<FinishedImportOutcome | undefined> {
    const outcome = await this.submit(staged.opened, organizationId, target, canAccessImportExport);
    if (outcome == null && staged.opened.consumed) {
      this.stagingService.returnToOnePasswordStep({ account: staged.account });
      throw new ReturnedToOnePasswordStep();
    }
    return outcome;
  }
}
