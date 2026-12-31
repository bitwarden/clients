import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ToastService } from "@bitwarden/components";
import { ImportError } from "@bitwarden/sdk-internal";

import {
  onePasswordHandle,
  openedOnePasswordAccount,
} from "../../../sdk/testing/opened-onepassword-account";
import {
  ImportStagingServiceAbstraction,
  ImportUpgradeServiceAbstraction,
} from "../../../services";

import { OnePasswordSubmitter, ReturnedToOnePasswordStep } from "./onepassword-submitter";

// `isImportError` is a WASM call; tell SDK errors apart by name instead.
jest.mock("@bitwarden/sdk-internal", () => ({
  ...jest.requireActual("@bitwarden/sdk-internal"),
  isImportError: (error: unknown) => error instanceof Error && error.name === "ImportError",
}));

function importError(variant: ImportError["variant"]): ImportError {
  return Object.assign(new Error(variant), { name: "ImportError" as const, variant });
}

const imported = { ciphers: [{ type: 1, count: 2 }], folders: 1, collections: 0 };

describe("OnePasswordSubmitter", () => {
  const account = { email: "user@example.com", subdomain: "acme", domain: "Global" as const };

  let submitter: OnePasswordSubmitter;
  let importService: MockProxy<ImportUpgradeServiceAbstraction>;
  let stagingService: MockProxy<ImportStagingServiceAbstraction>;
  let toastService: MockProxy<ToastService>;
  let logService: MockProxy<LogService>;

  beforeEach(() => {
    importService = mock<ImportUpgradeServiceAbstraction>();
    stagingService = mock<ImportStagingServiceAbstraction>();
    toastService = mock<ToastService>();
    logService = mock<LogService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    TestBed.configureTestingModule({
      providers: [
        OnePasswordSubmitter,
        { provide: ImportUpgradeServiceAbstraction, useValue: importService },
        { provide: ImportStagingServiceAbstraction, useValue: stagingService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
        { provide: ToastService, useValue: toastService },
      ],
    });
    submitter = TestBed.inject(OnePasswordSubmitter);
  });

  const staged = () => ({
    kind: "onepassword" as const,
    account,
    opened: openedOnePasswordAccount(onePasswordHandle()),
  });

  describe("runStaged", () => {
    it("submits the account to the chosen location", async () => {
      importService.submitOnePassword.mockResolvedValue(imported);
      const target = { id: "collection" } as never;
      const stagedAccount = staged();

      const outcome = await submitter.runStaged(stagedAccount, "org-id" as never, target, true);

      expect(outcome).toEqual({ kind: "importedWithSdk", sdkSummary: imported });
      expect(importService.submitOnePassword).toHaveBeenCalledWith(
        stagedAccount.opened,
        "org-id",
        target,
        true,
      );
    });

    it("hands the account details back to step 2 when the SDK used the account up", async () => {
      const stagedAccount = staged();
      importService.submitOnePassword.mockImplementation(async (opened) => {
        opened.take();
        throw importError("OnePasswordNetwork");
      });

      await expect(
        submitter.runStaged(stagedAccount, undefined, undefined, false),
      ).rejects.toBeInstanceOf(ReturnedToOnePasswordStep);

      expect(stagingService.returnToOnePasswordStep).toHaveBeenCalledWith({ account });
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: undefined,
        message: "onePasswordImportError",
      });
    });

    it("stays on the step with a toast when the SDK never took the account", async () => {
      const stagedAccount = staged();
      importService.submitOnePassword.mockRejectedValue(new Error("importUnassignedItemsError"));

      await expect(
        submitter.runStaged(stagedAccount, undefined, undefined, false),
      ).resolves.toBeUndefined();

      expect(stagingService.returnToOnePasswordStep).not.toHaveBeenCalled();
      expect(stagedAccount.opened.consumed).toBe(false);
      expect(toastService.showToast).toHaveBeenCalled();
    });

    it("logs the error's variant, not its message", async () => {
      importService.submitOnePassword.mockRejectedValue(
        Object.assign(importError("OnePasswordNetwork"), { message: "user@example.com" }),
      );

      await submitter.runStaged(staged(), undefined, undefined, false);

      expect(logService.error).toHaveBeenCalledWith("1Password importer error: OnePasswordNetwork");
    });
  });

  describe("submit", () => {
    it("shows the failure and resolves with nothing", async () => {
      importService.submitOnePassword.mockRejectedValue(importError("OnePasswordNetwork"));

      await expect(
        submitter.submit(staged().opened, undefined, undefined, false),
      ).resolves.toBeUndefined();

      expect(toastService.showToast).toHaveBeenCalledTimes(1);
    });
  });
});
