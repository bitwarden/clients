import {
  EncString as SdkEncString,
  Folder as SdkFolder,
  FolderId as SdkFolderId,
} from "@bitwarden/sdk-internal";

import { asUuid } from "../../../platform/abstractions/sdk/sdk.service";
import { FOLDER_ENCRYPTED_FOLDERS } from "../../services/key-state/folder.state";
import { FolderData } from "../data/folder.data";

import { FolderRecordMapper } from "./folder-sdk-mapper";

describe("FolderRecordMapper", () => {
  const mapper = new FolderRecordMapper();

  const folderData = new FolderData({
    id: "6e6c3bb7-2c38-4e4b-8d3e-5a6f3b0b9a11",
    name: "2.AAAAAAAAAAAAAAAAAAAAAA==|AAAAAAAAAAAAAAAAAAAAAA==|AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
    revisionDate: "2026-01-01T00:00:00.000Z",
  });

  function makeSdkFolder(revisionDate: string): SdkFolder {
    return {
      id: asUuid<SdkFolderId>(folderData.id),
      name: folderData.name as SdkEncString,
      revisionDate,
    };
  }

  it("uses the encrypted folders state", () => {
    expect(mapper.userKeyDefinition()).toBe(FOLDER_ENCRYPTED_FOLDERS);
  });

  it("maps FolderData to an SDK folder", () => {
    expect(mapper.toSdk(folderData)).toEqual(makeSdkFolder(folderData.revisionDate));
  });

  it("maps an SDK folder to FolderData", () => {
    const result = mapper.fromSdk(makeSdkFolder(folderData.revisionDate));

    expect(result).toBeInstanceOf(FolderData);
    expect(result).toEqual(folderData);
  });

  it("round-trips through the SDK representation", () => {
    const result = mapper.fromSdk(mapper.toSdk(folderData));

    expect(result).toEqual(folderData);
    expect(result.id).toBe(folderData.id);
    expect(result.name).toBe(folderData.name);
    expect(result.revisionDate).toBe(folderData.revisionDate);
  });

  it("produces the same serialized form as the stored state", () => {
    // RepositoryRecord compares JSON.stringify output to detect when a write has landed.
    const stored = FolderData.fromJSON(JSON.parse(JSON.stringify(folderData)));

    expect(JSON.stringify(mapper.fromSdk(mapper.toSdk(folderData)))).toBe(JSON.stringify(stored));
  });

  it("normalizes a revision date the SDK serializes without milliseconds", () => {
    const result = mapper.fromSdk(makeSdkFolder("2026-01-01T00:00:00Z"));

    expect(result.revisionDate).toBe("2026-01-01T00:00:00.000Z");
  });
});
