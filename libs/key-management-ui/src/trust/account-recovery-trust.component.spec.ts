import { DialogRef, DIALOG_DATA } from "@angular/cdk/dialog";
import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
// eslint-disable-next-line no-restricted-imports
import { LegacyCompatKeyService } from "@bitwarden/legacy-crypto";

import { AccountRecoveryTrustComponent } from "./account-recovery-trust.component";

describe("AccountRecoveryTrustComponent", () => {
  let legacyCompatKeyService: MockProxy<LegacyCompatKeyService>;
  let logService: MockProxy<LogService>;
  let dialogRef: MockProxy<DialogRef<boolean>>;

  const orgId = "44444444-4444-4444-4444-444444444444";

  const createComponent = async (data: unknown) => {
    legacyCompatKeyService = mock<LegacyCompatKeyService>();
    logService = mock<LogService>();
    dialogRef = mock<DialogRef<boolean>>();

    await TestBed.configureTestingModule({
      imports: [AccountRecoveryTrustComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: data },
        { provide: LegacyCompatKeyService, useValue: legacyCompatKeyService },
        { provide: LogService, useValue: logService },
        { provide: DialogRef, useValue: dialogRef },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    })
      .overrideComponent(AccountRecoveryTrustComponent, { set: { template: "" } })
      .compileComponents();

    const fixture = TestBed.createComponent(AccountRecoveryTrustComponent);
    return fixture.componentInstance;
  };

  describe("when given a public key", () => {
    it("derives the fingerprint phrase and joins the words with a dash", async () => {
      const component = await createComponent({
        name: "Test Org",
        orgId,
        publicKey: new Uint8Array([1, 2, 3]),
      });
      legacyCompatKeyService.getFingerprint.mockResolvedValue(["sticky", "kettle", "mural"]);

      await component.ngOnInit();

      expect(legacyCompatKeyService.getFingerprint).toHaveBeenCalledWith(
        orgId,
        new Uint8Array([1, 2, 3]),
      );
      expect(component.fingerprint).toBe("sticky-kettle-mural");
      expect(component.loading).toBe(false);
    });

    it("logs and stops loading when deriving the phrase fails", async () => {
      const component = await createComponent({
        name: "Test Org",
        orgId,
        publicKey: new Uint8Array([1, 2, 3]),
      });
      const error = new Error("bad key");
      legacyCompatKeyService.getFingerprint.mockRejectedValue(error);

      await component.ngOnInit();

      expect(logService.error).toHaveBeenCalledWith(error);
      expect(component.fingerprint).toBe("");
      expect(component.loading).toBe(false);
    });
  });

  describe("when given a ready-made fingerprint", () => {
    it("shows it as-is without deriving one", async () => {
      const component = await createComponent({
        name: "Test Org",
        orgId,
        fingerprint: "sticky-kettle-mural",
      });

      await component.ngOnInit();

      expect(component.fingerprint).toBe("sticky-kettle-mural");
      expect(legacyCompatKeyService.getFingerprint).not.toHaveBeenCalled();
      expect(component.loading).toBe(false);
    });
  });

  describe("submit", () => {
    it("closes with true once loading has finished", async () => {
      const component = await createComponent({
        name: "Test Org",
        orgId,
        fingerprint: "sticky-kettle-mural",
      });
      await component.ngOnInit();

      await component.submit();

      expect(dialogRef.close).toHaveBeenCalledWith(true);
    });

    it("does nothing while still loading", async () => {
      const component = await createComponent({
        name: "Test Org",
        orgId,
        fingerprint: "sticky-kettle-mural",
      });

      await component.submit();

      expect(dialogRef.close).not.toHaveBeenCalled();
    });
  });
});
