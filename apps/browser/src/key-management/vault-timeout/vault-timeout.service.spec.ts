import { mock, MockProxy } from "jest-mock-extended";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { LogoutService } from "@bitwarden/common/auth/logout";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout/abstractions/vault-timeout-settings.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ScheduledTaskNames, TaskSchedulerService } from "@bitwarden/common/platform/scheduling";
import { LockService } from "@bitwarden/unlock";

import { SafariApp } from "../../browser/safariApp";

import VaultTimeoutService from "./vault-timeout.service";

describe("VaultTimeoutService (browser)", () => {
  let taskSchedulerService: MockProxy<TaskSchedulerService>;
  let vaultTimeoutService: VaultTimeoutService;
  let sendMessageToAppSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, "log").mockImplementation();
    taskSchedulerService = mock<TaskSchedulerService>();
    vaultTimeoutService = new VaultTimeoutService(
      mock<AccountService>(),
      mock<PlatformUtilsService>(),
      mock<AuthService>(),
      mock<VaultTimeoutSettingsService>(),
      taskSchedulerService,
      mock<LogService>(),
      mock<LockService>(),
      mock<LogoutService>(),
    );
    jest.spyOn(vaultTimeoutService, "checkVaultTimeout").mockResolvedValue();
    sendMessageToAppSpy = jest.spyOn(SafariApp, "sendMessageToApp");
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("checkSafari", () => {
    it.each([
      ["TypeError", new TypeError("browser.runtime.sendNativeMessage is not a function")],
      ["ReferenceError", new ReferenceError("browser is not defined")],
    ])(
      "stops and falls back to the interval check when native messaging throws a %s",
      async (_, error) => {
        sendMessageToAppSpy.mockRejectedValue(error);

        await vaultTimeoutService.checkSafari();

        // One call, no retry, and the regular interval check has taken over.
        expect(sendMessageToAppSpy).toHaveBeenCalledTimes(1);
        expect(taskSchedulerService.setInterval).toHaveBeenCalledWith(
          ScheduledTaskNames.vaultTimeoutCheckInterval,
          10 * 1000,
        );
      },
    );

    it("waits 10 seconds before retrying when native messaging fails with any other error", async () => {
      // The second failure is a TypeError only to end the loop, so the test can finish.
      sendMessageToAppSpy
        .mockRejectedValueOnce(new Error("native app unavailable"))
        .mockRejectedValueOnce(new TypeError("stop the loop"));

      const checking = vaultTimeoutService.checkSafari();
      await jest.advanceTimersByTimeAsync(10 * 1000 - 1);
      expect(sendMessageToAppSpy).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1);
      await checking;
      expect(sendMessageToAppSpy).toHaveBeenCalledTimes(2);
    });
  });
});
