// @ts-strict-ignore
import { mock } from "jest-mock-extended";
import { Observable, of } from "rxjs";

import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { Response } from "../models/response";

import { GetCommand } from "./get.command";

describe("GetCommand", () => {
  let command: GetCommand;

  beforeEach(() => {
    // The template objects do not touch any injected service.
    command = new (GetCommand as any)(...new Array(16).fill(null).map(() => mock()));
  });

  describe("template aliases", () => {
    it.each([
      ["folder", "my-folder"],
      ["collection", "shared-folder"],
      ["item-collections", "item-shared-folders"],
      ["org-collection", "org-shared-folder"],
    ])("returns the same template for %s and %s", async (original, alias) => {
      const expected = await command.run("template", original, {});
      const actual = await command.run("template", alias, {});

      expect(expected.success).toBe(true);
      expect(actual.success).toBe(true);
      expect(actual.data).toEqual(expected.data);
    });
  });

  describe("attachment lookup", () => {
    const itemId = "11111111-1111-4111-8111-111111111111";

    function setup(firstName: string | undefined, firstId = "def") {
      const cipher = Object.assign(new CipherView(), {
        id: itemId,
        attachments: [
          { id: firstId, fileName: firstName },
          { id: "abc", fileName: "notes.txt" },
        ],
      });
      Object.assign(command["accountService"], { activeAccount$: of({ id: "user-1" }) });
      jest.spyOn(command["cipherService"], "get").mockResolvedValue(mock());
      jest.spyOn(command["cipherService"], "decrypt").mockResolvedValue(cipher);
      jest
        .spyOn(command["accountProfileService"], "hasPremiumFromAnySource$")
        .mockReturnValue(of(true));
      const download = jest
        .spyOn(command["apiService"], "getAttachmentData")
        .mockResolvedValue(mock());
      command["saveAttachmentToFile"] = jest.fn().mockResolvedValue(Response.success());
      return download;
    }

    it.each([
      ["def", "photo.jpg", "def"],
      ["def", undefined, "def"],
      ["ABC", "ABC", "abc"],
      ["ABC", "copy-abc", "abc"],
      ["NOTES.TXT", "copy-notes.txt", "abc"],
      ["notes", "photo.jpg", "abc"],
    ])("selects %s with first filename %s", async (query, firstName, expectedId) => {
      const download = setup(firstName);

      const result = await command.run("attachment", query, { itemid: itemId });

      expect(result.success).toBe(true);
      expect(download).toHaveBeenCalledWith(itemId, expectedId);
    });

    it("preserves the original attachment ID when matching case-insensitively", async () => {
      const download = setup("photo.jpg", "dEf");

      const result = await command.run("attachment", "DeF", { itemid: itemId });

      expect(result.success).toBe(true);
      expect(download).toHaveBeenCalledWith(itemId, "dEf");
    });

    it.each([
      ["notes", "copy-notes.txt", "More than one result"],
      ["notes.txt", "notes.txt", "More than one result"],
      ["absent", "photo.jpg", "was not found"],
    ])(
      "reports a lookup error for %s with sibling filename %s",
      async (query, otherName, message) => {
        const download = setup(otherName);

        const result = await command.run("attachment", query, { itemid: itemId });

        expect(result.success).toBe(false);
        expect(result.message).toContain(message);
        expect(download).not.toHaveBeenCalled();
      },
    );
  });

  describe("item lookup by search term", () => {
    const listViews = [
      { id: "c1", name: "Alpha", type: { login: {} } },
      { id: "c2", name: "Beta", type: { login: {} } },
      { id: "c3", name: "Alpha trashed", type: { login: {} }, deletedDate: "2024-01-01" },
    ];

    function build(listViews$: Observable<unknown>) {
      const alpha = Object.assign(new CipherView(), { id: "c1", name: "Alpha" });
      const cipherService = {
        cipherListViews$: jest.fn().mockReturnValue(listViews$),
        getAllDecrypted: jest.fn().mockResolvedValue([alpha]),
        getAllDecryptedForIds: jest.fn().mockResolvedValue([alpha]),
      };
      const searchService = {
        searchCiphersBasic: jest
          .fn()
          .mockImplementation((ciphers: any[], query: string) =>
            ciphers.filter((c) => c.name.toLowerCase().includes(query)),
          ),
      };
      const args: any[] = new Array(16).fill(null).map(() => mock());
      args[0] = cipherService;
      args[8] = searchService;
      const getCommand = new (GetCommand as any)(...args);

      return { cipherService, getCommand };
    }

    it("decrypts only the matching ciphers", async () => {
      const { cipherService, getCommand } = build(of(listViews));

      await getCommand["getCipherView"]("alpha", "user-1");

      expect(cipherService.getAllDecrypted).not.toHaveBeenCalled();
      expect(cipherService.getAllDecryptedForIds).toHaveBeenCalledWith("user-1", ["c1"]);
    });

    // A failed write clears the stream and nothing re-emits it, so waiting would hang.
    it("decrypts directly when the list views were cleared", async () => {
      const { cipherService, getCommand } = build(of(null));

      const result = await getCommand["getCipherView"]("alpha", "user-1");

      expect(cipherService.getAllDecrypted).toHaveBeenCalledWith("user-1");
      expect(cipherService.getAllDecryptedForIds).not.toHaveBeenCalled();
      expect(result.id).toBe("c1");
    });
  });
});
