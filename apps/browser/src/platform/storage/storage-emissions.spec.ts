/**
 * need to update test environment so structuredClone works appropriately
 * @jest-environment ../../libs/shared/test.environment.ts
 */

import { mock } from "jest-mock-extended";

import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { FakeStorageService, makeSymmetricCryptoKey } from "@bitwarden/common/spec";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, EncString, KeyGenerationService } from "@bitwarden/legacy-crypto";
import { LogService } from "@bitwarden/logging";
import { itFollowsEmissionSpec } from "@bitwarden/storage-test-utils";

import { mockPorts } from "../../../spec/mock-port.spec-util";
import BrowserLocalStorageService from "../services/browser-local-storage.service";
import { LocalBackedSessionStorageService } from "../services/local-backed-session-storage.service";

import { BackgroundMemoryStorageService } from "./background-memory-storage.service";
import { ForegroundMemoryStorageService } from "./foreground-memory-storage.service";

function createLocalBacked() {
  const encryptService = mock<EncryptService>();
  encryptService.encryptString.mockResolvedValue(new EncString("encrypted"));

  return new LocalBackedSessionStorageService(
    new FakeStorageService({ "session-key": makeSymmetricCryptoKey() }),
    mock<BrowserLocalStorageService>(),
    mock<KeyGenerationService>(),
    encryptService,
    mock<PlatformUtilsService>(),
    mock<LogService>(),
  );
}

// Services over chrome.storage emit what the browser reports. They run the same contract in real
// browsers, see e2e/playwright/tests/storage/chrome-storage-emissions.e2e.ts.
describe("browser storage emissions", () => {
  beforeEach(() => {
    mockPorts();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  // MV2 "memory" and "memory-large-object".
  itFollowsEmissionSpec(
    "BackgroundMemoryStorageService",
    () => new BackgroundMemoryStorageService(mock<LogService>()),
  );
  itFollowsEmissionSpec("ForegroundMemoryStorageService", () => {
    new BackgroundMemoryStorageService(mock<LogService>());
    return new ForegroundMemoryStorageService();
  });

  // MV3 "memory-large-object".
  itFollowsEmissionSpec("LocalBackedSessionStorageService", createLocalBacked);
});
