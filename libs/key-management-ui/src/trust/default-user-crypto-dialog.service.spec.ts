import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { Utils } from "@bitwarden/common/platform/misc/utils";
import { DialogService } from "@bitwarden/components";
import { PublicKey } from "@bitwarden/sdk-internal";

import { DefaultUserCryptoDialogService } from "./default-user-crypto-dialog.service";
import { KeyRotationBulkTrustComponent } from "./key-rotation-bulk-trust.component";

describe("DefaultUserCryptoDialogService", () => {
  let service: DefaultUserCryptoDialogService;
  let mockDialogService: MockProxy<DialogService>;

  let bulkTrustOpenSpy: jest.SpyInstance;

  const orgPublicKeyB64 = Utils.fromBufferToB64(new Uint8Array([4, 5, 6]).buffer) as PublicKey;
  const eaPublicKeyB64 = Utils.fromBufferToB64(new Uint8Array([1, 2, 3]).buffer) as PublicKey;

  const mockOrganizationMembership = {
    organization_id: "mockOrgId" as any,
    name: "mockOrgName",
    public_key: orgPublicKeyB64,
  };

  const mockEmergencyAccessMembership = {
    id: "mockId" as any,
    grantee_id: "mockGranteeId" as any,
    name: "mockName",
    public_key: eaPublicKeyB64,
  };

  const secondEaPublicKeyB64 = Utils.fromBufferToB64(new Uint8Array([7, 8, 9]).buffer) as PublicKey;
  const secondEmergencyAccessMembership = {
    id: "secondId" as any,
    grantee_id: "secondGranteeId" as any,
    name: "secondName",
    public_key: secondEaPublicKeyB64,
  };

  const closedWith = (value: unknown) => ({ closed: new BehaviorSubject(value) }) as any;

  beforeEach(() => {
    mockDialogService = mock<DialogService>();

    bulkTrustOpenSpy = jest.spyOn(KeyRotationBulkTrustComponent, "open").mockReturnValue(
      closedWith({
        emergencyAccessIds: [mockEmergencyAccessMembership.id],
        organizationIds: [mockOrganizationMembership.organization_id],
      }),
    );

    service = new DefaultUserCryptoDialogService(mockDialogService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("returns trusted with empty arrays and does not open dialogs when no memberships exist", async () => {
    const result = await service.verifyTrust([], []);

    expect(result).toEqual({
      wasTrustDenied: false,
      trustedOrganizationPublicKeys: [],
      trustedEmergencyAccessUserPublicKeys: [],
    });
    expect(bulkTrustOpenSpy).not.toHaveBeenCalled();
  });

  it("returns denied when the dialog is skipped", async () => {
    bulkTrustOpenSpy.mockReturnValue(closedWith(undefined));

    const result = await service.verifyTrust(
      [mockOrganizationMembership],
      [mockEmergencyAccessMembership],
    );

    expect(result).toEqual({
      wasTrustDenied: true,
      trustedOrganizationPublicKeys: [],
      trustedEmergencyAccessUserPublicKeys: [],
    });
  });

  it("returns trusted keys with only emergency access users", async () => {
    const result = await service.verifyTrust([], [mockEmergencyAccessMembership]);

    expect(result).toEqual({
      wasTrustDenied: false,
      trustedOrganizationPublicKeys: [],
      trustedEmergencyAccessUserPublicKeys: [eaPublicKeyB64],
    });
  });

  it("returns trusted keys with only organizations", async () => {
    const result = await service.verifyTrust([mockOrganizationMembership], []);

    expect(result).toEqual({
      wasTrustDenied: false,
      trustedOrganizationPublicKeys: [orgPublicKeyB64],
      trustedEmergencyAccessUserPublicKeys: [],
    });
  });

  it("returns trusted keys with both organizations and emergency access users", async () => {
    const result = await service.verifyTrust(
      [mockOrganizationMembership],
      [mockEmergencyAccessMembership],
    );

    expect(result).toEqual({
      wasTrustDenied: false,
      trustedOrganizationPublicKeys: [orgPublicKeyB64],
      trustedEmergencyAccessUserPublicKeys: [eaPublicKeyB64],
    });
  });

  it("passes all emergency access contacts and organizations to a single dialog", async () => {
    await service.verifyTrust(
      [mockOrganizationMembership],
      [mockEmergencyAccessMembership, secondEmergencyAccessMembership],
    );

    expect(bulkTrustOpenSpy).toHaveBeenCalledTimes(1);
    expect(bulkTrustOpenSpy).toHaveBeenCalledWith(mockDialogService, {
      contacts: [
        {
          id: mockEmergencyAccessMembership.id,
          granteeId: mockEmergencyAccessMembership.grantee_id,
          name: mockEmergencyAccessMembership.name,
          publicKey: new Uint8Array([1, 2, 3]),
        },
        {
          id: secondEmergencyAccessMembership.id,
          granteeId: secondEmergencyAccessMembership.grantee_id,
          name: secondEmergencyAccessMembership.name,
          publicKey: new Uint8Array([7, 8, 9]),
        },
      ],
      organizations: [
        {
          id: mockOrganizationMembership.organization_id,
          name: mockOrganizationMembership.name,
          publicKey: new Uint8Array([4, 5, 6]),
        },
      ],
    });
  });

  it("returns only the keys of the selected emergency access contacts", async () => {
    bulkTrustOpenSpy.mockReturnValue(
      closedWith({ emergencyAccessIds: [secondEmergencyAccessMembership.id], organizationIds: [] }),
    );

    const result = await service.verifyTrust(
      [],
      [mockEmergencyAccessMembership, secondEmergencyAccessMembership],
    );

    expect(result).toEqual({
      wasTrustDenied: false,
      trustedOrganizationPublicKeys: [],
      trustedEmergencyAccessUserPublicKeys: [secondEaPublicKeyB64],
    });
  });

  it("returns no emergency access keys when no contacts are selected", async () => {
    bulkTrustOpenSpy.mockReturnValue(closedWith({ emergencyAccessIds: [], organizationIds: [] }));

    const result = await service.verifyTrust([], [mockEmergencyAccessMembership]);

    expect(result).toEqual({
      wasTrustDenied: false,
      trustedOrganizationPublicKeys: [],
      trustedEmergencyAccessUserPublicKeys: [],
    });
  });
});
