import { mock, MockProxy } from "jest-mock-extended";
import { firstValueFrom } from "rxjs";

import { FakeStateProvider, mockAccountServiceWith } from "../../../spec";
import { LogService } from "../../platform/abstractions/log.service";
import { UserId } from "../../types/guid";

import {
  DefaultPasskeyReviewService,
  PASSKEY_REVIEW_CHECKED,
  PASSKEY_REVIEW_REMIND_AFTER,
} from "./default-passkey-review.service";
import { PasskeyReviewApiService } from "./passkey-review-api.service";
import { PasskeyReviewTarget } from "./passkey-review-target";
import { WebAuthnCredentialReviewStatusResponse } from "./webauthn-credential-review-status.response";

const userId = "user-id" as UserId;
const now = new Date("2026-12-10T12:00:00Z");
const dayMs = 24 * 60 * 60 * 1000;

function reviewStatus(login: boolean, twoFactor: boolean) {
  return new WebAuthnCredentialReviewStatusResponse({
    LoginCredentialsNeedReview: login,
    TwoFactorCredentialsNeedReview: twoFactor,
  });
}

describe("DefaultPasskeyReviewService", () => {
  let apiService: MockProxy<PasskeyReviewApiService>;
  let logService: MockProxy<LogService>;
  let stateProvider: FakeStateProvider;
  let service: DefaultPasskeyReviewService;

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(now);
    apiService = mock<PasskeyReviewApiService>();
    logService = mock<LogService>();
    stateProvider = new FakeStateProvider(mockAccountServiceWith(userId));
    service = new DefaultPasskeyReviewService(apiService, stateProvider, logService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe("getReviewTarget", () => {
    it.each([
      { login: true, twoFactor: false, expected: PasskeyReviewTarget.Login },
      { login: false, twoFactor: true, expected: PasskeyReviewTarget.TwoFactor },
      { login: true, twoFactor: true, expected: PasskeyReviewTarget.Login },
      { login: false, twoFactor: false, expected: null },
    ])(
      "returns $expected when login review is $login and 2FA review is $twoFactor",
      async ({ login, twoFactor, expected }) => {
        apiService.getReviewStatus.mockResolvedValue(reviewStatus(login, twoFactor));

        await expect(service.getReviewTarget(userId)).resolves.toBe(expected);
      },
    );

    it("asks the server only once per session", async () => {
      apiService.getReviewStatus.mockResolvedValue(reviewStatus(true, false));

      await expect(service.getReviewTarget(userId)).resolves.toBe(PasskeyReviewTarget.Login);
      await expect(service.getReviewTarget(userId)).resolves.toBeNull();

      expect(apiService.getReviewStatus).toHaveBeenCalledTimes(1);
    });

    it("asks the server again after the checked flag is cleared", async () => {
      apiService.getReviewStatus.mockResolvedValue(reviewStatus(true, false));
      await service.getReviewTarget(userId);

      await stateProvider.getUser(userId, PASSKEY_REVIEW_CHECKED).update(() => null);

      await expect(service.getReviewTarget(userId)).resolves.toBe(PasskeyReviewTarget.Login);
      expect(apiService.getReviewStatus).toHaveBeenCalledTimes(2);
    });

    it("returns null and does not retry in the same session when the request fails", async () => {
      apiService.getReviewStatus.mockRejectedValue(new Error("Not found"));

      await expect(service.getReviewTarget(userId)).resolves.toBeNull();
      await expect(service.getReviewTarget(userId)).resolves.toBeNull();

      expect(apiService.getReviewStatus).toHaveBeenCalledTimes(1);
      expect(logService.error).toHaveBeenCalled();
    });

    it("returns null without asking the server while a reminder is active", async () => {
      await stateProvider
        .getUser(userId, PASSKEY_REVIEW_REMIND_AFTER)
        .update(() => new Date(now.getTime() + 1000));

      await expect(service.getReviewTarget(userId)).resolves.toBeNull();

      expect(apiService.getReviewStatus).not.toHaveBeenCalled();
    });

    it("asks the server after a reminder has ended", async () => {
      apiService.getReviewStatus.mockResolvedValue(reviewStatus(false, true));
      await stateProvider
        .getUser(userId, PASSKEY_REVIEW_REMIND_AFTER)
        .update(() => new Date(now.getTime() - 1000));

      await expect(service.getReviewTarget(userId)).resolves.toBe(PasskeyReviewTarget.TwoFactor);
    });
  });

  describe("remindLater", () => {
    it("saves a reminder that ends in 7 days", async () => {
      await service.remindLater(userId);

      const remindAfter = await firstValueFrom(
        stateProvider.getUser(userId, PASSKEY_REVIEW_REMIND_AFTER).state$,
      );
      expect(remindAfter?.getTime()).toBe(now.getTime() + 7 * dayMs);
    });

    it("stops prompts until the reminder ends", async () => {
      apiService.getReviewStatus.mockResolvedValue(reviewStatus(true, false));
      await service.remindLater(userId);

      jest.setSystemTime(now.getTime() + 7 * dayMs - 1);
      await expect(service.getReviewTarget(userId)).resolves.toBeNull();

      jest.setSystemTime(now.getTime() + 7 * dayMs + 1);
      await expect(service.getReviewTarget(userId)).resolves.toBe(PasskeyReviewTarget.Login);
    });
  });
});
