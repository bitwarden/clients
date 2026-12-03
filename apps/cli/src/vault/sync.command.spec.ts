import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { StampChangedError, SyncService } from "@bitwarden/common/platform/sync";

import { SyncCommand } from "./sync.command";

describe("SyncCommand", () => {
  let syncService: MockProxy<SyncService>;
  let logService: MockProxy<LogService>;
  let sut: SyncCommand;

  beforeEach(() => {
    syncService = mock();
    logService = mock();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);
    sut = new SyncCommand(syncService, i18nService, logService);
  });

  it("returns success when the sync completes", async () => {
    syncService.fullSync.mockResolvedValue(true);

    const response = await sut.run({});

    expect(response.success).toBe(true);
  });

  it.each([
    {
      description: "the security stamp changed",
      error: new StampChangedError(),
      key: "syncFailedAccountChanged",
    },
    {
      description: "the sync response is malformed",
      error: new TypeError("Cannot read properties of undefined (reading 'id')"),
      key: "syncFailedServerUnreachable",
    },
  ])(
    "returns the $key copy and logs the detail at debug level when $description",
    async ({ error, key }) => {
      syncService.fullSync.mockRejectedValue(error);

      const response = await sut.run({});

      expect(response.success).toBe(false);
      expect(response.message).toBe(key);
      expect(logService.debug).toHaveBeenCalledWith(expect.stringContaining(error.message));
    },
  );
});
