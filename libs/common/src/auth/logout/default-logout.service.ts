import { LogService } from "@bitwarden/logging";

import { MessagingService } from "../../platform/abstractions/messaging.service";
import { SdkService } from "../../platform/abstractions/sdk/sdk.service";
import { UserId } from "../../types/guid";

import { LogoutReason } from "./logout-reason.type";
import { LogoutService, NewActiveUser } from "./logout.service";

export class DefaultLogoutService implements LogoutService {
  constructor(
    protected messagingService: MessagingService,
    protected logService: LogService,
    protected sdkService: SdkService,
  ) {}
  async logout(userId: UserId, logoutReason: LogoutReason): Promise<NewActiveUser | undefined> {
    this.logService.info("Logging out user %s for reason: %s", userId, logoutReason);
    // Log the user out of the SDK before broadcasting logout, so the SDK client holds none of
    // the user's keys while anything reacting to the logout runs.
    await this.sdkService.logout(userId);
    this.messagingService.send("logout", { userId, logoutReason });
    return undefined;
  }
}
