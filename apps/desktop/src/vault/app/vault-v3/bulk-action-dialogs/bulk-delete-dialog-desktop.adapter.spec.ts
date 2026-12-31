import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { CipherId, CollectionId, OrganizationId } from "@bitwarden/common/types/guid";
import { DialogService, ToastService } from "@bitwarden/components";
import { BulkDeleteDialogResult, BulkDeleteService } from "@bitwarden/vault";

import { BulkDeleteDialogDesktopAdapter } from "./bulk-delete-dialog-desktop.adapter";

describe("BulkDeleteDialogDesktopAdapter", () => {
  let adapter: BulkDeleteDialogDesktopAdapter;
  let dialogService: MockProxy<DialogService>;
  let toastService: MockProxy<ToastService>;
  let bulkDeleteService: MockProxy<BulkDeleteService>;
  let validationService: MockProxy<ValidationService>;

  const collection = (id: string) =>
    new CollectionView({
      id: id as CollectionId,
      organizationId: "org-1" as OrganizationId,
      name: `Collection ${id}`,
    });

  const setup = () => {
    TestBed.resetTestingModule();
    dialogService = mock<DialogService>();
    toastService = mock<ToastService>();
    bulkDeleteService = mock<BulkDeleteService>();
    validationService = mock<ValidationService>();
    dialogService.openSimpleDialog.mockResolvedValue(true);

    TestBed.configureTestingModule({
      providers: [
        BulkDeleteDialogDesktopAdapter,
        { provide: DialogService, useValue: dialogService },
        { provide: ToastService, useValue: toastService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: BulkDeleteService, useValue: bulkDeleteService },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: ValidationService, useValue: validationService },
      ],
    });

    adapter = TestBed.inject(BulkDeleteDialogDesktopAdapter);
  };

  const dialogOptions = () => dialogService.openSimpleDialog.mock.calls[0][0];
  const toastMessages = () => toastService.showToast.mock.calls.map(([toast]) => toast.message);

  describe("deleting shared folders only", () => {
    it.each([
      [1, "deleteSharedFolder", "deleteSharedFolderKeepItemsDesc", "sharedFolderDeleted"],
      [2, "deleteSharedFoldersCount", "deleteSharedFoldersKeepItemsDesc", "sharedFoldersDeleted"],
    ])("uses shared folder terminology for %i", async (count, title, content, toast) => {
      setup();

      await adapter.open({
        collections: Array.from({ length: count }, (_, i) => collection(`c-${i}`)),
      });

      expect(dialogOptions().title).toMatchObject({ key: title });
      expect(dialogOptions().content).toMatchObject({ key: content });
      expect(toastMessages()).toEqual([toast]);
    });

    it("keeps the count placeholder", async () => {
      setup();

      await adapter.open({ collections: [collection("c-0"), collection("c-1")] });

      expect(dialogOptions().title).toEqual({
        key: "deleteSharedFoldersCount",
        placeholders: [2],
      });
    });
  });

  describe("deleting items and shared folders together", () => {
    const openMixed = () =>
      adapter.open({ cipherIds: ["cipher-1" as CipherId], collections: [collection("c-0")] });

    it("uses shared folder terminology", async () => {
      setup();

      await openMixed();

      expect(dialogOptions().content).toMatchObject({ key: "deleteItemsAndSharedFoldersDesc" });
      expect(toastMessages()).toContain("sharedFolderDeleted");
    });
  });

  describe("deleting items only", () => {
    it("uses item terminology", async () => {
      setup();

      await adapter.open({ cipherIds: ["cipher-1" as CipherId] });

      expect(dialogOptions().title).toMatchObject({ key: "deleteItem" });
      expect(toastMessages()).toEqual(["deletedItem"]);
    });

    it("shows the error and reports canceled when the server rejects the delete", async () => {
      setup();
      const error = new Error("You can only delete up to 500 items at once.");
      bulkDeleteService.deleteCiphers.mockRejectedValue(error);

      const result = await adapter.open({ cipherIds: ["cipher-1" as CipherId] });

      expect(result).toBe(BulkDeleteDialogResult.Canceled);
      expect(validationService.showError).toHaveBeenCalledWith(error);
      expect(toastMessages()).toEqual([]);
    });
  });
});
