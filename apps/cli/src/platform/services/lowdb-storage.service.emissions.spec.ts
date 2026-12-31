import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import { mock } from "jest-mock-extended";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { itFollowsEmissionSpec } from "@bitwarden/storage-test-utils";

import { LowdbStorageService } from "./lowdb-storage.service";

describe("CLI storage emissions", () => {
  let dir: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "lowdb-emissions-"));
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  itFollowsEmissionSpec(
    "LowdbStorageService",
    async () => {
      const service = new LowdbStorageService(mock<LogService>(), null, dir, false, true);
      await service.init();
      return service;
    },
    // Stores null instead of removing the key.
    ["nullSave"],
  );
});
