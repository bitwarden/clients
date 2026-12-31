import { itFollowsEmissionSpec } from "@bitwarden/storage-test-utils";

import { HtmlStorageService } from "./html-storage.service";

describe("web storage emissions", () => {
  itFollowsEmissionSpec("HtmlStorageService", () => new HtmlStorageService());
});
