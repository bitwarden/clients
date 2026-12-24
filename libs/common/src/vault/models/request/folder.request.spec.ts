// eslint-disable-next-line no-restricted-imports
import { EncString } from "@bitwarden/legacy-crypto";

import { Folder } from "../domain/folder";

import { FolderRequest } from "./folder.request";

describe("FolderRequest", () => {
  it("serializes only explicit icon changes", () => {
    const folder = new Folder();
    folder.name = new EncString("encrypted-name");

    expect(JSON.stringify(new FolderRequest(folder))).toBe('{"name":"encrypted-name"}');

    folder.icon = null;
    expect(JSON.stringify(new FolderRequest(folder))).toBe('{"name":"encrypted-name","icon":null}');

    folder.icon = new EncString("encrypted-icon");
    expect(JSON.stringify(new FolderRequest(folder))).toBe(
      '{"name":"encrypted-name","icon":"encrypted-icon"}',
    );
  });
});
