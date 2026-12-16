import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of, Subject } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, ToastService } from "@bitwarden/components";

import {
  AgentGateRequest,
  AgentRequestGate,
  REMEMBER_DURATIONS,
  RememberedApprovals,
} from "./agent-request-gate.service";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const account = (id: string) => ({ id: id as UserId }) as Account;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe("AgentRequestGate", () => {
  let gate: AgentRequestGate;
  let status$: BehaviorSubject<AuthenticationStatus>;
  let account$: BehaviorSubject<Account | null>;
  let toastService: MockProxy<ToastService>;
  let focusWindow: jest.Mock;

  function request<T = string>(overrides: Partial<AgentGateRequest<T>> = {}) {
    return {
      label: "test request",
      enabled: of(true),
      deadline: Date.now() + 1000,
      unlock: { requiredMessage: "unlockRequired", timeoutMessage: "unlockTimeout" },
      refused: "refused",
      handle: jest.fn().mockResolvedValue("handled"),
      respond: jest.fn().mockResolvedValue(undefined),
      ...overrides,
    } as AgentGateRequest<T> & { handle: jest.Mock; respond: jest.Mock };
  }

  beforeEach(() => {
    status$ = new BehaviorSubject<AuthenticationStatus>(AuthenticationStatus.Unlocked);
    account$ = new BehaviorSubject<Account | null>(account("user-1"));
    toastService = mock<ToastService>();
    focusWindow = jest.fn();
    (global as any).ipc = { platform: { focusWindow } };

    const authService = mock<AuthService>();
    authService.activeAccountStatus$ = status$;
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = account$;
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key) => key);

    gate = new AgentRequestGate(
      authService,
      accountService,
      toastService,
      i18nService,
      mock<LogService>(),
    );
  });

  afterEach(() => {
    gate.ngOnDestroy();
    jest.useRealTimers();
  });

  it("refuses a disabled request without touching the vault", async () => {
    status$.next(AuthenticationStatus.Locked);
    const req = request({ enabled: of(false) });

    await gate.run(req);

    expect(req.handle).not.toHaveBeenCalled();
    expect(focusWindow).not.toHaveBeenCalled();
    expect(req.respond.mock.calls).toEqual([["refused"]]);
  });

  it("waits for settings to load rather than dropping an early request", async () => {
    const enabled$ = new Subject<boolean>();
    const req = request({ enabled: enabled$ });

    const run = gate.run(req);
    await Promise.resolve();
    expect(req.respond).not.toHaveBeenCalled();

    enabled$.next(true);
    await run;
    expect(req.respond.mock.calls).toEqual([["handled"]]);
  });

  it("handles and responds once when unlocked", async () => {
    const req = request();

    await gate.run(req);

    expect(req.handle).toHaveBeenCalledWith("user-1", expect.any(AbortSignal));
    expect(req.respond.mock.calls).toEqual([["handled"]]);
    expect(toastService.showToast).not.toHaveBeenCalled();
  });

  it("when locked, focuses, prompts and proceeds after unlock", async () => {
    status$.next(AuthenticationStatus.Locked);
    const req = request();

    const run = gate.run(req);
    await Promise.resolve();
    expect(focusWindow).toHaveBeenCalled();
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "info",
      message: "unlockRequired",
    });
    expect(req.handle).not.toHaveBeenCalled();

    status$.next(AuthenticationStatus.Unlocked);
    await run;
    expect(req.respond.mock.calls).toEqual([["handled"]]);
  });

  it("on unlock timeout, shows the timeout toast and answers locked", async () => {
    jest.useFakeTimers();
    status$.next(AuthenticationStatus.Locked);
    const req = request({ locked: "locked" });

    const run = gate.run(req);
    await jest.advanceTimersByTimeAsync(1000);
    await run;

    expect(toastService.showToast).toHaveBeenLastCalledWith({
      variant: "error",
      message: "unlockTimeout",
    });
    expect(req.handle).not.toHaveBeenCalled();
    expect(req.respond.mock.calls).toEqual([["locked"]]);
  });

  it("without a timeout message, times out silently and answers refused", async () => {
    jest.useFakeTimers();
    status$.next(AuthenticationStatus.Locked);
    const req = request({ unlock: { requiredMessage: "unlockRequired" } });

    const run = gate.run(req);
    await jest.advanceTimersByTimeAsync(1000);
    await run;

    expect(toastService.showToast).toHaveBeenCalledTimes(1);
    expect(req.respond.mock.calls).toEqual([["refused"]]);
  });

  it("answers every request waiting for unlock, not just the latest", async () => {
    status$.next(AuthenticationStatus.Locked);
    const first = request();
    const second = request();

    const runs = Promise.all([gate.run(first), gate.run(second)]);
    status$.next(AuthenticationStatus.Unlocked);
    await runs;

    expect(first.respond.mock.calls).toEqual([["handled"]]);
    expect(second.respond.mock.calls).toEqual([["handled"]]);
  });

  it("serializes handles, so dialogs never stack", async () => {
    const pending = deferred<string>();
    const first = request({ handle: jest.fn().mockReturnValue(pending.promise) });
    const queued = request();

    const runs = Promise.all([gate.run(first), gate.run(queued)]);
    await new Promise((r) => setTimeout(r));
    expect(queued.handle).not.toHaveBeenCalled();

    pending.resolve("handled");
    await runs;
    expect(queued.respond.mock.calls).toEqual([["handled"]]);
  });

  it("answers expired without handling a request queued past its deadline", async () => {
    jest.useFakeTimers();
    const pending = deferred<string>();
    const first = request({ handle: jest.fn().mockReturnValue(pending.promise) });
    const queued = request({ expired: "expired", expiredMessage: "requestExpired" });

    const runs = Promise.all([gate.run(first), gate.run(queued)]);
    await jest.advanceTimersByTimeAsync(1000);
    pending.resolve("handled");
    await runs;

    expect(queued.handle).not.toHaveBeenCalled();
    expect(queued.respond.mock.calls).toEqual([["expired"]]);
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "requestExpired" }),
    );
  });

  it("closes the open dialog and refuses queued requests on cancelAll, then serves new ones", async () => {
    const closed = new Subject<boolean>();
    const close = jest.fn(() => closed.next(undefined as never));
    const dialogRef = { closed, close } as unknown as DialogRef<boolean | undefined>;
    const first = request({
      handle: jest.fn((_user: UserId, signal: AbortSignal) =>
        gate.confirm(() => dialogRef, undefined, signal),
      ),
    });
    const queued = request();

    const runs = Promise.all([gate.run(first), gate.run(queued)]);
    await new Promise((r) => setTimeout(r));
    expect(queued.handle).not.toHaveBeenCalled();

    gate.cancelAll();
    await runs;

    expect(close).toHaveBeenCalled();
    expect(queued.handle).not.toHaveBeenCalled();
    expect(queued.respond.mock.calls).toEqual([["refused"]]);

    const later = request();
    await gate.run(later);
    expect(later.respond.mock.calls).toEqual([["handled"]]);
  });

  it("does not open a dialog for a request cancelled before it got there", async () => {
    const signal = AbortSignal.abort();
    const open = jest.fn();

    await expect(gate.confirm(open, undefined, signal)).resolves.toBeUndefined();
    expect(open).not.toHaveBeenCalled();
  });

  it("ignores a re-sent request while the first is in flight", async () => {
    const pending = deferred<string>();
    const first = request({ requestId: 1, handle: jest.fn().mockReturnValue(pending.promise) });
    const resent = request({ requestId: 1 });

    const runs = Promise.all([gate.run(first), gate.run(resent)]);
    pending.resolve("handled");
    await runs;
    expect(resent.handle).not.toHaveBeenCalled();
    expect(resent.respond).not.toHaveBeenCalled();
    expect(first.respond.mock.calls).toEqual([["handled"]]);

    const later = request({ requestId: 1 });
    await gate.run(later);
    expect(later.respond.mock.calls).toEqual([["handled"]]);
  });

  describe("refuseEarly", () => {
    it("answers with its value, without unlock or handling", async () => {
      status$.next(AuthenticationStatus.Locked);
      const req = request({ refuseEarly: async () => "early" });

      await gate.run(req);

      expect(req.respond.mock.calls).toEqual([["early"]]);
      expect(req.handle).not.toHaveBeenCalled();
      expect(focusWindow).not.toHaveBeenCalled();
    });

    it("continues to the normal path when it has no refusal", async () => {
      const req = request({ refuseEarly: async (): Promise<string | undefined> => undefined });

      await gate.run(req);

      expect(req.respond.mock.calls).toEqual([["handled"]]);
    });

    it("answers a re-sent request once, even while the first is still being refused", async () => {
      const pending = deferred<string | undefined>();
      const first = request({ requestId: 1, refuseEarly: () => pending.promise });
      const resent = request({ requestId: 1, refuseEarly: async () => "early" });

      const runs = Promise.all([gate.run(first), gate.run(resent)]);
      pending.resolve("early");
      await runs;

      expect(resent.respond).not.toHaveBeenCalled();
      expect(first.respond.mock.calls).toEqual([["early"]]);
    });

    it("refuses once when it throws", async () => {
      const req = request({
        refuseEarly: jest.fn().mockRejectedValue(new Error("boom")),
      });

      await gate.run(req);

      expect(req.respond.mock.calls).toEqual([["refused"]]);
    });
  });

  it("refuses once when handle throws", async () => {
    const req = request({ handle: jest.fn().mockRejectedValue(new Error("boom")) });

    await gate.run(req);

    expect(req.respond.mock.calls).toEqual([["refused"]]);
  });

  it("refuses when the account is gone after unlock", async () => {
    status$.next(AuthenticationStatus.Locked);
    const req = request();

    const run = gate.run(req);
    account$.next(null);
    status$.next(AuthenticationStatus.Unlocked);
    await run;

    expect(req.handle).not.toHaveBeenCalled();
    expect(req.respond.mock.calls).toEqual([["refused"]]);
  });

  it("does not rethrow respond errors", async () => {
    const req = request({ respond: jest.fn().mockRejectedValue(new Error("ipc gone")) });

    await expect(gate.run(req)).resolves.toBeUndefined();
  });

  it("forgets remembered keys on lock, account switch and destroy", () => {
    gate.remembered.add("k", HOUR);
    status$.next(AuthenticationStatus.Locked);
    expect(gate.remembered.has("k")).toBe(false);

    gate.remembered.add("k", HOUR);
    account$.next(account("user-1"));
    expect(gate.remembered.has("k")).toBe(true);
    account$.next(account("user-2"));
    expect(gate.remembered.has("k")).toBe(false);

    gate.remembered.add("k", HOUR);
    gate.ngOnDestroy();
    expect(gate.remembered.has("k")).toBe(false);
  });

  describe("remembered approval expiry", () => {
    let nowMs: number;
    let nowSpy: jest.SpyInstance;

    beforeEach(() => {
      nowMs = 5_000;
      nowSpy = jest.spyOn(performance, "now").mockImplementation(() => nowMs);
    });

    afterEach(() => nowSpy.mockRestore());

    it("offers exactly 5 minutes, 15 minutes, 30 minutes and 1 hour", () => {
      expect(REMEMBER_DURATIONS.map((d) => d.ms)).toEqual([300_000, 900_000, 1_800_000, 3_600_000]);
    });

    it.each(REMEMBER_DURATIONS.map((d) => d.ms))("is valid just before %d ms", (ms) => {
      const remembered = new RememberedApprovals(() => nowMs);
      remembered.add("k", ms);

      nowMs += ms - 1;

      expect(remembered.has("k")).toBe(true);
    });

    it.each(REMEMBER_DURATIONS.map((d) => d.ms))("is expired at and after %d ms", (ms) => {
      const remembered = new RememberedApprovals(() => nowMs);
      remembered.add("k", ms);

      nowMs += ms;
      expect(remembered.has("k")).toBe(false);

      nowMs += 1;
      expect(remembered.has("k")).toBe(false);
    });

    it("keeps the duration per grant", () => {
      const remembered = new RememberedApprovals(() => nowMs);
      remembered.add("short", 5 * MINUTE);
      remembered.add("long", HOUR);

      nowMs += 5 * MINUTE;

      expect(remembered.has("short")).toBe(false);
      expect(remembered.has("long")).toBe(true);
    });

    it.each([0, -1, 60_000, 7_200_000, NaN])("does not remember a duration of %d", (ms) => {
      const remembered = new RememberedApprovals(() => nowMs);
      remembered.add("k", ms);

      expect(remembered.has("k")).toBe(false);
    });

    it("counts from the latest approval of the same key", () => {
      const remembered = new RememberedApprovals(() => nowMs);
      remembered.add("k", HOUR);
      nowMs += HOUR - 1;
      remembered.add("k", HOUR);
      nowMs += HOUR - 1;

      expect(remembered.has("k")).toBe(true);
    });

    it("gate grants expire at their chosen time and end at lock", () => {
      gate.remembered.add("k", 15 * MINUTE);
      nowMs += 15 * MINUTE - 1;
      expect(gate.remembered.has("k")).toBe(true);
      nowMs += 1;
      expect(gate.remembered.has("k")).toBe(false);

      gate.remembered.add("k", HOUR);
      nowMs += 1000;
      status$.next(AuthenticationStatus.Locked);
      expect(gate.remembered.has("k")).toBe(false);
    });
  });

  describe("without an unlock wait", () => {
    function openRequest(overrides: Partial<AgentGateRequest<string>> = {}) {
      const open: Partial<ReturnType<typeof request>> = { ...request() };
      delete open.unlock;
      return { ...open, ...overrides } as AgentGateRequest<string> & {
        handle: jest.Mock;
        respond: jest.Mock;
      };
    }

    it("handles a locked vault at once, with no toast and no window focus", async () => {
      status$.next(AuthenticationStatus.Locked);
      const req = openRequest();

      await gate.run(req);

      expect(req.handle).toHaveBeenCalledWith("user-1", expect.any(AbortSignal));
      expect(req.respond.mock.calls).toEqual([["handled"]]);
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(focusWindow).not.toHaveBeenCalled();
    });

    it("hands over no user id when there is no account", async () => {
      account$.next(null);
      const req = openRequest();

      await gate.run(req);

      expect(req.handle).toHaveBeenCalledWith(undefined, expect.any(AbortSignal));
    });

    it("still refuses when the setting is off", async () => {
      const req = openRequest({ enabled: of(false) });

      await gate.run(req);

      expect(req.handle).not.toHaveBeenCalled();
      expect(req.respond.mock.calls).toEqual([["refused"]]);
    });

    it("does not queue behind a request that is waiting on a dialog", async () => {
      const dialog = deferred<string>();
      const first = request({ handle: jest.fn(() => dialog.promise) });
      const second = openRequest();

      const firstRun = gate.run(first);
      await gate.run(second);

      expect(second.respond.mock.calls).toEqual([["handled"]]);
      expect(first.respond).not.toHaveBeenCalled();
      dialog.resolve("done");
      await firstRun;
    });

    it("answers expired when the deadline has passed", async () => {
      const req = openRequest({ deadline: Date.now() - 1, expired: "expired" });

      await gate.run(req);

      expect(req.handle).not.toHaveBeenCalled();
      expect(req.respond.mock.calls).toEqual([["expired"]]);
    });

    it("refuses a request cancelled before the setting loaded", async () => {
      const enabled$ = new Subject<boolean>();
      const req = openRequest({ enabled: enabled$ });

      const run = gate.run(req);
      gate.cancelAll();
      enabled$.next(true);
      await run;

      expect(req.handle).not.toHaveBeenCalled();
      expect(req.respond.mock.calls).toEqual([["refused"]]);
    });
  });

  it("confirm focuses the window and resolves the dialog result", async () => {
    const dialogRef = { closed: of(true) } as unknown as DialogRef<boolean>;

    await expect(gate.confirm(() => dialogRef)).resolves.toBe(true);
    expect(focusWindow).toHaveBeenCalled();
  });

  it("confirm closes the dialog at the deadline and resolves undefined", async () => {
    jest.useFakeTimers();
    const close = jest.fn();
    const dialogRef = { closed: new Subject<boolean>(), close } as unknown as DialogRef<boolean>;

    const result = gate.confirm(() => dialogRef, Date.now() + 5000);
    jest.advanceTimersByTime(4999);
    expect(close).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    await expect(result).resolves.toBeUndefined();
    expect(close).toHaveBeenCalled();
  });
});
