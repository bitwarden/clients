import { Jsonify } from "type-fest";

// eslint-disable-next-line no-restricted-imports
import { EncryptService, EncString, SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import { Folder as SdkFolder, FolderId as SdkFolderId } from "@bitwarden/sdk-internal";

import { asUuid, uuidAsString } from "../../../platform/abstractions/sdk/sdk.service";
import Domain from "../../../platform/models/domain/domain-base";
import { FolderData } from "../data/folder.data";
import { FolderView } from "../view/folder.view";

export class Folder extends Domain {
  id: string = "";
  name: EncString = new EncString("");
  revisionDate: Date = new Date();

  constructor(obj?: FolderData) {
    super();
    if (obj == null) {
      return;
    }

    this.id = obj.id;
    this.name = new EncString(obj.name);
    this.revisionDate = new Date(obj.revisionDate);
  }

  decrypt(key: SymmetricCryptoKey): Promise<FolderView> {
    return this.decryptObj<Folder, FolderView>(this, new FolderView(this), ["name"], key);
  }

  async decryptWithKey(
    key: SymmetricCryptoKey,
    encryptService: EncryptService,
  ): Promise<FolderView> {
    const folderView = new FolderView();
    folderView.id = this.id;
    folderView.revisionDate = this.revisionDate;
    try {
      folderView.name = await encryptService.decryptString(this.name, key);
    } catch (e) {
      // Note: This should be replaced by the owning team with appropriate, domain-specific behavior.
      // eslint-disable-next-line no-console
      console.error("[Folder] Error decrypting folder", e);
      throw e;
    }
    return folderView;
  }

  static fromJSON(obj: Jsonify<Folder>) {
    if (obj == null) {
      return null;
    }

    const folder = new Folder();
    folder.id = obj.id;
    folder.name = EncString.fromJSON(obj.name);
    folder.revisionDate = new Date(obj.revisionDate);
    return folder;
  }

  toFolderData(): FolderData {
    return new FolderData({
      id: this.id,
      name: this.name.toJSON(),
      revisionDate: this.revisionDate.toISOString(),
    });
  }

  /**
   * Maps Folder to SDK format.
   *
   * @returns {SdkFolder} The SDK folder object.
   */
  toSdkFolder(): SdkFolder {
    return {
      id: this.id ? asUuid<SdkFolderId>(this.id) : undefined,
      name: this.name.toSdk(),
      revisionDate: this.revisionDate.toISOString(),
    };
  }

  /**
   * Maps an SDK Folder object to a Folder
   * @param sdkFolder - The SDK Folder object
   */
  static fromSdkFolder(sdkFolder?: SdkFolder): Folder | undefined {
    if (sdkFolder == null) {
      return undefined;
    }

    const folder = new Folder();
    folder.id = sdkFolder.id ? uuidAsString(sdkFolder.id) : "";
    folder.name = new EncString(sdkFolder.name);
    folder.revisionDate = new Date(sdkFolder.revisionDate);
    return folder;
  }
}
