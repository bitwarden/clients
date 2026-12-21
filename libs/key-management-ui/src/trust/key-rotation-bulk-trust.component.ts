import { CommonModule } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  OnInit,
  signal,
  viewChild,
} from "@angular/core";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { LockIcon } from "@bitwarden/assets/svg";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  AccordionComponent,
  AsyncActionsModule,
  ButtonModule,
  CalloutModule,
  SegmentedCardComponent,
  CheckboxModule,
  DIALOG_DATA,
  DialogComponent,
  DialogModule,
  DialogRef,
  DialogService,
  FormControlModule,
  LinkModule,
  SvgComponent,
  TypographyModule,
} from "@bitwarden/components";
// eslint-disable-next-line no-restricted-imports
import { LegacyCompatKeyService } from "@bitwarden/legacy-crypto";

export type EmergencyAccessBulkTrustContact = {
  /** id of the emergency access grant */
  id: string;
  /** user id of the grantee */
  granteeId: string;
  /** display name of the grantee */
  name: string;
  /** grantee public key */
  publicKey: Uint8Array;
};

export type AccountRecoveryBulkTrustOrganization = {
  /** id of the organization, also the fingerprint subject */
  id: string;
  /** display name of the organization */
  name: string;
  /** organization public key */
  publicKey: Uint8Array;
};

type KeyRotationBulkTrustDialogData = {
  contacts: EmergencyAccessBulkTrustContact[];
  organizations: AccountRecoveryBulkTrustOrganization[];
};

/**
 * Ids of the emergency access grants and organizations the user trusts. Undefined if the user
 * skips.
 */
type KeyRotationBulkTrustDialogResult =
  { emergencyAccessIds: string[]; organizationIds: string[] } | undefined;

type KeyRotationBulkTrustPage = "emergencyAccess" | "accountRecovery";

/**
 * Prompts the user to trust all emergency access grantees and account recovery organizations in
 * one dialog during user key rotation.
 *
 * Emergency access contacts show on the first page and are all selected by default. Account
 * recovery organizations show on the second page. They cannot be deselected, because the rotation
 * must include every account recovery enrollment. A page without entries is skipped. The
 * fingerprint phrase of each entry is shown on demand.
 */
@Component({
  selector: "key-rotation-bulk-trust",
  templateUrl: "key-rotation-bulk-trust.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AccordionComponent,
    AsyncActionsModule,
    ButtonModule,
    CalloutModule,
    SegmentedCardComponent,
    CheckboxModule,
    CommonModule,
    DialogModule,
    FormControlModule,
    JslibModule,
    LinkModule,
    ReactiveFormsModule,
    SvgComponent,
    TypographyModule,
  ],
})
export class KeyRotationBulkTrustComponent implements OnInit {
  protected readonly params = inject<KeyRotationBulkTrustDialogData>(DIALOG_DATA);
  private readonly dialogRef = inject<DialogRef<KeyRotationBulkTrustDialogResult>>(DialogRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly legacyCompatKeyService = inject(LegacyCompatKeyService);
  private readonly logService = inject(LogService);

  private readonly dialogComponent = viewChild(DialogComponent);

  protected readonly lockIcon = LockIcon;
  protected readonly loading = signal(true);
  protected readonly page = signal<KeyRotationBulkTrustPage>(
    this.params.contacts.length > 0 ? "emergencyAccess" : "accountRecovery",
  );
  protected readonly contactFingerprints = signal<Record<string, string>>({});
  protected readonly organizationFingerprints = signal<Record<string, string>>({});

  protected readonly trustForm = this.formBuilder.nonNullable.record(
    Object.fromEntries(this.params.contacts.map((contact) => [contact.id, true])),
  );

  async ngOnInit() {
    const contactFingerprints: Record<string, string> = {};
    for (const contact of this.params.contacts) {
      const fingerprint = await this.getFingerprint(contact.granteeId, contact.publicKey);
      if (fingerprint != null) {
        contactFingerprints[contact.id] = fingerprint;
      }
    }

    const organizationFingerprints: Record<string, string> = {};
    for (const organization of this.params.organizations) {
      const fingerprint = await this.getFingerprint(organization.id, organization.publicKey);
      if (fingerprint != null) {
        organizationFingerprints[organization.id] = fingerprint;
      }
    }

    this.contactFingerprints.set(contactFingerprints);
    this.organizationFingerprints.set(organizationFingerprints);
    this.loading.set(false);
  }

  protected readonly submit = async () => {
    if (this.loading()) {
      return;
    }

    if (this.page() === "emergencyAccess" && this.params.organizations.length > 0) {
      this.page.set("accountRecovery");
      // The built-in focus management of the dialog only works when it opens.
      this.dialogComponent()?.focusHeader();
      return;
    }

    const emergencyAccessIds = Object.entries(this.trustForm.getRawValue())
      .filter(([, selected]) => selected)
      .map(([id]) => id);
    await this.dialogRef.close({
      emergencyAccessIds,
      organizationIds: this.params.organizations.map((organization) => organization.id),
    });
  };

  /**
   * Returns the fingerprint phrase of the public key, words joined by `-`, or undefined if it
   * cannot be calculated.
   */
  private async getFingerprint(
    fingerprintMaterial: string,
    publicKey: Uint8Array,
  ): Promise<string | undefined> {
    try {
      const fingerprint = await this.legacyCompatKeyService.getFingerprint(
        fingerprintMaterial,
        publicKey,
      );
      return fingerprint?.join("-");
    } catch (e) {
      this.logService.error(e);
      return undefined;
    }
  }

  /**
   * Strongly typed helper to open a KeyRotationBulkTrustComponent
   * @param dialogService Instance of the dialog service that will be used to open the dialog
   * @param data The data to pass to the dialog
   */
  static open(dialogService: DialogService, data: KeyRotationBulkTrustDialogData) {
    return dialogService.open<KeyRotationBulkTrustDialogResult, KeyRotationBulkTrustDialogData>(
      KeyRotationBulkTrustComponent,
      { data },
    );
  }
}
