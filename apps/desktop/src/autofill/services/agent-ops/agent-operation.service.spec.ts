import { readFileSync } from "fs";
import { join } from "path";

import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { UserId } from "@bitwarden/common/types/guid";

import { AgentOperationRequestKind, AgentRequest } from "../../models/agent-request";

import { AgentOperation } from "./agent-operation";
import { AgentOperationService } from "./agent-operation.service";
import { sessionOperations } from "./session.operations";

describe("AgentOperationService", () => {
  let service: AgentOperationService;
  let status: AuthenticationStatus;
  let lastSync: Date | null;
  let failure: Error | undefined;
  const logService = mock<LogService>();
  const userId = "user-1" as UserId;
  const signal = new AbortController().signal;
  const tierOn = async () => true;

  const request = (op: string, args: unknown = {}): AgentRequest<AgentOperationRequestKind> => ({
    requestId: 1,
    kind: { type: "operation", op, argsJson: JSON.stringify(args) },
    requester: { app: { pid: 1, name: "agent" }, chain: [], bundledCli: false },
    deadline: Date.now() + 60_000,
  });

  beforeEach(() => {
    status = AuthenticationStatus.Unlocked;
    lastSync = null;
    failure = undefined;
    jest.clearAllMocks();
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
        { provide: SyncService, useValue: { lastSync$: () => of(lastSync) } },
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

      const outcome = await service.run(request("status"), userId, signal, tierOn);

      expect(outcome).toEqual({
        status: "approved",
        resultJson: JSON.stringify({ locked, lastSync: null }),
      });
    });

    it("reports the last sync as an ISO date", async () => {
      lastSync = new Date("2026-01-02T03:04:05.000Z");

      const outcome = await service.run(request("status"), userId, signal, tierOn);

      expect(JSON.parse(outcome.resultJson!)).toEqual({
        locked: false,
        lastSync: "2026-01-02T03:04:05.000Z",
      });
    });

    it("reports no last sync without an account", async () => {
      lastSync = new Date();

      const outcome = await service.run(request("status"), undefined, signal, tierOn);

      expect(JSON.parse(outcome.resultJson!).lastSync).toBeNull();
    });

    it("returns nothing but the allowlisted keys", async () => {
      lastSync = new Date();

      const outcome = await service.run(request("status"), userId, signal, tierOn);

      expect(Object.keys(JSON.parse(outcome.resultJson!)).sort()).toEqual(["lastSync", "locked"]);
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
    }).map((operation) => operation.name);

    expect(native.length).toBeGreaterThan(0);
    expect(registered.sort()).toEqual(native.sort());
  });

  describe("errors", () => {
    it("answers error for an unknown operation and logs its name only", async () => {
      const outcome = await service.run(request("nope"), userId, signal, tierOn);

      expect(outcome).toEqual({ status: "error" });
      expect(logService.warning).toHaveBeenCalledWith(expect.stringContaining("nope"));
    });

    it("answers error for arguments the operation rejects", async () => {
      const outcome = await service.run(request("status", { a: 1 }), userId, signal, tierOn);

      expect(outcome).toEqual({ status: "error" });
      expect(logService.warning).toHaveBeenCalled();
    });

    it.each(["{", "null", "[]", '"x"', "1"])("answers error for arguments %s", async (json) => {
      const bad = request("status");
      bad.kind = { type: "operation", op: "status", argsJson: json };

      const outcome = await service.run(bad, userId, signal, tierOn);

      expect(outcome).toEqual({ status: "error" });
    });

    it("answers error without executing once the deadline has passed", async () => {
      const late = request("status");
      late.deadline = Date.now() - 1;

      const outcome = await service.run(late, userId, signal, tierOn);

      expect(outcome).toEqual({ status: "error" });
      expect(logService.warning).toHaveBeenCalledWith(expect.stringContaining("deadline"));
    });

    it("answers error and logs when an operation throws", async () => {
      failure = new Error("boom");

      const outcome = await service.run(request("status"), userId, signal, tierOn);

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

      const outcome = await service.run(request("writing"), userId, signal, async () => false);

      expect(outcome).toEqual({ status: "disabled" });
      expect(executed).not.toHaveBeenCalled();
    });

    it("executes when the tier is still on", async () => {
      const executed = jest.fn();
      register(writing(executed));

      const outcome = await service.run(request("writing"), userId, signal, tierOn);

      expect(outcome.status).toBe("approved");
      expect(executed).toHaveBeenCalledTimes(1);
    });
  });
});
