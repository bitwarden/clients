import { firstValueFrom } from "rxjs";

import { LogService } from "../../platform/abstractions/log.service";
import {
  PASSKEY_REVIEW_DISK_LOCAL,
  PASSKEY_REVIEW_MEMORY,
  StateProvider,
  UserKeyDefinition,
} from "../../platform/state";
import { UserId } from "../../types/guid";

import { PasskeyReviewApiService } from "./passkey-review-api.service";
import { PasskeyReviewTarget } from "./passkey-review-target";
import { PasskeyReviewService } from "./passkey-review.service";

const REMIND_LATER_DAYS = 7;

/**
 * The time after which the user can be prompted again. Kept after logout so that the reminder
 * applies to the next login on this client.
 */
// TODO: Confirm with product whether users also need a way to dismiss the prompt permanently.
export const PASSKEY_REVIEW_REMIND_AFTER = new UserKeyDefinition<Date>(
  PASSKEY_REVIEW_DISK_LOCAL,
  "remindAfter",
  {
    deserializer: (obj) => (obj != null ? new Date(obj) : null),
    clearOn: [],
  },
);

/**
 * Whether the client has already checked the user's passkeys since the user last unlocked. Memory
 * state, so that browser extension popups share it and it survives a popup closing.
 */
export const PASSKEY_REVIEW_CHECKED = new UserKeyDefinition<boolean>(
  PASSKEY_REVIEW_MEMORY,
  "checked",
  {
    deserializer: (obj) => obj,
    clearOn: ["lock", "logout"],
  },
);

export class DefaultPasskeyReviewService implements PasskeyReviewService {
  constructor(
    private passkeyReviewApiService: PasskeyReviewApiService,
    private stateProvider: StateProvider,
    private logService: LogService,
  ) {}

  async getReviewTarget(userId: UserId): Promise<PasskeyReviewTarget | null> {
    if (await this.reminderActive(userId)) {
      return null;
    }

    const checkedState = this.stateProvider.getUser(userId, PASSKEY_REVIEW_CHECKED);
    if (await firstValueFrom(checkedState.state$)) {
      return null;
    }
    // Set before the request, so that a failed request is not sent again in the same session.
    await checkedState.update(() => true);

    try {
      const status = await this.passkeyReviewApiService.getReviewStatus();
      if (status.loginCredentialsNeedReview) {
        return PasskeyReviewTarget.Login;
      }
      if (status.twoFactorCredentialsNeedReview) {
        return PasskeyReviewTarget.TwoFactor;
      }
      return null;
    } catch (e) {
      this.logService.error("[PasskeyReviewService] Failed to get the passkey review status.", e);
      return null;
    }
  }

  async remindLater(userId: UserId): Promise<void> {
    const remindAfter = new Date();
    remindAfter.setDate(remindAfter.getDate() + REMIND_LATER_DAYS);
    await this.stateProvider.getUser(userId, PASSKEY_REVIEW_REMIND_AFTER).update(() => remindAfter);
  }

  private async reminderActive(userId: UserId): Promise<boolean> {
    const remindAfter = await firstValueFrom(
      this.stateProvider.getUser(userId, PASSKEY_REVIEW_REMIND_AFTER).state$,
    );
    return remindAfter != null && remindAfter.getTime() > Date.now();
  }
}
