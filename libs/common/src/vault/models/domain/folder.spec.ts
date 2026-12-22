import { mock, MockProxy } from "jest-mock-extended";

// eslint-disable-next-line no-restricted-imports
import { EncryptService, EncString } from "@bitwarden/legacy-crypto";

import {
  makeEncString,
  makeSymmetricCryptoKey,
  mockContainerService,
  mockEnc,
  mockFromJson,
} from "../../../../spec";
import { FolderData } from "../../models/data/folder.data";
import { Folder } from "../../models/domain/folder";

describe("Folder", () => {
  let data: FolderData;

  beforeEach(() => {
    data = {
      id: "id",
      name: "encName",
      revisionDate: "2022-01-31T12:00:00.000Z",
    };
    mockContainerService();
  });

  it("Convert", () => {
    const field = new Folder(data);

    expect(field).toEqual({
      id: "id",
      name: { encryptedString: "encName", encryptionType: 0 },
      revisionDate: new Date("2022-01-31T12:00:00.000Z"),
    });
  });

  it("Decrypt", async () => {
    const folder = new Folder();
    folder.id = "id";
    folder.name = mockEnc("encName");
    folder.revisionDate = new Date("2022-01-31T12:00:00.000Z");

    const view = await folder.decrypt(null);

    expect(view).toEqual({
      id: "id",
      name: "encName",
      revisionDate: new Date("2022-01-31T12:00:00.000Z"),
    });
  });

  describe("constructor", () => {
    it("initializes properties from FolderData", () => {
      const revisionDate = new Date("2022-08-04T01:06:40.441Z");
      const folder = new Folder({
        id: "id",
        name: "name",
        revisionDate: revisionDate.toISOString(),
      });

      expect(folder.id).toBe("id");
      expect(folder.revisionDate).toEqual(revisionDate);
      expect(folder.name).toBeInstanceOf(EncString);
      expect((folder.name as EncString).encryptedString).toBe("name");
    });

    it("initializes empty properties when no FolderData is provided", () => {
      const folder = new Folder();

      expect(folder.id).toBe("");
      expect(folder.name).toBeInstanceOf(EncString);
      expect(folder.revisionDate).toBeInstanceOf(Date);
    });
  });

  describe("fromJSON", () => {
    jest.spyOn(EncString, "fromJSON").mockImplementation(mockFromJson);

    it("initializes nested objects", () => {
      const revisionDate = new Date("2022-08-04T01:06:40.441Z");
      const actual = Folder.fromJSON({
        revisionDate: revisionDate.toISOString(),
        name: "name",
        id: "id",
      });

      expect(actual?.id).toBe("id");
      expect(actual?.revisionDate).toEqual(revisionDate);
      expect(actual?.name).toBe("name_fromJSON");
    });
  });

  describe("SDK conversion", () => {
    const sdkData: FolderData = {
      id: "6e6c3bb7-2c38-4e4b-8d3e-5a6f3b0b9a11",
      name: "2.AAAAAAAAAAAAAAAAAAAAAA==|AAAAAAAAAAAAAAAAAAAAAA==|AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
      revisionDate: "2022-01-31T12:00:00.000Z",
    };

    it("toSdkFolder maps id, name and revision date", () => {
      const sdkFolder = new Folder(sdkData).toSdkFolder();

      expect(sdkFolder).toEqual({
        id: sdkData.id,
        name: sdkData.name,
        revisionDate: sdkData.revisionDate,
      });
    });

    it("toSdkFolder leaves the id undefined when the folder has none", () => {
      const folder = new Folder({ ...sdkData, id: "" });

      expect(folder.toSdkFolder().id).toBeUndefined();
    });

    it("fromSdkFolder returns undefined for a missing SDK folder", () => {
      expect(Folder.fromSdkFolder(undefined)).toBeUndefined();
    });

    it("round-trips through the SDK representation", () => {
      const folder = new Folder(sdkData);

      const actual = Folder.fromSdkFolder(folder.toSdkFolder());

      expect(actual).toEqual(folder);
      expect(actual?.toFolderData()).toEqual(sdkData);
    });
  });

  describe("toFolderData", () => {
    it("serializes the encrypted name and revision date", () => {
      const folder = new Folder(data);

      const actual = folder.toFolderData();

      expect(actual).toBeInstanceOf(FolderData);
      expect(actual).toEqual(data);
    });
  });

  describe("decryptWithKey", () => {
    let encryptService: MockProxy<EncryptService>;
    const key = makeSymmetricCryptoKey(64);

    beforeEach(() => {
      encryptService = mock<EncryptService>();
      // Platform code is not migrated yet
      encryptService.decryptString.mockImplementation((_value, _key) => {
        return Promise.resolve("encName");
      });
    });

    it("decrypts the name", async () => {
      const folder = new Folder();
      folder.name = makeEncString("encName");

      const view = await folder.decryptWithKey(key, encryptService);

      expect(view.name).toBe("encName");
    });

    it("assigns the folder id and revision date", async () => {
      const folder = new Folder();
      folder.id = "id";
      folder.revisionDate = new Date("2022-01-31T12:00:00.000Z");

      const view = await folder.decryptWithKey(key, encryptService);

      expect(view).toEqual(
        expect.objectContaining({
          id: "id",
          revisionDate: new Date("2022-01-31T12:00:00.000Z"),
        }),
      );
    });
  });
});
