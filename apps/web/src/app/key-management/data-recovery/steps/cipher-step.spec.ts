import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { OrgKey } from "@bitwarden/common/types/key";
import { CipherEncryptionService } from "@bitwarden/common/vault/abstractions/cipher-encryption.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherPermissionsApi } from "@bitwarden/common/vault/models/api/cipher-permissions.api";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { DialogService } from "@bitwarden/components";
import { CipherDecryptionKeys, KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncString } from "@bitwarden/legacy-crypto";
import { CipherDecryptionReport } from "@bitwarden/sdk-internal";
import { UserId } from "@bitwarden/user-core";

import { LogRecorder } from "../log-recorder";

import { CipherStep } from "./cipher-step";
import { RecoveryWorkingData } from "./recovery-step";

const userId = "user-id" as UserId;
const orgA = "org-a" as OrganizationId;
const orgB = "org-b" as OrganizationId;

function personalCipher(id: string): Cipher {
  return { id, organizationId: null } as unknown as Cipher;
}

function orgCipher(id: string, organizationId: OrganizationId, canDelete = true): Cipher {
  const permissions = new CipherPermissionsApi();
  permissions.delete = canDelete;
  return { id, organizationId, permissions } as unknown as Cipher;
}

function workingDataWith(ciphers: Cipher[]): RecoveryWorkingData {
  return {
    userId,
    userKey: null,
    isPrivateKeyCorrupt: false,
    ciphers,
    decryptedCiphers: [],
    partlyCorruptedCipherIds: new Set(),
    fieldsRemovedCipherIds: new Set(),
    folders: [],
  };
}

/** The SDK's field report for one cipher. */
function report(
  cipher: Cipher,
  status: CipherDecryptionReport["status"],
  { removable = true } = {},
): CipherDecryptionReport {
  const partly = status === "partiallyDecryptable";
  return {
    cipherId: cipher.id as unknown as CipherDecryptionReport["cipherId"],
    status,
    error: undefined,
    undecryptableFields: partly
      ? [{ field: "login.password", index: undefined, removable, error: "Decryption error" }]
      : [],
    fieldsRemovable: partly && removable,
  };
}

describe("CipherStep", () => {
  let cipherStep: CipherStep;
  let apiService: MockProxy<ApiService>;
  let cipherEncryptionService: MockProxy<CipherEncryptionService>;
  let dialogService: MockProxy<DialogService>;
  let keyService: MockProxy<KeyService>;
  let i18nService: MockProxy<I18nService>;
  let logger: MockProxy<LogRecorder>;
  let decryptionKeys$: BehaviorSubject<CipherDecryptionKeys | null>;

  /** Makes the given ciphers fail to decrypt; every other cipher succeeds. */
  /**
   * Makes the given ciphers fail to decrypt; every other cipher succeeds. The field report calls
   * them undecryptable unless `partly` lists them as partly corrupted.
   */
  const failDecryptionFor = (
    failing: Cipher[],
    partly: Map<Cipher, CipherDecryptionReport> = new Map(),
  ) => {
    cipherEncryptionService.decryptManyLegacy.mockImplementation(async (ciphers) => [
      ciphers.filter((c) => !failing.includes(c)).map((c) => ({ id: c.id }) as CipherView),
      // decryptManyLegacy reports failures as placeholder views carrying the cipher's ID.
      ciphers.filter((c) => failing.includes(c)).map((c) => ({ id: c.id }) as CipherView),
    ]);
    cipherEncryptionService.inspectDecryption.mockImplementation(async (ciphers) =>
      ciphers.map(
        (c) => partly.get(c) ?? report(c, failing.includes(c) ? "undecryptable" : "decryptable"),
      ),
    );
  };

  const logLines = () => logger.record.mock.calls.map(([line]) => line);

  beforeEach(() => {
    apiService = mock<ApiService>();
    cipherEncryptionService = mock<CipherEncryptionService>();
    dialogService = mock<DialogService>();
    keyService = mock<KeyService>();
    i18nService = mock<I18nService>();
    logger = mock<LogRecorder>();

    i18nService.t.mockImplementation((key: string, ...args: unknown[]) => [key, ...args].join(":"));

    // Both organizations' keys are available unless a test says otherwise.
    decryptionKeys$ = new BehaviorSubject<CipherDecryptionKeys | null>({
      orgKeys: { [orgA]: {} as OrgKey, [orgB]: {} as OrgKey },
    } as unknown as CipherDecryptionKeys);
    keyService.cipherDecryptionKeys$.mockReturnValue(decryptionKeys$);

    failDecryptionFor([]);

    cipherStep = new CipherStep(
      apiService,
      cipherEncryptionService,
      dialogService,
      keyService,
      i18nService,
    );
  });

  describe("runDiagnostics", () => {
    it("hands the ciphers that decrypted to later steps", async () => {
      // With strict decryption, a cipher with one bad field fails as a whole; with lenient
      // decryption it decrypts. Either way, only what decryptManyLegacy returns is handed on.
      const healthy = personalCipher("personal-1");
      const failing = personalCipher("personal-2");
      failDecryptionFor([failing]);
      const workingData = workingDataWith([healthy, failing]);

      await cipherStep.runDiagnostics(workingData, logger);

      expect(workingData.decryptedCiphers.map((v) => v.id)).toEqual(["personal-1"]);
    });

    it("clears ciphers handed on by a previous run when decryption can't run", async () => {
      const workingData = workingDataWith([personalCipher("personal-1")]);
      await cipherStep.runDiagnostics(workingData, logger);
      cipherEncryptionService.decryptManyLegacy.mockRejectedValue(new Error("no SDK client"));

      await expect(cipherStep.runDiagnostics(workingData, logger)).rejects.toThrow();

      // null tells the attachment step that nothing was decrypted, rather than "no items".
      expect(workingData.decryptedCiphers).toBeNull();
    });

    it("hands on an empty list when there are no items to decrypt", async () => {
      const workingData = workingDataWith([]);

      await cipherStep.runDiagnostics(workingData, logger);

      expect(workingData.decryptedCiphers).toEqual([]);
    });

    it("returns false and logs error when userId is missing", async () => {
      const result = await cipherStep.runDiagnostics(
        { ...workingDataWith([]), userId: null },
        logger,
      );

      expect(result).toBe(false);
      expect(logger.record).toHaveBeenCalledWith("Missing user ID");
    });

    it("decrypts personal and organization ciphers through CipherEncryptionService", async () => {
      const personal = personalCipher("personal-1");
      const org = orgCipher("org-1", orgA);

      const result = await cipherStep.runDiagnostics(workingDataWith([personal, org]), logger);

      expect(result).toBe(true);
      expect(cipherEncryptionService.decryptManyLegacy).toHaveBeenCalledWith(
        [personal, org],
        userId,
      );
    });

    it("flags corrupt personal and organization ciphers with their ownership", async () => {
      const personal = personalCipher("personal-1");
      const org = orgCipher("org-1", orgA);
      const healthy = personalCipher("personal-2");
      failDecryptionFor([personal, org]);

      const result = await cipherStep.runDiagnostics(
        workingDataWith([personal, org, healthy]),
        logger,
      );

      expect(result).toBe(false);
      expect(logLines()).toContain(
        "Cipher ID personal-1 (personal) was undecryptable (cipher key absent, item type unknown, FIDO2 credentials absent)",
      );
      expect(logLines()).toContain(
        "Cipher ID org-1 (organization org-a) was undecryptable (cipher key absent, item type unknown, FIDO2 credentials absent)",
      );
    });

    it("logs the cipher key, item type and FIDO2 credential state of an undecryptable cipher", async () => {
      const cipher = {
        id: "cipher-1",
        organizationId: null,
        key: new EncString("2.AAAA|BBBB|CCCC"),
        type: CipherType.Login,
        login: { fido2Credentials: [] },
      } as unknown as Cipher;
      failDecryptionFor([cipher]);

      await cipherStep.runDiagnostics(workingDataWith([cipher]), logger);

      expect(logLines()).toContain(
        `Cipher ID cipher-1 (personal) was undecryptable (cipher key present, item type ${CipherType.Login}, FIDO2 credentials present)`,
      );
    });

    it("skips organization ciphers whose organization key is unavailable, like the vault", async () => {
      decryptionKeys$.next({
        orgKeys: { [orgA]: {} as OrgKey },
      } as unknown as CipherDecryptionKeys);
      const personal = personalCipher("personal-1");
      const withKey = orgCipher("org-a-1", orgA);
      const withoutKey = orgCipher("org-b-1", orgB);
      failDecryptionFor([withoutKey]);

      const result = await cipherStep.runDiagnostics(
        workingDataWith([personal, withKey, withoutKey]),
        logger,
      );

      expect(result).toBe(true);
      expect(cipherEncryptionService.decryptManyLegacy).toHaveBeenCalledWith(
        [personal, withKey],
        userId,
      );
      expect(logLines()).toContain(
        "Cipher ID org-b-1 (organization org-b) was skipped: no key is available for the organization",
      );
    });

    it("checks every cipher when no organization keys are loaded, like the vault", async () => {
      decryptionKeys$.next(null);
      const org = orgCipher("org-1", orgA);

      await cipherStep.runDiagnostics(workingDataWith([org]), logger);

      expect(cipherEncryptionService.decryptManyLegacy).toHaveBeenCalledWith([org], userId);
    });

    it("does not decrypt when there is nothing to check", async () => {
      const result = await cipherStep.runDiagnostics(workingDataWith([]), logger);

      expect(result).toBe(true);
      expect(cipherEncryptionService.decryptManyLegacy).not.toHaveBeenCalled();
    });

    it("logs summary counts split by personal and organization", async () => {
      decryptionKeys$.next({
        orgKeys: { [orgA]: {} as OrgKey },
      } as unknown as CipherDecryptionKeys);
      const corruptPersonal = personalCipher("p-bad");
      const healthyPersonal = personalCipher("p-ok");
      const corruptOrg = orgCipher("o-bad", orgA);
      const healthyOrg = orgCipher("o-ok", orgA);
      const skippedOrg = orgCipher("o-skip", orgB);
      failDecryptionFor([corruptPersonal, corruptOrg]);

      await cipherStep.runDiagnostics(
        workingDataWith([corruptPersonal, healthyPersonal, corruptOrg, healthyOrg, skippedOrg]),
        logger,
      );

      expect(logLines()).toContain("Personal items: 1 undecryptable, 1 decryptable");
      expect(logLines()).toContain(
        "Organization items: 1 undecryptable, 1 decryptable, 1 skipped (organization key unavailable)",
      );
      expect(logLines()).toContain("Found 2 undecryptable ciphers");
      expect(logLines()).toContain("Found 2 decryptable ciphers");
    });

    it("reports corrupt organization ciphers the user cannot delete", async () => {
      const notDeletable = orgCipher("org-1", orgA, false);
      failDecryptionFor([notDeletable]);

      await cipherStep.runDiagnostics(
        workingDataWith([notDeletable, orgCipher("org-ok", orgA), personalCipher("ok")]),
        logger,
      );

      expect(logLines()).toContain(
        "Cipher ID org-1 (organization org-a) cannot be deleted (other items encrypted with the same key decrypt: true, delete permission: false)",
      );
      expect(cipherStep.message).toBe("recoveryOrgItemsContactSupport:1");
    });

    it("says how many items Repair will delete", async () => {
      const bad = personalCipher("p-bad");
      failDecryptionFor([bad]);

      await cipherStep.runDiagnostics(workingDataWith([bad, personalCipher("ok")]), logger);

      expect(cipherStep.message).toBe("recoveryCiphersWillBeDeleted:1");
    });

    it("lists items Repair will delete before organization items it can't delete", async () => {
      const deletable = orgCipher("org-1", orgA);
      const notDeletable = orgCipher("org-2", orgA, false);
      failDecryptionFor([deletable, notDeletable]);

      await cipherStep.runDiagnostics(
        workingDataWith([deletable, notDeletable, orgCipher("org-ok", orgA)]),
        logger,
      );

      expect(cipherStep.message).toBe(
        "recoveryCiphersWillBeDeleted:1 recoveryOrgItemsContactSupport:1",
      );
    });

    it("throws a readable error when decryption cannot run at all", async () => {
      cipherEncryptionService.decryptManyLegacy.mockRejectedValue(
        new Error("no elements in sequence"),
      );

      await expect(
        cipherStep.runDiagnostics(workingDataWith([personalCipher("p")]), logger),
      ).rejects.toThrow("Vault item decryption could not run: no elements in sequence");
    });

    it("resets results between runs", async () => {
      const cipher = personalCipher("p");
      failDecryptionFor([cipher]);
      expect(await cipherStep.runDiagnostics(workingDataWith([cipher]), logger)).toBe(false);

      failDecryptionFor([]);
      expect(await cipherStep.runDiagnostics(workingDataWith([cipher]), logger)).toBe(true);
      expect(cipherStep.message).toBeUndefined();
    });
  });

  describe("canRecover", () => {
    it("returns false when there are no undecryptable ciphers", async () => {
      await cipherStep.runDiagnostics(workingDataWith([personalCipher("p")]), logger);

      expect(cipherStep.canRecover(workingDataWith([]))).toBe(false);
    });

    it("returns true when a deletable cipher is corrupt and another item under its key decrypts", async () => {
      const bad = orgCipher("org-1", orgA);
      failDecryptionFor([bad]);
      await cipherStep.runDiagnostics(workingDataWith([bad, orgCipher("org-ok", orgA)]), logger);

      expect(cipherStep.canRecover(workingDataWith([]))).toBe(true);
    });

    it("returns false when every cipher fails to decrypt", async () => {
      const a = personalCipher("a");
      const b = personalCipher("b");
      failDecryptionFor([a, b]);
      await cipherStep.runDiagnostics(workingDataWith([a, b]), logger);

      expect(cipherStep.canRecover(workingDataWith([]))).toBe(false);
    });

    it("returns false when the only corrupt ciphers cannot be deleted by the user", async () => {
      const bad = orgCipher("org-1", orgA, false);
      failDecryptionFor([bad]);
      await cipherStep.runDiagnostics(workingDataWith([bad, orgCipher("org-ok", orgA)]), logger);

      expect(cipherStep.canRecover(workingDataWith([]))).toBe(false);
    });
  });

  describe("deletion safeguard per key", () => {
    it("does not offer personal items for deletion when every personal item fails, even if org items decrypt", async () => {
      const a = personalCipher("p-a");
      const b = personalCipher("p-b");
      failDecryptionFor([a, b]);

      await cipherStep.runDiagnostics(workingDataWith([a, b, orgCipher("org-ok", orgA)]), logger);

      expect(cipherStep.canRecover(workingDataWith([]))).toBe(false);
      expect(logLines()).toContain(
        "Cipher ID p-a (personal) cannot be deleted (other items encrypted with the same key decrypt: false, delete permission: true)",
      );
    });

    it("does not offer an organization's items for deletion when every item in it fails, even with delete permission", async () => {
      const a = orgCipher("org-a-1", orgA);
      const b = orgCipher("org-a-2", orgA);
      failDecryptionFor([a, b]);

      await cipherStep.runDiagnostics(workingDataWith([a, b, personalCipher("ok")]), logger);

      expect(cipherStep.canRecover(workingDataWith([]))).toBe(false);
      expect(logLines()).toContain(
        "Cipher ID org-a-1 (organization org-a) cannot be deleted (other items encrypted with the same key decrypt: false, delete permission: true)",
      );
      expect(cipherStep.message).toBe("recoveryOrgItemsContactSupport:2");
    });

    it("judges each organization separately", async () => {
      const brokenInA = orgCipher("org-a-bad", orgA);
      const onlyItemInB = orgCipher("org-b-bad", orgB);
      failDecryptionFor([brokenInA, onlyItemInB]);

      await cipherStep.runDiagnostics(
        workingDataWith([brokenInA, orgCipher("org-a-ok", orgA), onlyItemInB]),
        logger,
      );
      dialogService.openSimpleDialog.mockResolvedValue(true);
      await cipherStep.runRecovery(workingDataWith([]), logger);

      expect(apiService.deleteCipher).toHaveBeenCalledWith("org-a-bad");
      expect(apiService.deleteCipher).not.toHaveBeenCalledWith("org-b-bad");
    });

    it("logs both deletion checks when an item fails both", async () => {
      const locked = orgCipher("org-a-locked", orgA, false);
      failDecryptionFor([locked]);

      await cipherStep.runDiagnostics(workingDataWith([locked, personalCipher("ok")]), logger);

      expect(logLines()).toContain(
        "Cipher ID org-a-locked (organization org-a) cannot be deleted (other items encrypted with the same key decrypt: false, delete permission: false)",
      );
    });
  });

  describe("runRecovery", () => {
    const personalBad = personalCipher("p-bad");
    const orgBad = orgCipher("o-bad", orgA);
    const orgBadNoPermission = orgCipher("o-locked", orgA, false);

    beforeEach(async () => {
      failDecryptionFor([personalBad, orgBad, orgBadNoPermission]);
      await cipherStep.runDiagnostics(
        workingDataWith([
          personalBad,
          orgBad,
          orgBadNoPermission,
          personalCipher("ok"),
          orgCipher("o-ok", orgA),
        ]),
        logger,
      );
      logger.record.mockClear();
    });

    it("logs and returns early when there are no deletable ciphers", async () => {
      failDecryptionFor([]);
      await cipherStep.runDiagnostics(workingDataWith([personalCipher("ok")]), logger);

      await cipherStep.runRecovery(workingDataWith([]), logger);

      expect(logger.record).toHaveBeenCalledWith("No undecryptable ciphers to recover");
      expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
    });

    it("states what will be deleted and the undecryptable items that will be left unchanged", async () => {
      dialogService.openSimpleDialog.mockResolvedValue(true);

      await cipherStep.runRecovery(workingDataWith([]), logger);

      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
        expect.objectContaining({
          content: { key: "recoveryDeleteCiphersWithUndeletableDesc", placeholders: [2, 1] },
          type: "danger",
        }),
      );
    });

    it("omits the left-unchanged count when every undecryptable item can be deleted", async () => {
      failDecryptionFor([personalBad, orgBad]);
      await cipherStep.runDiagnostics(
        workingDataWith([personalBad, orgBad, personalCipher("ok"), orgCipher("o-ok", orgA)]),
        logger,
      );
      dialogService.openSimpleDialog.mockResolvedValue(true);

      await cipherStep.runRecovery(workingDataWith([]), logger);

      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
        expect.objectContaining({
          content: { key: "recoveryDeleteCiphersCountDesc", placeholders: [2] },
        }),
      );
    });

    it("throws when the user cancels deletion", async () => {
      dialogService.openSimpleDialog.mockResolvedValue(false);

      await expect(cipherStep.runRecovery(workingDataWith([]), logger)).rejects.toThrow(
        "Cipher recovery cancelled by user",
      );
      expect(apiService.deleteCipher).not.toHaveBeenCalled();
    });

    it("deletes only the ciphers the user is allowed to delete", async () => {
      dialogService.openSimpleDialog.mockResolvedValue(true);

      await cipherStep.runRecovery(workingDataWith([]), logger);

      expect(apiService.deleteCipher).toHaveBeenCalledWith("p-bad");
      expect(apiService.deleteCipher).toHaveBeenCalledWith("o-bad");
      expect(apiService.deleteCipher).not.toHaveBeenCalledWith("o-locked");
      expect(logger.record).toHaveBeenCalledWith("Deleted cipher o-bad (organization org-a)");
      expect(logger.record).toHaveBeenCalledWith("Successfully deleted 2 ciphers");
    });

    it("keeps deleting after a failure and then reports the partial failure", async () => {
      dialogService.openSimpleDialog.mockResolvedValue(true);
      apiService.deleteCipher.mockRejectedValueOnce(new Error("Forbidden"));

      await expect(cipherStep.runRecovery(workingDataWith([]), logger)).rejects.toThrow(
        "Failed to delete 1 of 2 ciphers",
      );

      expect(apiService.deleteCipher).toHaveBeenCalledTimes(2);
      expect(logger.record).toHaveBeenCalledWith(
        "Failed to delete cipher p-bad (personal): Forbidden",
      );
      expect(logger.record).toHaveBeenCalledWith("Deleted cipher o-bad (organization org-a)");
    });
  });
  describe("field repair", () => {
    const passwordBroken = personalCipher("partly");
    const healthy = personalCipher("healthy");

    it("removes fields instead of deleting a partly corrupted item that fails strict decryption", async () => {
      failDecryptionFor(
        [passwordBroken],
        new Map([[passwordBroken, report(passwordBroken, "partiallyDecryptable")]]),
      );
      const workingData = workingDataWith([passwordBroken, healthy]);

      expect(await cipherStep.runDiagnostics(workingData, logger)).toBe(false);
      expect(cipherStep.message).toBe("recoveryCiphersFieldsWillBeRemoved:1");
      expect([...workingData.partlyCorruptedCipherIds]).toEqual(["partly"]);
      expect(logLines()).toContain(
        "Cipher ID partly (personal) is partly corrupted: login.password (Decryption error)",
      );
    });

    it("finds partly corrupted items that decrypt with the strict flag off", async () => {
      failDecryptionFor(
        [],
        new Map([[passwordBroken, report(passwordBroken, "partiallyDecryptable")]]),
      );
      const workingData = workingDataWith([passwordBroken, healthy]);

      expect(await cipherStep.runDiagnostics(workingData, logger)).toBe(false);
      expect(cipherStep.canRecover(workingData)).toBe(true);
    });

    it("leaves an item to the deletion checks when its fields can't be removed", async () => {
      failDecryptionFor(
        [passwordBroken],
        new Map([
          [passwordBroken, report(passwordBroken, "partiallyDecryptable", { removable: false })],
        ]),
      );

      await cipherStep.runDiagnostics(workingDataWith([passwordBroken, healthy]), logger);

      expect(cipherStep.message).toBe("recoveryCiphersWillBeDeleted:1");
    });

    it("needs edit access to remove an organization item's fields", async () => {
      const readOnly = orgCipher("org-1", orgA);
      failDecryptionFor([], new Map([[readOnly, report(readOnly, "partiallyDecryptable")]]));
      const workingData = workingDataWith([readOnly]);

      await cipherStep.runDiagnostics(workingData, logger);

      expect(cipherStep.canRecover(workingData)).toBe(false);
      expect(logLines()).toContain(
        "Cipher ID org-1 (organization org-a) can't have its corrupted fields removed (fields removable: true, edit permission: false)",
      );
    });

    it("throws a readable error when inspection can't run", async () => {
      cipherEncryptionService.inspectDecryption.mockRejectedValue(new Error("no SDK client"));

      await expect(cipherStep.runDiagnostics(workingDataWith([healthy]), logger)).rejects.toThrow(
        "Vault item inspection could not run: no SDK client",
      );
    });

    describe("runRecovery", () => {
      const fullyBroken = personalCipher("fully");
      let workingData: RecoveryWorkingData;

      beforeEach(async () => {
        failDecryptionFor(
          [passwordBroken, fullyBroken],
          new Map([[passwordBroken, report(passwordBroken, "partiallyDecryptable")]]),
        );
        workingData = workingDataWith([passwordBroken, fullyBroken, healthy]);
        await cipherStep.runDiagnostics(workingData, logger);
        dialogService.openSimpleDialog.mockResolvedValue(true);
        cipherEncryptionService.removeUndecryptableFields.mockResolvedValue({
          id: "partly",
        } as Cipher);
        cipherEncryptionService.decrypt.mockResolvedValue({ name: "My login" } as CipherView);
      });

      it("confirms the removals together with the delete-only dialog's deletion text", async () => {
        dialogService.openSimpleDialog.mockResolvedValue(false);

        await expect(cipherStep.runRecovery(workingData, logger)).rejects.toThrow(
          "Cipher recovery cancelled by user",
        );
        expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
          expect.objectContaining({
            title: { key: "recoveryRepairCiphersTitle" },
            content: "recoveryRemoveFieldsDesc:1 recoveryDeleteCiphersCountDesc:1",
          }),
        );
        expect(cipherEncryptionService.removeUndecryptableFields).not.toHaveBeenCalled();
      });

      it("removes fields, deletes the rest, and records the repaired items for later steps", async () => {
        await cipherStep.runRecovery(workingData, logger);

        expect(cipherEncryptionService.removeUndecryptableFields).toHaveBeenCalledWith(
          passwordBroken,
          "recoveredItemName",
          userId,
        );
        expect(apiService.deleteCipher).toHaveBeenCalledTimes(1);
        expect(apiService.deleteCipher).toHaveBeenCalledWith("fully");
        expect([...workingData.fieldsRemovedCipherIds]).toEqual(["partly"]);
        expect(cipherStep.repairedItems).toEqual([{ id: "partly", name: "My login" }]);
      });

      it("still mentions organization items it can't delete", async () => {
        const locked = orgCipher("locked", orgA, false);
        failDecryptionFor(
          [passwordBroken, fullyBroken, locked],
          new Map([[passwordBroken, report(passwordBroken, "partiallyDecryptable")]]),
        );
        await cipherStep.runDiagnostics(
          workingDataWith([passwordBroken, fullyBroken, locked, healthy, orgCipher("ok", orgA)]),
          logger,
        );

        await cipherStep.runRecovery(workingData, logger);

        expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
          expect.objectContaining({
            content: "recoveryRemoveFieldsDesc:1 recoveryDeleteCiphersWithUndeletableDesc:1:1",
          }),
        );
      });

      it("mentions no deletion when it only removes fields", async () => {
        failDecryptionFor(
          [passwordBroken],
          new Map([[passwordBroken, report(passwordBroken, "partiallyDecryptable")]]),
        );
        workingData = workingDataWith([passwordBroken, healthy]);
        await cipherStep.runDiagnostics(workingData, logger);

        await cipherStep.runRecovery(workingData, logger);

        expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
          expect.objectContaining({ content: "recoveryRemoveFieldsDesc:1" }),
        );
        expect(apiService.deleteCipher).not.toHaveBeenCalled();
        expect(logLines()).not.toContain("Deleting 0 ciphers");
        expect(logLines()).not.toContain("Successfully deleted 0 ciphers");
      });

      it("links a repaired item by its ID when its name can't be read", async () => {
        cipherEncryptionService.decrypt.mockRejectedValue(new Error("no SDK client"));

        await cipherStep.runRecovery(workingData, logger);

        expect(cipherStep.repairedItems).toEqual([{ id: "partly", name: "partly" }]);
      });

      it("keeps the repaired items for the diagnostics run that follows", async () => {
        await cipherStep.runRecovery(workingData, logger);
        await cipherStep.runDiagnostics(workingData, logger);

        expect(cipherStep.repairedItems).toHaveLength(1);
      });

      it("clears the repaired items on any later diagnostics run", async () => {
        await cipherStep.runRecovery(workingData, logger);
        await cipherStep.runDiagnostics(workingData, logger);
        await cipherStep.runDiagnostics(workingData, logger);

        expect(cipherStep.repairedItems).toEqual([]);
      });

      it("still deletes after a failed removal, such as a revision conflict, then reports it", async () => {
        cipherEncryptionService.removeUndecryptableFields.mockRejectedValue(
          new Error("The cipher you are updating is out of date"),
        );

        await expect(cipherStep.runRecovery(workingData, logger)).rejects.toThrow(
          "Failed to remove fields from 1 of 1 ciphers",
        );
        expect(apiService.deleteCipher).toHaveBeenCalledWith("fully");
        expect(logLines()).toContain(
          "Failed to remove fields login.password from cipher partly (personal): The cipher you are updating is out of date",
        );
      });
    });
  });
});
