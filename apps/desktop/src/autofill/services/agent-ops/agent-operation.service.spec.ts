import { readFileSync } from "fs";
import { join } from "path";

import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { UserId } from "@bitwarden/common/types/guid";
import { ToastService } from "@bitwarden/components";
import { LockService, LockSource } from "@bitwarden/unlock";

import { AgentOperationRequestKind, AgentRequest } from "../../models/agent-request";

import { AgentOperation } from "./agent-operation";
import { AgentOperationService } from "./agent-operation.service";
import { sessionOperations, SYNC_MIN_INTERVAL_MS } from "./session.operations";

describe("AgentOperationService", () => {
  let service: AgentOperationService;
  let status: AuthenticationStatus;
  let lastSync: Date | null;
  let failure: Error | undefined;
  const logService = mock<LogService>();
  const lockService = mock<LockService>();
  const toastService = mock<ToastService>();
  const i18nService = mock<I18nService>();
  const vaultTimeoutSettingsService = mock<VaultTimeoutSettingsService>();
  const fullSync = jest.fn<Promise<boolean>, [boolean]>();
  const userId = "user-1" as UserId;
  const signal = new AbortController().signal;
  const tierOn = async () => true;
  let queued: Array<() => Promise<void>>;
  const afterReply = (action: () => Promise<void>): void => {
    queued.push(action);
  };
  const flushAfterReply = async () => {
    for (const action of queued.splice(0)) {
      await action();
    }
  };

  const request = (op: string, args: unknown = {}): AgentRequest<AgentOperationRequestKind> => ({
    requestId: 1,
    kind: { type: "operation", op, argsJson: JSON.stringify(args) },
    requester: { app: { pid: 1, name: "agent" }, chain: [], bundledCli: false },
    deadline: Date.now() + 60_000,
  });

  beforeEach(() => {
    queued = [];
    status = AuthenticationStatus.Unlocked;
    lastSync = null;
    failure = undefined;
    jest.clearAllMocks();
    jest.useRealTimers();
    vaultTimeoutSettingsService.canLock.mockResolvedValue(true);
    i18nService.t.mockImplementation((key: string) => key);
    fullSync.mockResolvedValue(true);
    TestBed.configureTestingModule({
      providers: [
        { provide: LogService, useValue: logService },
        {
          provide: AuthService,
          useValue: {
            get activeAccountStatus$() {
              if (failure != null) {
                throw failure;
              }
              return of(status);
            },
          },
        },
        { provide: SyncService, useValue: { lastSync$: () => of(lastSync), fullSync } },
        { provide: LockService, useValue: lockService },
        { provide: ToastService, useValue: toastService },
        { provide: I18nService, useValue: i18nService },
        { provide: VaultTimeoutSettingsService, useValue: vaultTimeoutSettingsService },
      ],
    });
    service = TestBed.inject(AgentOperationService);
  });

  it("reports the tier of a registered operation and none for an unknown one", () => {
    expect(service.tierOf("status")).toBe("session");
    expect(service.tierOf("no-such-operation")).toBeUndefined();
  });

  it("registers status as an operation that answers while locked", () => {
    expect(service.requiresUnlock("status")).toBe(false);
  });

  it("makes an unknown operation wait for an unlock", () => {
    expect(service.requiresUnlock("nope")).toBe(true);
  });

  describe("status", () => {
    it.each([
      [AuthenticationStatus.Unlocked, false],
      [AuthenticationStatus.Locked, true],
      [AuthenticationStatus.LoggedOut, true],
    ])("reports locked for %s as %s", async (state, locked) => {
      status = state;

      const outcome = await service.run(request("status"), userId, signal, tierOn, afterReply);

      expect(outcome).toEqual({
        status: "approved",
        resultJson: JSON.stringify({ locked, lastSync: null }),
      });
    });

    it("reports the last sync as an ISO date", async () => {
      lastSync = new Date("2026-01-02T03:04:05.000Z");

      const outcome = await service.run(request("status"), userId, signal, tierOn, afterReply);

      expect(JSON.parse(outcome.resultJson!)).toEqual({
        locked: false,
        lastSync: "2026-01-02T03:04:05.000Z",
      });
    });

    it("reports no last sync without an account", async () => {
      lastSync = new Date();

      const outcome = await service.run(request("status"), undefined, signal, tierOn, afterReply);

      expect(JSON.parse(outcome.resultJson!).lastSync).toBeNull();
    });

    it("returns nothing but the allowlisted keys", async () => {
      lastSync = new Date();

      const outcome = await service.run(request("status"), userId, signal, tierOn, afterReply);

      expect(Object.keys(JSON.parse(outcome.resultJson!)).sort()).toEqual(["lastSync", "locked"]);
    });
  });

  describe("lock", () => {
    it("registers lock as an operation that answers while locked", () => {
      expect(service.tierOf("lock")).toBe("session");
      expect(service.requiresUnlock("lock")).toBe(false);
    });

    it("answers before it locks, so a renderer reload cannot drop the answer", async () => {
      const outcome = await service.run(request("lock"), userId, signal, tierOn, afterReply);

      expect(lockService.lock).not.toHaveBeenCalled();
      expect(outcome).toEqual({ status: "approved", resultJson: JSON.stringify({ locked: true }) });
    });

    it("locks an unlocked vault manually once the answer is sent", async () => {
      await service.run(request("lock"), userId, signal, tierOn, afterReply);
      await flushAfterReply();

      expect(lockService.lock).toHaveBeenCalledWith(userId, LockSource.Manual);
    });

    it("tells the user that an app locked the vault", async () => {
      await service.run(request("lock"), userId, signal, tierOn, afterReply);
      expect(toastService.showToast).not.toHaveBeenCalled();
      await flushAfterReply();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "info",
        message: "agentAccessVaultLocked",
      });
    });

    it("tells the user when the lock fails after the answer was sent", async () => {
      lockService.lock.mockRejectedValueOnce(new Error("timed out"));
      await service.run(request("lock"), userId, signal, tierOn, afterReply);

      await expect(flushAfterReply()).rejects.toThrow("timed out");
      expect(toastService.showToast).toHaveBeenLastCalledWith({
        variant: "error",
        message: "agentAccessVaultLockFailed",
      });
    });

    it("shows no toast when there was nothing to lock", async () => {
      status = AuthenticationStatus.Locked;

      await service.run(request("lock"), userId, signal, tierOn, afterReply);

      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("reports locked without locking again", async () => {
      status = AuthenticationStatus.Locked;

      const outcome = await service.run(request("lock"), userId, signal, tierOn, afterReply);
      await flushAfterReply();

      expect(lockService.lock).not.toHaveBeenCalled();
      expect(JSON.parse(outcome.resultJson!)).toEqual({ locked: true });
    });

    it("says so when the account is logged out", async () => {
      status = AuthenticationStatus.LoggedOut;

      const outcome = await service.run(request("lock"), userId, signal, tierOn, afterReply);
      await flushAfterReply();

      expect(lockService.lock).not.toHaveBeenCalled();
      expect(JSON.parse(outcome.resultJson!)).toEqual({ locked: true, loggedOut: true });
    });

    it("says so when there is no account", async () => {
      const outcome = await service.run(request("lock"), undefined, signal, tierOn, afterReply);

      expect(lockService.lock).not.toHaveBeenCalled();
      expect(JSON.parse(outcome.resultJson!)).toEqual({ locked: true, loggedOut: true });
    });

    it("refuses instead of logging the user out when the account cannot lock", async () => {
      vaultTimeoutSettingsService.canLock.mockResolvedValue(false);

      const outcome = await service.run(request("lock"), userId, signal, tierOn, afterReply);

      expect(lockService.lock).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(outcome).toEqual({ status: "error" });
      expect(logService.warning).toHaveBeenCalledWith(
        expect.stringContaining("was refused: the account cannot be locked"),
      );
      expect(logService.warning).not.toHaveBeenCalledWith(
        expect.stringContaining("rejected its arguments"),
      );
    });

    it("rejects arguments", async () => {
      const outcome = await service.run(
        request("lock", { a: 1 }),
        userId,
        signal,
        tierOn,
        afterReply,
      );

      expect(outcome).toEqual({ status: "error" });
      expect(lockService.lock).not.toHaveBeenCalled();
    });
  });

  describe("sync", () => {
    it("registers sync as an operation that waits for an unlock", () => {
      expect(service.tierOf("sync")).toBe("session");
      expect(service.requiresUnlock("sync")).toBe(true);
    });

    it("forces a full sync and reports the outcome only", async () => {
      const outcome = await service.run(request("sync"), userId, signal, tierOn, afterReply);

      expect(fullSync).toHaveBeenCalledWith(true);
      expect(outcome).toEqual({ status: "approved", resultJson: JSON.stringify({ synced: true }) });
    });

    it("reports a failed sync", async () => {
      fullSync.mockResolvedValue(false);

      const outcome = await service.run(request("sync"), userId, signal, tierOn, afterReply);

      expect(JSON.parse(outcome.resultJson!)).toEqual({ synced: false });
    });

    it("answers error when the sync throws", async () => {
      fullSync.mockRejectedValue(new Error("offline"));

      const outcome = await service.run(request("sync"), userId, signal, tierOn, afterReply);

      expect(outcome).toEqual({ status: "error" });
    });

    it("rate limits a second sync inside the interval and allows one after it", async () => {
      jest.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });

      await service.run(request("sync"), userId, signal, tierOn, afterReply);
      const limited = await service.run(request("sync"), userId, signal, tierOn, afterReply);
      expect(JSON.parse(limited.resultJson!)).toEqual({ synced: false, rateLimited: true });
      expect(fullSync).toHaveBeenCalledTimes(1);

      jest.setSystemTime(Date.now() + SYNC_MIN_INTERVAL_MS);
      await service.run(request("sync"), userId, signal, tierOn, afterReply);
      expect(fullSync).toHaveBeenCalledTimes(2);
    });

    it("answers a limited sync without waiting for an unlock", async () => {
      await service.run(request("sync"), userId, signal, tierOn, afterReply);

      expect(service.requiresUnlock("sync")).toBe(false);
      const limited = await service.run(request("sync"), undefined, signal, tierOn, afterReply);
      expect(JSON.parse(limited.resultJson!)).toEqual({ synced: false, rateLimited: true });
    });

    it("refuses a sync with an account id while the vault is locked once the limit has lapsed", async () => {
      jest.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
      await service.run(request("sync"), userId, signal, tierOn, afterReply);
      jest.setSystemTime(Date.now() + SYNC_MIN_INTERVAL_MS);
      status = AuthenticationStatus.Locked;

      // The gate hands a request that skipped the unlock wait the active account id.
      expect(await service.run(request("sync"), userId, signal, tierOn, afterReply)).toEqual({
        status: "error",
      });
      expect(fullSync).toHaveBeenCalledTimes(1);
    });

    it("refuses a sync without an account once the limit has lapsed", async () => {
      jest.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
      await service.run(request("sync"), userId, signal, tierOn, afterReply);
      jest.setSystemTime(Date.now() + SYNC_MIN_INTERVAL_MS);

      status = AuthenticationStatus.LoggedOut;
      expect(service.requiresUnlock("sync")).toBe(true);
      expect(await service.run(request("sync"), undefined, signal, tierOn, afterReply)).toEqual({
        status: "error",
      });
      expect(fullSync).toHaveBeenCalledTimes(1);
    });

    it("counts a failed sync toward the limit", async () => {
      fullSync.mockRejectedValueOnce(new Error("offline"));

      await service.run(request("sync"), userId, signal, tierOn, afterReply);
      const second = await service.run(request("sync"), userId, signal, tierOn, afterReply);

      expect(JSON.parse(second.resultJson!).rateLimited).toBe(true);
    });

    it("lets only one of two concurrent syncs through", async () => {
      await Promise.all([
        service.run(request("sync"), userId, signal, tierOn, afterReply),
        service.run(request("sync"), userId, signal, tierOn, afterReply),
      ]);

      expect(fullSync).toHaveBeenCalledTimes(1);
    });

    it("stops waiting at the deadline when the server never answers", async () => {
      jest.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
      fullSync.mockReturnValue(new Promise(() => undefined));
      const slow = { ...request("sync"), deadline: Date.now() + 1000 };

      const pending = service.run(slow, userId, signal, tierOn, afterReply);
      await jest.advanceTimersByTimeAsync(1000);

      expect(await pending).toEqual({ status: "error" });
    });

    it("stops waiting when the gate cancels", async () => {
      fullSync.mockReturnValue(new Promise(() => undefined));
      const controller = new AbortController();

      const pending = service.run(request("sync"), userId, controller.signal, tierOn, afterReply);
      controller.abort();

      expect(await pending).toEqual({ status: "error" });
    });

    it("rejects arguments", async () => {
      const outcome = await service.run(
        request("sync", { a: 1 }),
        userId,
        signal,
        tierOn,
        afterReply,
      );

      expect(outcome).toEqual({ status: "error" });
      expect(fullSync).not.toHaveBeenCalled();
    });
  });

  describe("unlock", () => {
    it("registers unlock as an operation that waits on the unlock gate", () => {
      expect(service.tierOf("unlock")).toBe("session");
      expect(service.requiresUnlock("unlock")).toBe(true);
    });

    it("reports status only once the vault is unlocked", async () => {
      const outcome = await service.run(request("unlock"), userId, signal, tierOn, afterReply);

      expect(outcome).toEqual({
        status: "approved",
        resultJson: JSON.stringify({ locked: false }),
      });
    });

    it("refuses when the vault locked again before it ran", async () => {
      status = AuthenticationStatus.Locked;

      expect(await service.run(request("unlock"), userId, signal, tierOn, afterReply)).toEqual({
        status: "error",
      });
    });

    it("rejects arguments, so a password cannot be passed", async () => {
      const outcome = await service.run(
        request("unlock", { password: "hunter2" }),
        userId,
        signal,
        tierOn,
        afterReply,
      );

      expect(outcome).toEqual({ status: "error" });
    });
  });

  it("registers every operation the native side accepts", () => {
    const source = readFileSync(
      join(__dirname, "../../../../desktop_native/agent_access/src/protocol.rs"),
      "utf8",
    );
    const list = /pub const OPERATIONS: &\[&str\] = &\[([^\]]*)\]/.exec(source)?.[1] ?? "";
    const native = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    const registered = sessionOperations({
      authService: mock<AuthService>(),
      syncService: mock<SyncService>(),
      lockService: mock<LockService>(),
      vaultTimeoutSettingsService: mock<VaultTimeoutSettingsService>(),
      toastService: mock<ToastService>(),
      i18nService: mock<I18nService>(),
    }).map((operation) => operation.name);

    expect(native.length).toBeGreaterThan(0);
    expect(registered.sort()).toEqual(native.sort());
  });

  describe("errors", () => {
    it("answers error for an unknown operation and logs its name only", async () => {
      const outcome = await service.run(request("nope"), userId, signal, tierOn, afterReply);

      expect(outcome).toEqual({ status: "error" });
      expect(logService.warning).toHaveBeenCalledWith(expect.stringContaining("nope"));
    });

    it("answers error for arguments the operation rejects", async () => {
      const outcome = await service.run(
        request("status", { a: 1 }),
        userId,
        signal,
        tierOn,
        afterReply,
      );

      expect(outcome).toEqual({ status: "error" });
      expect(logService.warning).toHaveBeenCalled();
    });

    it.each(["{", "null", "[]", '"x"', "1"])("answers error for arguments %s", async (json) => {
      const bad = request("status");
      bad.kind = { type: "operation", op: "status", argsJson: json };

      const outcome = await service.run(bad, userId, signal, tierOn, afterReply);

      expect(outcome).toEqual({ status: "error" });
    });

    it("answers error without executing once the deadline has passed", async () => {
      const late = request("status");
      late.deadline = Date.now() - 1;

      const outcome = await service.run(late, userId, signal, tierOn, afterReply);

      expect(outcome).toEqual({ status: "error" });
      expect(logService.warning).toHaveBeenCalledWith(expect.stringContaining("deadline"));
    });

    it("answers error and logs when an operation throws", async () => {
      failure = new Error("boom");

      const outcome = await service.run(request("status"), userId, signal, tierOn, afterReply);

      expect(outcome).toEqual({ status: "error" });
      expect(logService.error).toHaveBeenCalledWith(expect.any(String), failure);
    });
  });

  describe("tier check after approval", () => {
    // Stands in for an operation that opens a dialog and then changes something.
    const writing = (executed: jest.Mock): AgentOperation => ({
      name: "writing",
      tier: "write",
      requiresUnlock: true,
      unlockMessages: { required: "required", timeout: "timeout" },
      validate: () => undefined,
      execute: async (_, context) => {
        await context.assertTierOn();
        executed();
        return {};
      },
    });
    const register = (operation: AgentOperation) =>
      (service as unknown as { operations: Map<string, AgentOperation> }).operations.set(
        operation.name,
        operation,
      );

    it("answers disabled without executing when the tier went off while the dialog was open", async () => {
      const executed = jest.fn();
      register(writing(executed));

      const outcome = await service.run(
        request("writing"),
        userId,
        signal,
        async () => false,
        afterReply,
      );

      expect(outcome).toEqual({ status: "disabled" });
      expect(executed).not.toHaveBeenCalled();
    });

    it("executes when the tier is still on", async () => {
      const executed = jest.fn();
      register(writing(executed));

      const outcome = await service.run(request("writing"), userId, signal, tierOn, afterReply);

      expect(outcome.status).toBe("approved");
      expect(executed).toHaveBeenCalledTimes(1);
    });
  });
});
