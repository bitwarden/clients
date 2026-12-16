import { readFileSync } from "fs";
import { join } from "path";

import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { NEVER, of } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AuditService } from "@bitwarden/common/abstractions/audit.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { Send } from "@bitwarden/common/tools/send/models/domain/send";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service.abstraction";
import { SendDecryptionService } from "@bitwarden/common/tools/send/services/send-decryption.service";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { AuthType } from "@bitwarden/common/tools/send/types/auth-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderApiServiceAbstraction } from "@bitwarden/common/vault/abstractions/folder/folder-api.service.abstraction";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { CipherType } from "@bitwarden/common/vault/enums";
import { FolderData } from "@bitwarden/common/vault/models/data/folder.data";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { Folder } from "@bitwarden/common/vault/models/domain/folder";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { DialogService, ToastService } from "@bitwarden/components";
import { PasswordGenerationServiceAbstraction } from "@bitwarden/generator-legacy";
import { KeyService } from "@bitwarden/key-management";
import { SendPolicyService } from "@bitwarden/send-ui";
import { LockService, LockSource } from "@bitwarden/unlock";
import { PasswordRepromptService } from "@bitwarden/vault";

import { FingerprintPhraseService } from "../../../app/accounts/settings-account/security-and-danger";
import { DesktopSettingsService } from "../../../platform/services/desktop-settings.service";
import { ApproveAgentOperationComponent } from "../../components/approve-agent-operation.component";
import {
  AgentAccessPromptType,
  AgentCapabilities,
  DEFAULT_AGENT_CAPABILITIES,
} from "../../models/agent-access-setting";
import { AgentOperationRow } from "../../models/agent-operation-summary";
import {
  AgentOperationRequestKind,
  AgentRequest,
  AgentRequester,
} from "../../models/agent-request";
import { AgentRequestGate } from "../agent-request-gate.service";

import {
  AgentOperation,
  AgentOperationNotFoundError,
  MIN_TIME_TO_WRITE_MS,
} from "./agent-operation";
import { AgentOperationService } from "./agent-operation.service";
import { SYNC_MIN_INTERVAL_MS } from "./session.operations";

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
  const dialogService = mock<DialogService>();
  const passwordRepromptService = mock<PasswordRepromptService>();
  const remembered = new Set<string>();
  const confirm = jest.fn();
  const folderService = mock<FolderService>();
  const folderApiService = mock<FolderApiServiceAbstraction>();
  const keyService = mock<KeyService>();
  const cipherService = mock<CipherService>();
  const policyService = mock<PolicyService>();
  const cipherAuthorizationService = mock<CipherAuthorizationService>();
  const collectionService = mock<CollectionService>();
  const organizationService = mock<OrganizationService>();
  let promptBehavior: AgentAccessPromptType;
  let capabilities: AgentCapabilities;
  let capabilitiesNeverAnswer: boolean;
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
    policyService.policyAppliesToUser$.mockReturnValue(of(false));
    queued = [];
    status = AuthenticationStatus.Unlocked;
    lastSync = null;
    failure = undefined;
    jest.clearAllMocks();
    jest.useRealTimers();
    vaultTimeoutSettingsService.canLock.mockResolvedValue(true);
    i18nService.t.mockImplementation((key: string) => key);
    fullSync.mockResolvedValue(true);
    remembered.clear();
    promptBehavior = AgentAccessPromptType.Always;
    capabilities = { ...DEFAULT_AGENT_CAPABILITIES };
    capabilitiesNeverAnswer = false;
    passwordRepromptService.passwordRepromptCheck.mockResolvedValue(true);
    folderService.folderViews$.mockReturnValue(of([]));
    folderService.encrypt.mockResolvedValue({} as Folder);
    keyService.userKey$.mockReturnValue(of({} as never));
    folderApiService.save.mockResolvedValue({
      id: "22222222-2222-4222-8222-222222222222",
      revisionDate: "2026-02-02T00:00:00.000Z",
    } as FolderData);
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
        { provide: AgentRequestGate, useValue: { remembered, confirm } },
        { provide: DialogService, useValue: dialogService },
        { provide: PasswordRepromptService, useValue: passwordRepromptService },
        {
          provide: DesktopSettingsService,
          useValue: {
            get agentAccessPromptBehavior$() {
              return of(promptBehavior);
            },
            get agentAccessCapabilities$() {
              return capabilitiesNeverAnswer ? NEVER : of(capabilities);
            },
          },
        },
        { provide: CipherService, useValue: cipherService },
        { provide: CipherAuthorizationService, useValue: cipherAuthorizationService },
        {
          provide: RestrictedItemTypesService,
          useValue: { restricted$: of([]) },
        },
        {
          provide: PasswordGenerationServiceAbstraction,
          useValue: mock<PasswordGenerationServiceAbstraction>(),
        },
        { provide: FolderService, useValue: folderService },
        { provide: FolderApiServiceAbstraction, useValue: folderApiService },
        { provide: SendService, useValue: mock<SendService>() },
        { provide: SendApiService, useValue: mock<SendApiService>() },
        { provide: SendDecryptionService, useValue: mock<SendDecryptionService>() },
        { provide: SendPolicyService, useValue: mock<SendPolicyService>() },
        { provide: PolicyService, useValue: policyService },
        { provide: EnvironmentService, useValue: mock<EnvironmentService>() },
        { provide: KeyService, useValue: keyService },
        { provide: CollectionService, useValue: collectionService },
        { provide: ApiService, useValue: mock<ApiService>() },
        { provide: OrganizationService, useValue: organizationService },
        { provide: AuditService, useValue: mock<AuditService>() },
        { provide: FingerprintPhraseService, useValue: mock<FingerprintPhraseService>() },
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
      expect(logService.warning).toHaveBeenCalledWith(expect.stringContaining("was refused"));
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
    const registered = [
      ...(service as unknown as { operations: Map<string, AgentOperation> }).operations.keys(),
    ];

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

  describe("answers for a vault lookup", () => {
    it("answers not found when nothing in the vault matches", async () => {
      (service as unknown as { operations: Map<string, AgentOperation> }).operations.set("lookup", {
        name: "lookup",
        tier: "read",
        requiresUnlock: true,
        unlockMessages: { required: "required", timeout: "timeout" },
        validate: () => undefined,
        execute: async () => {
          throw new AgentOperationNotFoundError("no such item");
        },
      });

      const outcome = await service.run(request("lookup"), userId, signal, tierOn, afterReply);

      expect(outcome).toEqual({ status: "notFound" });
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
        context.assertTimeToWrite();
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

    it("answers timeout without executing when less than the write reserve is left", async () => {
      const executed = jest.fn();
      register(writing(executed));
      const late = { ...request("writing"), deadline: Date.now() + MIN_TIME_TO_WRITE_MS - 1000 };

      const outcome = await service.run(late, userId, signal, tierOn, afterReply);

      expect(outcome).toEqual({ status: "timeout" });
      expect(executed).not.toHaveBeenCalled();
    });

    it("executes when more than the write reserve is left", async () => {
      const executed = jest.fn();
      register(writing(executed));
      const roomy = { ...request("writing"), deadline: Date.now() + MIN_TIME_TO_WRITE_MS + 1000 };

      const outcome = await service.run(roomy, userId, signal, tierOn, afterReply);

      expect(outcome.status).toBe("approved");
      expect(executed).toHaveBeenCalledTimes(1);
    });
  });

  describe("approval", () => {
    const developer: AgentRequester = {
      app: {
        pid: 1,
        name: "Claude Code",
        signer: { kind: "developerId", id: "TEAM1", organization: "Anthropic PBC", valid: true },
      },
      chain: [],
      bundledCli: false,
    };
    const summary = {
      severity: "info" as const,
      title: "title",
      rows: [] as AgentOperationRow[],
    };
    const register = (operation: AgentOperation) =>
      (service as unknown as { operations: Map<string, AgentOperation> }).operations.set(
        operation.name,
        operation,
      );
    const asking = (
      tier: AgentOperation["tier"],
      approval: { rememberScope?: string; reprompt?: CipherView },
      executed = jest.fn(),
    ): AgentOperation => ({
      name: "asking",
      tier,
      requiresUnlock: true,
      unlockMessages: { required: "required", timeout: "timeout" },
      validate: () => undefined,
      execute: async (_, context) => {
        await context.approve({ summary, ...approval });
        executed();
        return { done: true };
      },
    });
    const run = (requester = developer) => {
      const asked = request("asking");
      return service.run({ ...asked, requester }, userId, signal, tierOn, afterReply);
    };

    it("executes after the user allows", async () => {
      const executed = jest.fn();
      register(asking("read", {}, executed));
      confirm.mockResolvedValue({ approved: true });

      const outcome = await run();

      expect(outcome.status).toBe("approved");
      expect(executed).toHaveBeenCalledTimes(1);
    });

    it("opens the operation dialog with the requester, summary and deadline", async () => {
      register(asking("read", { rememberScope: "scope" }));
      promptBehavior = AgentAccessPromptType.RememberUntilLock;
      confirm.mockImplementation(async (open: () => unknown) => {
        open();
        return { approved: true };
      });

      await run();

      expect(dialogService.open).toHaveBeenCalledWith(ApproveAgentOperationComponent, {
        data: { requester: developer, summary, rememberable: true, deadline: expect.any(Number) },
        ariaModal: true,
      });
    });

    it.each([
      ["a denial", { approved: false }, "denied"],
      ["a dismissed dialog", undefined, "denied"],
    ])("answers denied without executing on %s", async (_, answer, status) => {
      const executed = jest.fn();
      register(asking("read", {}, executed));
      confirm.mockResolvedValue(answer);

      const outcome = await run();

      expect(outcome).toEqual({ status });
      expect(executed).not.toHaveBeenCalled();
    });

    it("answers timeout when the dialog was closed by the deadline", async () => {
      jest.useFakeTimers().setSystemTime(Date.now());
      register(asking("read", {}));
      const expiring = request("asking");
      expiring.deadline = Date.now() + 1000;
      confirm.mockImplementation(async () => {
        jest.setSystemTime(expiring.deadline + 1);
        return undefined;
      });

      const outcome = await service.run(expiring, userId, signal, tierOn, afterReply);

      expect(outcome).toEqual({ status: "timeout" });
    });

    it("answers timeout when the master password prompt outlasts the deadline", async () => {
      jest.useFakeTimers().setSystemTime(Date.now());
      register(asking("read", { reprompt: new CipherView() }));
      const expiring = request("asking");
      expiring.deadline = Date.now() + 1000;
      confirm.mockResolvedValue({ approved: true });
      passwordRepromptService.passwordRepromptCheck.mockImplementation(async () => {
        jest.setSystemTime(expiring.deadline + 1);
        return true;
      });

      const outcome = await service.run(expiring, userId, signal, tierOn, afterReply);

      expect(outcome).toEqual({ status: "timeout" });
    });

    it("answers denied when the master password prompt fails", async () => {
      const executed = jest.fn();
      register(asking("read", { reprompt: new CipherView() }, executed));
      confirm.mockResolvedValue({ approved: true });
      passwordRepromptService.passwordRepromptCheck.mockResolvedValue(false);

      const outcome = await run();

      expect(outcome).toEqual({ status: "denied" });
      expect(executed).not.toHaveBeenCalled();
    });

    describe("the Read switch", () => {
      it("asks for a read while the switch is off, which is the default", async () => {
        const executed = jest.fn();
        register(asking("read", {}, executed));
        confirm.mockResolvedValue({ approved: true });

        const outcome = await run();

        expect(outcome.status).toBe("approved");
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(executed).toHaveBeenCalledTimes(1);
      });

      it("answers denied for a read the user refuses while the switch is off", async () => {
        const executed = jest.fn();
        register(asking("read", {}, executed));
        confirm.mockResolvedValue({ approved: false });

        expect(await run()).toEqual({ status: "denied" });
        expect(executed).not.toHaveBeenCalled();
      });

      it("runs a read without a dialog for any requester while the switch is on", async () => {
        capabilities.read = true;
        const executed = jest.fn();
        register(asking("read", {}, executed));
        const unsigned: AgentRequester = {
          app: { pid: 2, name: "script" },
          chain: [],
          bundledCli: false,
        };

        const outcomes = [await run(), await run(unsigned)];

        expect(outcomes.map(({ status }) => status)).toEqual(["approved", "approved"]);
        expect(confirm).not.toHaveBeenCalled();
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(executed).toHaveBeenCalledTimes(2);
      });

      it("still asks for the master password of an item while the switch is on", async () => {
        capabilities.read = true;
        const executed = jest.fn();
        register(asking("read", { reprompt: new CipherView() }, executed));
        passwordRepromptService.passwordRepromptCheck.mockResolvedValue(false);

        const outcome = await run();

        expect(outcome).toEqual({ status: "denied" });
        expect(passwordRepromptService.passwordRepromptCheck).toHaveBeenCalledTimes(1);
        expect(confirm).not.toHaveBeenCalled();
        expect(executed).not.toHaveBeenCalled();
      });

      it("treats the switch as off when the setting does not answer before the deadline", async () => {
        capabilitiesNeverAnswer = true;
        const executed = jest.fn();
        register(asking("read", {}, executed));
        confirm.mockResolvedValue({ approved: true });
        const soon = request("asking");
        soon.deadline = Date.now() + 50;

        const outcome = await service.run(soon, userId, signal, tierOn, afterReply);

        expect(outcome).toEqual({ status: "timeout" });
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(executed).not.toHaveBeenCalled();
      });

      it.each(["write", "delete", "sends"] as const)(
        "asks for a %s operation whether or not Read is on",
        async (tier) => {
          capabilities = { read: true, write: true, delete: true, sends: true };
          register(asking(tier, {}));
          confirm.mockResolvedValue({ approved: true });

          await run();

          expect(confirm).toHaveBeenCalledTimes(1);
        },
      );
    });

    describe("remembering", () => {
      beforeEach(() => {
        promptBehavior = AgentAccessPromptType.RememberUntilLock;
        confirm.mockResolvedValue({ approved: true, rememberMs: 15 * 60 * 1000 });
      });

      it("remembers a read for the same verified developer and skips the next dialog", async () => {
        register(asking("read", { rememberScope: "scope" }));

        await run();
        const second = await run();

        expect(second.status).toBe("approved");
        expect(confirm).toHaveBeenCalledTimes(1);
        expect([...remembered]).toEqual(["agent:op:asking:TEAM1:scope"]);
        expect(toastService.showToast).toHaveBeenCalledWith({
          variant: "info",
          message: "agentAccessOperationAutoApproved",
        });
      });

      it("asks again for a different request", async () => {
        register(asking("read", { rememberScope: "scope" }));
        await run();
        register(asking("read", { rememberScope: "another" }));

        await run();

        expect(confirm).toHaveBeenCalledTimes(2);
      });

      it.each(["write", "delete", "sends"] as const)(
        "never remembers a %s operation",
        async (tier) => {
          register(asking(tier, { rememberScope: "scope" }));

          await run();
          await run();

          expect(remembered.size).toBe(0);
          expect(confirm).toHaveBeenCalledTimes(2);
        },
      );

      it("does not offer to remember while the setting is off", async () => {
        promptBehavior = AgentAccessPromptType.Always;
        register(asking("read", { rememberScope: "scope" }));
        confirm.mockImplementation(async (open: () => unknown) => {
          open();
          return { approved: true, rememberMs: 15 * 60 * 1000 };
        });

        await run();

        expect(dialogService.open).toHaveBeenCalledWith(
          ApproveAgentOperationComponent,
          expect.objectContaining({ data: expect.objectContaining({ rememberable: false }) }),
        );
        expect(remembered.size).toBe(0);
      });

      it("does not remember without a scope", async () => {
        register(asking("read", {}));

        await run();

        expect(remembered.size).toBe(0);
      });

      it("does not remember an item that asks for the master password", async () => {
        register(asking("read", { rememberScope: "scope", reprompt: new CipherView() }));

        await run();

        expect(remembered.size).toBe(0);
      });

      it.each([
        [
          "an unverified app",
          { app: { pid: 1, name: "Claude Code" }, chain: [], bundledCli: false },
        ],
        [
          "a platform signature",
          {
            app: { pid: 1, name: "node", signer: { kind: "platform" as const, valid: true } },
            chain: [],
            bundledCli: false,
          },
        ],
        [
          "an invalid signature",
          {
            app: {
              pid: 1,
              name: "x",
              signer: { kind: "developerId" as const, id: "TEAM1", valid: false },
            },
            chain: [],
            bundledCli: false,
          },
        ],
      ])("does not remember for %s", async (_, requester) => {
        register(asking("read", { rememberScope: "scope" }));

        await run(requester);

        expect(remembered.size).toBe(0);
      });

      it("never remembers any registered operation outside the read tier", async () => {
        const registry = (service as unknown as { operations: Map<string, AgentOperation> })
          .operations;
        const writes = [...registry.values()].filter(
          (operation) => operation.tier !== "read" && operation.tier !== "session",
        );
        expect(writes.map((operation) => operation.name)).toEqual(
          expect.arrayContaining([
            "create_folder",
            "edit_folder",
            "create_item",
            "edit_item",
            "delete",
            "restore",
            "move",
            "edit_item_collections",
            "list_send",
            "get_send",
            "create_text_send",
            "edit_send",
            "remove_send_password",
            "delete_send",
          ]),
        );
        const sendId = "b1111111-1111-4111-8111-111111111111";
        const send = Object.assign(new SendView(), {
          id: sendId,
          name: "Wi-Fi",
          type: SendType.Text,
          authType: AuthType.Password,
          revisionDate: new Date("2026-01-01T00:00:00.000Z"),
          deletionDate: new Date(Date.now() + 48 * 3_600_000),
        });
        const sendService = TestBed.inject(SendService);
        Object.defineProperty(sendService, "sendViews$", { get: () => of([send]) });
        const sendPolicyService = TestBed.inject(SendPolicyService);
        for (const [key, value] of Object.entries({
          disableSend$: false,
          whoCanAccess$: null,
          allowedSendTypes$: [SendType.Text],
          deletionDatePolicyInfo$: { deletionHours: null, orgId: null },
          sendAuthRequired$: false,
        })) {
          Object.defineProperty(sendPolicyService, key, { get: () => of(value) });
        }
        const createdSend = Object.assign(new SendView(), send, {
          id: "b2222222-2222-4222-8222-222222222222",
          accessId: "access",
          key: new Uint8Array(16),
        });
        jest.mocked(TestBed.inject(SendApiService).saveView).mockResolvedValue({} as Send);
        jest
          .mocked(TestBed.inject(SendDecryptionService).decryptSend)
          .mockResolvedValue(createdSend);
        jest
          .mocked(TestBed.inject(EnvironmentService).getEnvironment$)
          .mockReturnValue(of({ getSendUrl: () => "https://vault.example.com/#/send/" } as never));
        const folderId = "22222222-2222-4222-8222-222222222222";
        const orgId = "33333333-3333-4333-8333-333333333333";
        const collectionId = "44444444-4444-4444-8444-444444444444";
        const itemIds = {
          edit: "a1111111-1111-4111-8111-111111111111",
          trashed: "a2222222-2222-4222-8222-222222222222",
          personal: "a3333333-3333-4333-8333-333333333333",
          org: "a4444444-4444-4444-8444-444444444444",
        };
        const item = (id: string, extra: Partial<CipherView> = {}) =>
          Object.assign(new CipherView(), {
            id,
            name: "Mail",
            type: CipherType.SecureNote,
            edit: true,
            viewPassword: true,
            revisionDate: new Date("2026-01-01T00:00:00.000Z"),
            ...extra,
          });
        const items = new Map([
          [itemIds.edit, item(itemIds.edit)],
          [itemIds.trashed, item(itemIds.trashed, { deletedDate: new Date() })],
          [itemIds.personal, item(itemIds.personal)],
          [
            itemIds.org,
            item(itemIds.org, { organizationId: orgId, collectionIds: ["x"] } as never),
          ],
        ]);
        folderService.folderViews$.mockReturnValue(
          of([Object.assign(new FolderView(), { id: folderId, name: "Work" })]),
        );
        cipherService.getAllDecryptedForIds.mockImplementation(async (_, ids) =>
          ids.flatMap((id) => (items.has(id) ? [items.get(id)!] : [])),
        );
        cipherService.createWithServer.mockResolvedValue(item(itemIds.edit));
        cipherService.updateWithServer.mockResolvedValue(item(itemIds.edit));
        cipherService.shareWithServer.mockResolvedValue({} as Cipher);
        cipherService.softDeleteWithServer.mockResolvedValue(undefined);
        cipherService.restoreWithServer.mockResolvedValue(undefined);
        cipherService.get.mockResolvedValue({ id: itemIds.org, collectionIds: ["x"] } as Cipher);
        cipherService.saveCollectionsWithServer.mockImplementation(async (cipher) => cipher);
        cipherService.decrypt.mockResolvedValue(items.get(itemIds.org)!);
        cipherAuthorizationService.canEditCipher$.mockReturnValue(of(true));
        cipherAuthorizationService.canDeleteCipher$.mockReturnValue(of(true));
        cipherAuthorizationService.canRestoreCipher$.mockReturnValue(of(true));
        organizationService.organizations$.mockReturnValue(
          of([{ id: orgId, name: "Acme", enabled: true } as never]),
        );
        collectionService.decryptedCollections$.mockReturnValue(
          of([
            Object.assign(
              new CollectionView({ id: collectionId, organizationId: orgId } as never),
              {
                manage: true,
              },
            ),
          ]),
        );
        const args: Record<string, unknown> = {
          create_folder: { name: "New" },
          edit_folder: { id: folderId, name: "New" },
          create_item: { type: "note", name: "Memo" },
          edit_item: { id: itemIds.edit, name: "Other" },
          delete: { object: "item", id: itemIds.edit },
          restore: { id: itemIds.trashed },
          move: { itemId: itemIds.personal, organizationId: orgId, collectionIds: [collectionId] },
          edit_item_collections: {
            itemId: itemIds.org,
            organizationId: orgId,
            collectionIds: [collectionId],
          },
          list_send: {},
          get_send: { id: sendId },
          create_text_send: { name: "Notes", text: "some shared text" },
          edit_send: { id: sendId, name: "Renamed" },
          remove_send_password: { id: sendId },
          delete_send: { id: sendId },
        };
        confirm.mockImplementation(async (open: () => unknown) => {
          open();
          return { approved: true, rememberMs: 15 * 60 * 1000 };
        });

        for (const operation of writes) {
          dialogService.open.mockClear();
          for (let attempt = 0; attempt < 2; attempt++) {
            const asked = request(operation.name, args[operation.name] ?? {});
            const outcome = await service.run(
              { ...asked, requester: developer },
              userId,
              signal,
              tierOn,
              afterReply,
            );
            expect(outcome.status).toBe("approved");
          }

          expect(dialogService.open).toHaveBeenCalledTimes(2);
          for (const [, options] of dialogService.open.mock.calls) {
            expect(options).toEqual(
              expect.objectContaining({
                data: expect.objectContaining({ rememberable: false }),
              }),
            );
          }
          expect(remembered.size).toBe(0);
        }
      });

      it("keeps one developer's approval from answering another's request", async () => {
        register(asking("read", { rememberScope: "scope" }));
        await run();
        const other: AgentRequester = {
          ...developer,
          app: { ...developer.app, signer: { ...developer.app.signer!, id: "TEAM2" } },
        };

        await run(other);

        expect(confirm).toHaveBeenCalledTimes(2);
      });
    });
  });
});
