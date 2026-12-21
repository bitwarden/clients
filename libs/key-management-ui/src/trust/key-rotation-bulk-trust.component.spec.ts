// IntersectionObserver is not available in JSDOM; mock it so DialogComponent scroll detection doesn't throw.
Object.defineProperty(window, "IntersectionObserver", {
  writable: true,
  configurable: true,
  value: jest.fn().mockImplementation(() => ({
    observe: jest.fn(),
    unobserve: jest.fn(),
    disconnect: jest.fn(),
  })),
});

import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { DIALOG_DATA, DialogRef } from "@bitwarden/components";
// eslint-disable-next-line no-restricted-imports
import { LegacyCompatKeyService } from "@bitwarden/legacy-crypto";

import {
  AccountRecoveryBulkTrustOrganization,
  EmergencyAccessBulkTrustContact,
  KeyRotationBulkTrustComponent,
} from "./key-rotation-bulk-trust.component";

describe("KeyRotationBulkTrustComponent", () => {
  let fixture: ComponentFixture<KeyRotationBulkTrustComponent>;
  let component: KeyRotationBulkTrustComponent;

  let mockDialogRef: MockProxy<DialogRef<unknown>>;
  let mockLegacyCompatKeyService: MockProxy<LegacyCompatKeyService>;
  let mockLogService: MockProxy<LogService>;

  const contacts: EmergencyAccessBulkTrustContact[] = [
    { id: "ea-1", granteeId: "grantee-1", name: "one@example.com", publicKey: new Uint8Array(1) },
    { id: "ea-2", granteeId: "grantee-2", name: "two@example.com", publicKey: new Uint8Array(2) },
  ];
  const organizations: AccountRecoveryBulkTrustOrganization[] = [
    { id: "org-1", name: "Org one", publicKey: new Uint8Array(3) },
    { id: "org-2", name: "Org two", publicKey: new Uint8Array(4) },
  ];

  async function createComponent(data: {
    contacts: EmergencyAccessBulkTrustContact[];
    organizations: AccountRecoveryBulkTrustOrganization[];
  }) {
    await TestBed.configureTestingModule({
      imports: [KeyRotationBulkTrustComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: data },
        { provide: DialogRef, useValue: mockDialogRef },
        { provide: LegacyCompatKeyService, useValue: mockLegacyCompatKeyService },
        { provide: LogService, useValue: mockLogService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(KeyRotationBulkTrustComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(() => {
    mockDialogRef = mock<DialogRef<unknown>>();
    // bitDialogClose disables its button if `disableClose` is truthy, and a mock property is truthy.
    mockDialogRef.disableClose = false;
    mockLegacyCompatKeyService = mock<LegacyCompatKeyService>();
    mockLogService = mock<LogService>();

    mockLegacyCompatKeyService.getFingerprint.mockImplementation(async (fingerprintMaterial) => [
      fingerprintMaterial,
      "phrase",
    ]);
  });

  describe("with only emergency access contacts", () => {
    beforeEach(async () => {
      await createComponent({ contacts, organizations: [] });
    });

    it("computes the fingerprint phrase of each contact", () => {
      expect(mockLegacyCompatKeyService.getFingerprint).toHaveBeenCalledWith(
        "grantee-1",
        contacts[0].publicKey,
      );
      expect(mockLegacyCompatKeyService.getFingerprint).toHaveBeenCalledWith(
        "grantee-2",
        contacts[1].publicKey,
      );
      expect(component["contactFingerprints"]()).toEqual({
        "ea-1": "grantee-1-phrase",
        "ea-2": "grantee-2-phrase",
      });
    });

    it("starts on the emergency access page", () => {
      expect(component["page"]()).toBe("emergencyAccess");
    });

    it("selects all contacts by default", async () => {
      await component["submit"]();

      expect(mockDialogRef.close).toHaveBeenCalledWith({
        emergencyAccessIds: ["ea-1", "ea-2"],
        organizationIds: [],
      });
    });

    it("returns only the selected contacts", async () => {
      component["trustForm"].controls["ea-1"].setValue(false);

      await component["submit"]();

      expect(mockDialogRef.close).toHaveBeenCalledWith({
        emergencyAccessIds: ["ea-2"],
        organizationIds: [],
      });
    });

    it("logs and continues when a fingerprint cannot be computed", async () => {
      mockLegacyCompatKeyService.getFingerprint.mockRejectedValueOnce(new Error("failure"));

      const failingFixture = TestBed.createComponent(KeyRotationBulkTrustComponent);
      failingFixture.detectChanges();
      await failingFixture.whenStable();

      expect(mockLogService.error).toHaveBeenCalled();
      expect(failingFixture.componentInstance["contactFingerprints"]()).toEqual({
        "ea-2": "grantee-2-phrase",
      });
      expect(failingFixture.componentInstance["loading"]()).toBe(false);
    });
  });

  describe("with only account recovery organizations", () => {
    beforeEach(async () => {
      await createComponent({ contacts: [], organizations });
    });

    it("computes the fingerprint phrase of each organization", () => {
      expect(mockLegacyCompatKeyService.getFingerprint).toHaveBeenCalledWith(
        "org-1",
        organizations[0].publicKey,
      );
      expect(mockLegacyCompatKeyService.getFingerprint).toHaveBeenCalledWith(
        "org-2",
        organizations[1].publicKey,
      );
      expect(component["organizationFingerprints"]()).toEqual({
        "org-1": "org-1-phrase",
        "org-2": "org-2-phrase",
      });
    });

    it("starts on the account recovery page", () => {
      expect(component["page"]()).toBe("accountRecovery");
    });

    it("trusts all organizations on submit", async () => {
      await component["submit"]();

      expect(mockDialogRef.close).toHaveBeenCalledWith({
        emergencyAccessIds: [],
        organizationIds: ["org-1", "org-2"],
      });
    });
  });

  describe("with emergency access contacts and account recovery organizations", () => {
    beforeEach(async () => {
      await createComponent({ contacts, organizations });
    });

    it("goes to the account recovery page and does not close on the first submit", async () => {
      await component["submit"]();

      expect(component["page"]()).toBe("accountRecovery");
      expect(mockDialogRef.close).not.toHaveBeenCalled();
    });

    it("closes without a result when skipped on the account recovery page", async () => {
      await component["submit"]();
      fixture.detectChanges();

      const skipButton: HTMLButtonElement = fixture.nativeElement.querySelector(
        "[data-testid='key-rotation-bulk-trust_button_skip-for-now']",
      );
      skipButton.click();

      expect(mockDialogRef.close).toHaveBeenCalledTimes(1);
      expect(mockDialogRef.close).toHaveBeenCalledWith(undefined);
    });

    it("returns the selected contacts and all organizations on the second submit", async () => {
      component["trustForm"].controls["ea-2"].setValue(false);

      await component["submit"]();
      await component["submit"]();

      expect(mockDialogRef.close).toHaveBeenCalledTimes(1);
      expect(mockDialogRef.close).toHaveBeenCalledWith({
        emergencyAccessIds: ["ea-1"],
        organizationIds: ["org-1", "org-2"],
      });
    });
  });
});
