import { Folder } from "../domain/folder";

export class FolderRequest {
  name: string;
  icon?: string | null;

  constructor(folder: Folder) {
    if (folder.name?.encryptedString == null) {
      throw new Error("Folder name is required");
    }
    this.name = folder.name.encryptedString;
    this.icon = folder.icon === null ? null : folder.icon?.encryptedString;
  }
}
