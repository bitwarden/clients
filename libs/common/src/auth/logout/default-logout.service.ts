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
    // Clear the SDK client's keys before the user's state is cleared. The client itself stays
    // available to logout cleanup, and is disposed when the access token is removed.
    await this.sdkService.lock(userId);
    this.messagingService.send("logout", { userId, logoutReason });
    return undefined;
  }
}
