import { firstValueFrom } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserId } from "@bitwarden/common/types/guid";

import { AutomationCapability } from "../automation-capability";

/** Reads and overwrites the last activity of known accounts, which the vault timeout runs against. */
export class ActivityCapability extends AutomationCapability {
  readonly automationName = "activity";

  constructor(private accountService: AccountService) {
    super();
  }

  /** Last activity of every account, in milliseconds since the Unix epoch. */
  async list(): Promise<Record<UserId, number>> {
    const activity = await firstValueFrom(this.accountService.accountActivity$);

    return Object.fromEntries(
      Object.entries(activity).map(([userId, date]) => [userId, date.getTime()]),
    ) as Record<UserId, number>;
  }

  /** Overwrites a user's last activity, e.g. to age an account past its timeout. */
  async set(userId: UserId, activeAt: number): Promise<void> {
    await this.accountService.setAccountActivity(userId, new Date(activeAt));
  }
}
