import { Jsonify } from "type-fest";

import { View } from "../../../models/view/view";
import { Folder } from "../domain/folder";
import { ITreeNodeObject } from "../domain/tree-node";

export class FolderView implements View, ITreeNodeObject {
  id: string = "";
  name: string = "";
  icon?: string;
  revisionDate: Date;

  constructor(f?: Folder) {
    if (!f) {
      this.revisionDate = new Date();
      return;
    }

    this.id = f.id;
    this.revisionDate = f.revisionDate;
  }

  static fromJSON(obj: Jsonify<FolderView>) {
    const folderView = new FolderView();
    folderView.id = obj.id ?? "";
    folderView.name = obj.name ?? "";
    folderView.icon = obj.icon;
    if (obj.revisionDate != null) {
      folderView.revisionDate = new Date(obj.revisionDate);
    }
    return folderView;
  }
}
