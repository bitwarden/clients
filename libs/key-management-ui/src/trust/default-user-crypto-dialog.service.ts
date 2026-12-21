import { firstValueFrom } from "rxjs";

import { Utils } from "@bitwarden/common/platform/misc/utils";
import { DialogService } from "@bitwarden/components";
import { V1EmergencyAccessMembership, V1OrganizationMembership } from "@bitwarden/sdk-internal";
import {
  TrustVerificationResult,
  UserCryptoDialogService,
} from "@bitwarden/user-crypto-management";

import { KeyRotationBulkTrustComponent } from "./key-rotation-bulk-trust.component";

/**
 * Default implementation of {@link UserCryptoDialogService} that prompts the user
 * to verify trust for organizations and emergency access grantees during user key
 * rotation by opening the {@link KeyRotationBulkTrustComponent} dialog.
 */
export class DefaultUserCryptoDialogService implements UserCryptoDialogService {
  constructor(private dialogService: DialogService) {}

  async verifyTrust(
    organizationV1Memberships: V1OrganizationMembership[],
    emergencyAccessV1Memberships: V1EmergencyAccessMembership[],
  ): Promise<TrustVerificationResult> {
    if (organizationV1Memberships.length === 0 && emergencyAccessV1Memberships.length === 0) {
      return {
        wasTrustDenied: false,
        trustedOrganizationPublicKeys: [],
        trustedEmergencyAccessUserPublicKeys: [],
      };
    }

    const dialogRef = KeyRotationBulkTrustComponent.open(this.dialogService, {
      contacts: emergencyAccessV1Memberships.map((details) => ({
        id: details.id as string,
        granteeId: details.grantee_id as string,
        name: details.name,
        publicKey: Utils.fromB64ToArray(details.public_key),
      })),
      organizations: organizationV1Memberships.map((organization) => ({
        id: organization.organization_id as string,
        name: organization.name,
        publicKey: Utils.fromB64ToArray(organization.public_key),
      })),
    });
    const trusted = await firstValueFrom(dialogRef.closed);
    if (trusted == null) {
      return {
        wasTrustDenied: true,
        trustedOrganizationPublicKeys: [],
        trustedEmergencyAccessUserPublicKeys: [],
      };
    }

    return {
      wasTrustDenied: false,
      trustedOrganizationPublicKeys: organizationV1Memberships
        .filter((d) => trusted.organizationIds.includes(d.organization_id as string))
        .map((d) => d.public_key),
      trustedEmergencyAccessUserPublicKeys: emergencyAccessV1Memberships
        .filter((d) => trusted.emergencyAccessIds.includes(d.id as string))
        .map((d) => d.public_key),
    };
  }
}
