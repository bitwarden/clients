import { Jsonify } from "type-fest";

import { FolderResponse } from "../response/folder.response";

export class FolderData {
  id: string;
  name: string;
  icon?: string;
  revisionDate: string;

  constructor(response: Partial<FolderResponse>) {
    this.name = response.name ?? "";
    this.icon = response.icon ?? undefined;
    this.id = response.id ?? "";
    this.revisionDate = response.revisionDate ?? new Date().toISOString();
  }

  static fromJSON(obj: Jsonify<FolderData | null>) {
    if (obj == null) {
      return null;
    }
    return new FolderData({
      id: obj.id,
      name: obj.name,
      icon: obj.icon,
      revisionDate: obj.revisionDate,
    });
  }
}
