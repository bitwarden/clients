import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { StateProvider } from "@bitwarden/state";
import { LockSource } from "@bitwarden/unlock";

import {
  decideNotice,
  VAULT_TIMEOUT_NOTICE_TTL_MS,
  VaultTimeoutNotice,
  VaultTimeoutNoticeService,
} from "./vault-timeout-notice.service";

describe("decideNotice", () => {
  const userId = "user-1" as UserId;
  const otherUserId = "user-2" as UserId;
  const now = 1_000_000_000;
  const lock: VaultTimeoutNotice = { userId, action: "lock", at: now - 1000 };
  const logout: VaultTimeoutNotice = { userId, action: "logout", at: now - 1000 };

  it("has nothing to show without a notice", () => {
    expect(decideNotice(null, { userId, status: AuthenticationStatus.Locked }, now)).toEqual({
      show: null,
      keep: false,
    });
  });

  describe("lock", () => {
    it("shows to the locked user", () => {
      const viewer = { userId, status: AuthenticationStatus.Locked };

      expect(decideNotice(lock, viewer, now)).toEqual({ show: "lock", keep: false });
    });

    it("clears silently when the user is already unlocked", () => {
      const viewer = { userId, status: AuthenticationStatus.Unlocked };

      expect(decideNotice(lock, viewer, now)).toEqual({ show: null, keep: false });
    });

    it("never shows to a different active account, and keeps it for the right one", () => {
      const viewer = { userId: otherUserId, status: AuthenticationStatus.Locked };

      expect(decideNotice(lock, viewer, now)).toEqual({ show: null, keep: true });
    });

    it("never shows when no account is active, and keeps it", () => {
      const viewer = { userId: null, status: null };

      expect(decideNotice(lock, viewer, now)).toEqual({ show: null, keep: true });
    });
  });

  describe("logout", () => {
    it("shows when no account is active", () => {
      const viewer = { userId: null, status: null };

      expect(decideNotice(logout, viewer, now)).toEqual({ show: "logout", keep: false });
    });

    it("clears silently when any account is active", () => {
      const viewer = { userId: otherUserId, status: AuthenticationStatus.Unlocked };

      expect(decideNotice(logout, viewer, now)).toEqual({ show: null, keep: false });
    });
  });

  it.each(["lock", "logout"] as const)("clears a %s notice older than the lifetime", (action) => {
    const old = { userId, action, at: now - VAULT_TIMEOUT_NOTICE_TTL_MS - 1 };
    const viewer = {
      userId: action === "lock" ? userId : null,
      status: AuthenticationStatus.Locked,
    };

    expect(decideNotice(old, viewer, now)).toEqual({ show: null, keep: false });
  });

  it("clears a notice dated in the future", () => {
    const future = { userId, action: "lock" as const, at: now + 1000 };
    const viewer = { userId, status: AuthenticationStatus.Locked };

    expect(decideNotice(future, viewer, now)).toEqual({ show: null, keep: false });
  });
});

describe("VaultTimeoutNoticeService", () => {
  const userId = "user-1" as UserId;
  const locked = { userId, status: AuthenticationStatus.Locked };
  let service: VaultTimeoutNoticeService;

  beforeEach(() => {
    service = new VaultTimeoutNoticeService(new FakeStateProvider(mockAccountServiceWith(userId)));
  });

  describe("what is recorded", () => {
    it("records a vault timeout lock", async () => {
      await service.recordLock(userId, LockSource.VaultTimeout);

      expect(await service.take(locked)).toBe("lock");
    });

    it.each([LockSource.Manual, LockSource.SharedUnlock])(
      "records nothing for a %s lock",
      async (source) => {
        await service.recordLock(userId, source);

        expect(await service.take(locked)).toBeNull();
      },
    );

    it("records a vault timeout logout", async () => {
      await service.recordLogout(userId, "vaultTimeout");

      expect(await service.take({ userId: null, status: null })).toBe("logout");
    });

    it.each(["userInitiated", "sessionExpired", "invalidSecurityStamp"] as const)(
      "records nothing for a %s logout",
      async (reason) => {
        await service.recordLogout(userId, reason);

        expect(await service.take({ userId: null, status: null })).toBeNull();
      },
    );
  });

  describe("take", () => {
    it("shows once", async () => {
      await service.recordLock(userId, LockSource.VaultTimeout);

      expect(await service.take(locked)).toBe("lock");
      expect(await service.take(locked)).toBeNull();
    });

    it("keeps a lock notice through a different account's popup, then shows it to the right one", async () => {
      await service.recordLock(userId, LockSource.VaultTimeout);

      const other = { userId: "user-2" as UserId, status: AuthenticationStatus.Locked };
      expect(await service.take(other)).toBeNull();
      expect(await service.take(locked)).toBe("lock");
    });

    it("drops a notice older than the lifetime without showing it", async () => {
      await service.recordLock(userId, LockSource.VaultTimeout);

      const later = Date.now() + VAULT_TIMEOUT_NOTICE_TTL_MS + 1000;
      expect(await service.take(locked, later)).toBeNull();
      expect(await service.take(locked)).toBeNull();
    });

    it("does nothing when nothing was recorded", async () => {
      expect(await service.take(locked)).toBeNull();
    });
  });

  describe("a lock or logout is never held up", () => {
    const stateProviderWith = (update: jest.Mock) =>
      ({ getGlobal: () => ({ update }) }) as unknown as StateProvider;

    afterEach(() => {
      jest.useRealTimers();
    });

    it("resolves when the write fails", async () => {
      const failing = new VaultTimeoutNoticeService(
        stateProviderWith(jest.fn().mockRejectedValue(new Error("write failed"))),
      );

      await expect(failing.recordLock(userId, LockSource.VaultTimeout)).resolves.toBeUndefined();
      await expect(failing.recordLogout(userId, "vaultTimeout")).resolves.toBeUndefined();
    });

    it("resolves after a short wait when the write hangs", async () => {
      jest.useFakeTimers();
      const hanging = new VaultTimeoutNoticeService(
        stateProviderWith(jest.fn().mockReturnValue(new Promise(() => {}))),
      );

      let resolved = false;
      const pending = hanging.recordLock(userId, LockSource.VaultTimeout).then(() => {
        resolved = true;
      });

      await jest.advanceTimersByTimeAsync(999);
      expect(resolved).toBe(false);

      await jest.advanceTimersByTimeAsync(1);
      await pending;
      expect(resolved).toBe(true);
    });
  });
});
