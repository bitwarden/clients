import { DialogRef, DIALOG_DATA } from "@angular/cdk/dialog";
import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SdkLoadService } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { Fingerprint, PureCrypto } from "@bitwarden/sdk-internal";

import { AccountRecoveryTrustComponent } from "./account-recovery-trust.component";

describe("AccountRecoveryTrustComponent", () => {
  let logService: MockProxy<LogService>;
  let dialogRef: MockProxy<DialogRef<boolean>>;

  const orgId = "44444444-4444-4444-4444-444444444444";

  const createComponent = async (data: unknown) => {
    Object.defineProperty(SdkLoadService, "Ready", {
      value: Promise.resolve(),
      configurable: true,
    });
    jest.spyOn(PureCrypto, "calculate_fingerprint").mockReset();
    logService = mock<LogService>();
    dialogRef = mock<DialogRef<boolean>>();

    await TestBed.configureTestingModule({
      imports: [AccountRecoveryTrustComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: data },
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
    it("derives the fingerprint phrase", async () => {
      const component = await createComponent({
        name: "Test Org",
        orgId,
        publicKey: new Uint8Array([1, 2, 3]),
      });
      jest
        .spyOn(PureCrypto, "calculate_fingerprint")
        .mockReturnValue("sticky-kettle-mural" as Fingerprint);

      await component.ngOnInit();

      expect(PureCrypto.calculate_fingerprint).toHaveBeenCalledWith(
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
      jest.spyOn(PureCrypto, "calculate_fingerprint").mockImplementation(() => {
        throw error;
      });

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
      expect(PureCrypto.calculate_fingerprint).not.toHaveBeenCalled();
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
