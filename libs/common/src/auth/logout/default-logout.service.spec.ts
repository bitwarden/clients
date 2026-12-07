import { MockProxy, mock } from "jest-mock-extended";

import { LogService } from "@bitwarden/logging";

import { MessagingService } from "../../platform/abstractions/messaging.service";
import { SdkService } from "../../platform/abstractions/sdk/sdk.service";
import { UserId } from "../../types/guid";

import { DefaultLogoutService } from "./default-logout.service";
import { LogoutReason } from "./logout-reason.type";
import { LogoutService } from "./logout.service";

describe("DefaultLogoutService", () => {
  let logoutService: LogoutService;
  let messagingService: MockProxy<MessagingService>;
  let logService: MockProxy<LogService>;
  let sdkService: MockProxy<SdkService>;

  beforeEach(() => {
    messagingService = mock<MessagingService>();
    logService = mock<LogService>();
    sdkService = mock<SdkService>();
    logoutService = new DefaultLogoutService(messagingService, logService, sdkService);
  });

  it("instantiates", () => {
    expect(logoutService).not.toBeFalsy();
  });

  describe("logout", () => {
    it("sends logout message with the provided reason", async () => {
      const userId = "1" as UserId;
      const logoutReason: LogoutReason = "vaultTimeout";

      await logoutService.logout(userId, logoutReason);

      expect(messagingService.send).toHaveBeenCalledWith("logout", { userId, logoutReason });
    });

    it("locks the SDK client, without disposing it, before sending the logout message", async () => {
      const userId = "1" as UserId;
      let locked = false;
      let lockedBeforeSend = false;
      sdkService.lock.mockImplementation(async () => {
        await Promise.resolve();
        locked = true;
      });
      messagingService.send.mockImplementation(() => {
        lockedBeforeSend = locked;
      });

      await logoutService.logout(userId, "userInitiated");

      expect(sdkService.lock).toHaveBeenCalledWith(userId);
      expect(lockedBeforeSend).toBe(true);
      expect(sdkService.logout).not.toHaveBeenCalled();
    });

    it("logs an info message with the user id and reason", async () => {
      const userId = "1" as UserId;
      const logoutReason: LogoutReason = "userInitiated";

      await logoutService.logout(userId, logoutReason);

      expect(logService.info).toHaveBeenCalledWith(
        "Logging out user %s for reason: %s",
        userId,
        logoutReason,
      );
    });
  });
});
