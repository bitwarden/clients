import { Folder as SdkFolder } from "@bitwarden/sdk-internal";

import { SdkRecordMapper } from "../../../platform/services/sdk/client-managed-state";
import { UserKeyDefinition } from "../../../platform/state";
import { FOLDER_ENCRYPTED_FOLDERS } from "../../services/key-state/folder.state";
import { FolderData } from "../data/folder.data";

import { Folder } from "./folder";

/**
 * Bridges the client's `FOLDER_ENCRYPTED_FOLDERS` state to the SDK's folder repository so the SDK
 * can read/write folders from the same state legacy sync already populates.
 */
export class FolderRecordMapper implements SdkRecordMapper<FolderData, SdkFolder> {
  userKeyDefinition(): UserKeyDefinition<Record<string, FolderData>> {
    return FOLDER_ENCRYPTED_FOLDERS;
  }

  toSdk(value: FolderData): SdkFolder {
    return new Folder(value).toSdkFolder();
  }

  fromSdk(value: SdkFolder): FolderData {
    const folder = Folder.fromSdkFolder(value);
    return folder!.toFolderData();
  }
}
