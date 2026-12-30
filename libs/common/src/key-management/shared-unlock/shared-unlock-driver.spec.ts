import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { LockService, UnlockService } from "@bitwarden/unlock";

import { FakeStateProvider, mockAccountServiceWith } from "../../../spec";
import { AccountService } from "../../auth/abstractions/account.service";
import { AuthService } from "../../auth/abstractions/auth.service";
import { AuthenticationStatus } from "../../auth/enums/authentication-status";
import { EnvironmentService } from "../../platform/abstractions/environment.service";
import { PlatformUtilsService } from "../../platform/abstractions/platform-utils.service";
import { asUuid } from "../../platform/abstractions/sdk/sdk.service";
import { UserId } from "../../types/guid";
import { VaultTimeoutSettingsService } from "../vault-timeout/abstractions/vault-timeout-settings.service";

import { JsSharedUnlockDriver, LAST_MANUAL_LOCK } from "./shared-unlock-driver";

describe("JsSharedUnlockDriver", () => {
  const userId = "00000000-0000-0000-0000-000000000001" as UserId;
  const lockedAt = 1_700_000_000_000;

  const activeAt = 1_700_000_100_000;

  let accountService: MockProxy<AccountService>;
  let authService: MockProxy<AuthService>;
  let stateProvider: FakeStateProvider;
  let driver: JsSharedUnlockDriver;

  beforeEach(() => {
    accountService = mock<AccountService>();
    authService = mock<AuthService>();
    stateProvider = new FakeStateProvider(mockAccountServiceWith(userId));
    driver = new JsSharedUnlockDriver(
      accountService,
      mock<LockService>(),
      mock<UnlockService>(),
      mock<PlatformUtilsService>(),
      mock<VaultTimeoutSettingsService>(),
      mock<EnvironmentService>(),
      stateProvider,
      authService,
    );
  });

  describe("list_users", () => {
    const lockedUserId = "00000000-0000-0000-0000-000000000002" as UserId;
    const loggedOutUserId = "00000000-0000-0000-0000-000000000003" as UserId;

    it("returns locked and unlocked users, but not logged-out ones", async () => {
      authService.authStatuses$ = of({
        [userId]: AuthenticationStatus.Unlocked,
        [lockedUserId]: AuthenticationStatus.Locked,
        [loggedOutUserId]: AuthenticationStatus.LoggedOut,
      });

      await expect(driver.list_users()).resolves.toEqual([userId, lockedUserId]);
    });
  });

  describe("last manual lock", () => {
    it("returns undefined when nothing is persisted", async () => {
      await expect(driver.get_last_manual_lock(asUuid(userId))).resolves.toBeUndefined();
    });

    it("persists the date to user state", async () => {
      await driver.set_last_manual_lock(asUuid(userId), lockedAt);

      expect(
        stateProvider.singleUser.getFake(userId, LAST_MANUAL_LOCK).nextMock,
      ).toHaveBeenCalledWith(lockedAt);
    });

    it("returns the persisted date", async () => {
      await driver.set_last_manual_lock(asUuid(userId), lockedAt);

      await expect(driver.get_last_manual_lock(asUuid(userId))).resolves.toBe(lockedAt);
    });
  });

  describe("last activity", () => {
    it("returns undefined when the user has no recorded activity", async () => {
      accountService.accountActivity$ = of({} as Record<UserId, Date>);

      await expect(driver.get_last_activity(asUuid(userId))).resolves.toBeUndefined();
    });

    it("returns the user's activity in milliseconds", async () => {
      accountService.accountActivity$ = of({ [userId]: new Date(activeAt) } as Record<
        UserId,
        Date
      >);

      await expect(driver.get_last_activity(asUuid(userId))).resolves.toBe(activeAt);
    });

    it("records the activity reported by a peer", async () => {
      await driver.set_last_activity(asUuid(userId), activeAt);

      expect(accountService.setAccountActivity).toHaveBeenCalledWith(userId, new Date(activeAt));
    });
  });
});
