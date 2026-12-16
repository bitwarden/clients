import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, EMPTY, NEVER, Observable, of, Subject } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AuditService } from "@bitwarden/common/abstractions/audit.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessageListener } from "@bitwarden/common/platform/messaging";
import { SyncService } from "@bitwarden/common/platform/sync";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service.abstraction";
import { SendDecryptionService } from "@bitwarden/common/tools/send/services/send-decryption.service";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderApiServiceAbstraction } from "@bitwarden/common/vault/abstractions/folder/folder-api.service.abstraction";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { TotpService } from "@bitwarden/common/vault/abstractions/totp.service";
import { CipherRepromptType, CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { DialogService, ToastService } from "@bitwarden/components";
import { PasswordGenerationServiceAbstraction } from "@bitwarden/generator-legacy";
import { KeyService } from "@bitwarden/key-management";
import { SendPolicyService } from "@bitwarden/send-ui";
import { LockService, LockSource } from "@bitwarden/unlock";
import { CopyCipherFieldService, PasswordRepromptService } from "@bitwarden/vault";

import { FingerprintPhraseService } from "../../app/accounts/settings-account/security-and-danger";
import { DesktopSettingsService } from "../../platform/services/desktop-settings.service";
import { ApproveAgentOperationComponent } from "../components/approve-agent-operation.component";
import {
  ApproveAgentRequestParams,
  ApproveAgentRequestResult,
} from "../components/approve-agent-request.component";
import {
  AgentAccessPromptType,
  AgentCapabilities,
  DEFAULT_AGENT_CAPABILITIES,
} from "../models/agent-access-setting";
import { AgentRequest, AgentRequester, AgentRequestKind } from "../models/agent-request";
import { AGENT_ACCESS_IPC_CHANNELS } from "../models/ipc-channels";

import { AgentAccessService } from "./agent-access.service";
import { AgentOperationService } from "./agent-ops/agent-operation.service";
import { AgentRequestGate } from "./agent-request-gate.service";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve));

function login(id: string, overrides: Partial<CipherView> = {}): CipherView {
  return {
    id,
    name: `Item ${id}`,
    type: CipherType.Login,
    reprompt: CipherRepromptType.None,
    viewPassword: true,
    login: {
      username: "me",
      password: "hunter2",
      totp: null,
      uris: [{ uri: "https://github.com" }],
    },
    ...overrides,
  } as unknown as CipherView;
}

describe("AgentAccessService", () => {
  let requests: Subject<AgentRequest>;
  let enabled: BehaviorSubject<boolean>;
  let settings: {
    agentAccessEnabled$: Observable<boolean>;
    agentAccessPromptBehavior$: unknown;
    agentAccessCapabilities$: Observable<AgentCapabilities>;
    setAgentAccessEnabled: jest.Mock;
  };
  let toast: ReturnType<typeof mock<ToastService>>;
  let capabilities: BehaviorSubject<AgentCapabilities>;
  let prompt: BehaviorSubject<AgentAccessPromptType>;
  let status: BehaviorSubject<AuthenticationStatus>;
  let account: BehaviorSubject<{ id: UserId } | null>;
  let lastSync: Date | null;
  let ciphers: CipherView[];
  let dialogResult: ApproveAgentRequestResult | undefined;
  let respond: jest.Mock;
  let fullSync: jest.Mock;
  const cipherService = mock<CipherService>();
  const dialogService = mock<DialogService>();
  const reprompt = mock<PasswordRepromptService>();
  const copyCipherField = mock<CopyCipherFieldService>();
  const getCode$ = jest.fn();
  const folderService = mock<FolderService>();
  const auditService = mock<AuditService>();
  let service: AgentAccessService;

  const claude: AgentRequester = {
    app: {
      pid: 3,
      name: "Claude Code",
      signer: { kind: "developerId", id: "Q6L2SF6YDW", organization: "Anthropic PBC", valid: true },
    },
    chain: [],
    bundledCli: false,
  };
  const bundledClaude: AgentRequester = { ...claude, bundledCli: true };
  const send = (
    kind: AgentRequestKind,
    deadline = Date.now() + 60_000,
    requester: AgentRequester = bundledClaude,
  ) => requests.next({ requestId: 7, kind, deadline, requester });
  const runPurpose = { command: "gh pr list", env: { GH_TOKEN: "password" } };
  const run: AgentRequestKind = {
    type: "credential",
    query: { domain: "github.com" },
    purpose: runPurpose,
  };
  const dialogData = (call = 0) =>
    dialogService.open.mock.calls[call][1]?.data as ApproveAgentRequestParams;
  const answer = () => respond.mock.calls.at(-1)?.[1];

  beforeEach(async () => {
    requests = new Subject();
    enabled = new BehaviorSubject(true);
    prompt = new BehaviorSubject<AgentAccessPromptType>(AgentAccessPromptType.Always);
    capabilities = new BehaviorSubject({ ...DEFAULT_AGENT_CAPABILITIES });
    settings = {
      agentAccessEnabled$: enabled,
      agentAccessCapabilities$: capabilities,
      agentAccessPromptBehavior$: prompt,
      setAgentAccessEnabled: jest.fn().mockResolvedValue(undefined),
    };
    ciphers = [login("c1")];
    dialogResult = { approved: true, cipherId: "c1" };
    respond = jest.fn().mockResolvedValue(undefined);
    fullSync = jest.fn().mockResolvedValue(true);
    (global as any).ipc = {
      autofill: {
        agentAccess: {
          respond,
          ready: jest.fn().mockResolvedValue(undefined),
          isLoaded: jest.fn().mockResolvedValue(false),
          init: jest.fn().mockResolvedValue(true),
          stop: jest.fn().mockResolvedValue(undefined),
        },
      },
      platform: { focusWindow: jest.fn() },
    };

    jest.clearAllMocks();
    cipherService.getAllDecryptedForUrl.mockImplementation(async () => ciphers);
    cipherService.getAllDecrypted.mockImplementation(async () => ciphers);
    dialogService.open.mockImplementation(
      () => ({ closed: of(dialogResult), close: jest.fn() }) as any,
    );
    reprompt.passwordRepromptCheck.mockResolvedValue(true);
    copyCipherField.totpAllowed.mockImplementation(async (c) => !!(c as CipherView).login.totp);
    getCode$.mockImplementation(() => of({ code: "123456" }));

    toast = mock<ToastService>();
    account = new BehaviorSubject<{ id: UserId } | null>({ id: "user-1" as UserId });
    status = new BehaviorSubject(AuthenticationStatus.Unlocked);
    lastSync = new Date("2026-11-30T10:00:00.000Z");
    const auth = { activeAccountStatus$: status };
    const i18n = mock<I18nService>();
    i18n.t.mockImplementation((key: string) => key);
    const gate = new AgentRequestGate(
      auth as any,
      { activeAccount$: account } as any,
      toast,
      i18n,
      mock<LogService>(),
    );
    TestBed.configureTestingModule({
      providers: [
        { provide: AccountService, useValue: { activeAccount$: account } },
        { provide: AuthService, useValue: auth },
        { provide: SyncService, useValue: { lastSync$: () => of(lastSync), fullSync } },
        { provide: LockService, useValue: mock<LockService>() },
        {
          provide: VaultTimeoutSettingsService,
          useValue: mock<VaultTimeoutSettingsService>(),
        },
        { provide: CipherService, useValue: cipherService },
        { provide: DialogService, useValue: dialogService },
        { provide: AgentRequestGate, useValue: gate },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: ToastService, useValue: toast },
        { provide: I18nService, useValue: i18n },
        { provide: PasswordRepromptService, useValue: reprompt },
        { provide: CopyCipherFieldService, useValue: copyCipherField },
        { provide: TotpService, useValue: { getCode$ } },
        { provide: FolderService, useValue: folderService },
        { provide: FolderApiServiceAbstraction, useValue: mock<FolderApiServiceAbstraction>() },
        { provide: CipherAuthorizationService, useValue: mock<CipherAuthorizationService>() },
        { provide: RestrictedItemTypesService, useValue: mock<RestrictedItemTypesService>() },
        { provide: PolicyService, useValue: mock<PolicyService>() },
        {
          provide: PasswordGenerationServiceAbstraction,
          useValue: mock<PasswordGenerationServiceAbstraction>(),
        },
        { provide: SendService, useValue: mock<SendService>() },
        { provide: SendApiService, useValue: mock<SendApiService>() },
        { provide: SendDecryptionService, useValue: mock<SendDecryptionService>() },
        { provide: SendPolicyService, useValue: mock<SendPolicyService>() },
        { provide: EnvironmentService, useValue: mock<EnvironmentService>() },
        { provide: KeyService, useValue: mock<KeyService>() },
        { provide: CollectionService, useValue: mock<CollectionService>() },
        { provide: ApiService, useValue: mock<ApiService>() },
        { provide: OrganizationService, useValue: mock<OrganizationService>() },
        { provide: AuditService, useValue: auditService },
        { provide: FingerprintPhraseService, useValue: mock<FingerprintPhraseService>() },
        {
          provide: MessageListener,
          useValue: {
            messages$: (def: { command: string }) =>
              def.command === AGENT_ACCESS_IPC_CHANNELS.REQUEST ? requests : EMPTY,
          },
        },
        { provide: DesktopSettingsService, useValue: settings },
      ],
    });
    service = TestBed.inject(AgentAccessService);
    await service.init();
  });

  afterEach(() => {
    service.ngOnDestroy();
    jest.useRealTimers();
  });

  describe("operations", () => {
    const statusRequest: AgentRequestKind = { type: "operation", op: "status", argsJson: "{}" };

    it("answers status with the lock state and last sync, and no dialog", async () => {
      send(statusRequest);
      await flush();

      expect(dialogService.open).not.toHaveBeenCalled();
      expect(answer()).toEqual({
        status: "approved",
        resultJson: '{"locked":false,"lastSync":"2026-11-30T10:00:00.000Z"}',
      });
    });

    it("answers status while the vault is locked, without asking to unlock", async () => {
      status.next(AuthenticationStatus.Locked);
      lastSync = null;
      send(statusRequest);
      await flush();

      expect(answer()).toEqual({
        status: "approved",
        resultJson: '{"locked":true,"lastSync":null}',
      });
      expect(toast.showToast).not.toHaveBeenCalled();
      expect(cipherService.getAllDecrypted).not.toHaveBeenCalled();
    });

    it("refuses status when agent access is off", async () => {
      enabled.next(false);
      send(statusRequest);
      await flush();

      expect(answer()).toEqual({ status: "denied" });
    });

    it.each([
      ["unknown operation", { type: "operation", op: "nope", argsJson: "{}" }],
      ["extra arguments", { type: "operation", op: "status", argsJson: '{"a":1}' }],
      ["arguments that are not JSON", { type: "operation", op: "status", argsJson: "{" }],
      ["arguments that are not an object", { type: "operation", op: "status", argsJson: "[]" }],
    ] as [string, AgentRequestKind][])("answers error for %s", async (_, kind) => {
      send(kind);
      await flush();

      expect(answer()).toEqual({ status: "error" });
    });

    it("never offers an operation's answer as a credential", async () => {
      send(statusRequest);
      await flush();

      expect(answer().credential).toBeUndefined();
    });
  });

  describe("read operations", () => {
    const listItems: AgentRequestKind = {
      type: "operation",
      op: "list",
      argsJson: '{"type":"items"}',
    };
    const listFolders: AgentRequestKind = {
      type: "operation",
      op: "list",
      argsJson: '{"type":"folders"}',
    };
    const guid = "00000000-0000-4000-8000-000000000001";

    beforeEach(() => {
      ciphers = [login(guid, { name: "GitHub", isDeleted: false })];
      (cipherService.cipherListViews$ as jest.Mock).mockImplementation(() => of(ciphers));
      cipherService.getAllDecryptedForIds.mockImplementation(async () => ciphers);
      folderService.folderViews$.mockReturnValue(of([]));
    });

    it("answers a list of items with summaries after the user allows", async () => {
      send(listItems);
      await flush();

      expect(dialogService.open).toHaveBeenCalledTimes(1);
      expect(dialogService.open.mock.calls[0][0]).toBe(ApproveAgentOperationComponent);
      const result = JSON.parse(answer().resultJson);
      expect(answer().status).toBe("approved");
      expect(result.items).toEqual([expect.objectContaining({ id: guid, name: "GitHub" })]);
      expect(answer().resultJson).not.toContain("hunter2");
    });

    it("asks before answering a list of folders while Read is off", async () => {
      send(listFolders);
      await flush();

      expect(dialogService.open).toHaveBeenCalledTimes(1);
      expect(answer()).toEqual({ status: "approved", resultJson: '{"folders":[]}' });
    });

    it("answers a list of folders without a dialog while Read is on", async () => {
      capabilities.next({ ...DEFAULT_AGENT_CAPABILITIES, read: true });
      send(listFolders);
      await flush();

      expect(dialogService.open).not.toHaveBeenCalled();
      expect(answer()).toEqual({ status: "approved", resultJson: '{"folders":[]}' });
    });

    it("answers denied when the user refuses, and returns nothing", async () => {
      dialogResult = { approved: false };
      send(listItems);
      await flush();

      expect(answer()).toEqual({ status: "denied" });
      expect(cipherService.getAllDecryptedForIds).not.toHaveBeenCalled();
    });

    it("asks for a list of items, not refuses, while every tier is off", async () => {
      capabilities.next({ read: false, write: false, delete: false, sends: false });
      send(listItems);
      await flush();

      expect(dialogService.open).toHaveBeenCalledTimes(1);
      expect(answer().status).toBe("approved");
      expect(toast.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: "agentAccessDisabledTier" }),
      );
    });

    it("lists items without a dialog while Read is on", async () => {
      capabilities.next({ ...DEFAULT_AGENT_CAPABILITIES, read: true });
      send(listItems);
      await flush();

      expect(dialogService.open).not.toHaveBeenCalled();
      expect(answer().status).toBe("approved");
      expect(JSON.parse(answer().resultJson).items).toEqual([
        expect.objectContaining({ id: guid, name: "GitHub" }),
      ]);
    });

    it("answers an approved read when Read is switched on while the dialog is open", async () => {
      dialogService.open.mockImplementation(() => {
        capabilities.next({ ...DEFAULT_AGENT_CAPABILITIES, read: true });
        return { closed: of({ approved: true }), close: jest.fn() } as any;
      });
      send(listItems);
      await flush();

      expect(answer().status).toBe("approved");
    });

    it("asks for a read of an item that needs the master password, even while Read is on", async () => {
      capabilities.next({ ...DEFAULT_AGENT_CAPABILITIES, read: true });
      ciphers = [
        login(guid, { name: "GitHub", isDeleted: false, reprompt: CipherRepromptType.Password }),
      ];
      reprompt.passwordRepromptCheck.mockResolvedValue(false);
      send({
        type: "operation",
        op: "get",
        argsJson: JSON.stringify({ object: "item", id: guid }),
      });
      await flush();

      expect(reprompt.passwordRepromptCheck).toHaveBeenCalledTimes(1);
      expect(dialogService.open).not.toHaveBeenCalled();
      expect(answer()).toEqual({ status: "denied" });
    });

    it("waits for an unlock before reading, and says why", async () => {
      status.next(AuthenticationStatus.Locked);
      send(listFolders);
      await flush();

      expect(toast.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "agentAccessReadUnlockRequired" }),
      );
      expect(respond).not.toHaveBeenCalled();
    });

    it("answers generate while the vault is locked, with no value", async () => {
      status.next(AuthenticationStatus.Locked);
      send({ type: "operation", op: "generate", argsJson: "{}" });
      await flush();

      expect(answer().status).toBe("approved");
      expect(JSON.parse(answer().resultJson).generated).toBe(false);
      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("answers error for a get of a password, and opens no dialog", async () => {
      send({
        type: "operation",
        op: "get",
        argsJson: JSON.stringify({ object: "password", id: guid }),
      });
      await flush();

      expect(answer()).toEqual({ status: "error" });
      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("answers not found for an item that does not exist", async () => {
      ciphers = [];
      send({
        type: "operation",
        op: "get",
        argsJson: JSON.stringify({ object: "item", id: guid }),
      });
      await flush();

      expect(answer()).toEqual({ status: "notFound" });
    });

    describe("remembering a read", () => {
      beforeEach(() => {
        prompt.next(AgentAccessPromptType.RememberUntilLock);
        dialogResult = { approved: true, rememberMs: 15 * 60 * 1000 };
      });

      it("skips the dialog for the same read from the same developer", async () => {
        send(listItems);
        await flush();
        send(listItems);
        await flush();

        expect(dialogService.open).toHaveBeenCalledTimes(1);
        expect(respond).toHaveBeenCalledTimes(2);
        expect(answer().status).toBe("approved");
      });

      it("asks again after the vault locks", async () => {
        send(listItems);
        await flush();
        status.next(AuthenticationStatus.Locked);
        status.next(AuthenticationStatus.Unlocked);
        send(listItems);
        await flush();

        expect(dialogService.open).toHaveBeenCalledTimes(2);
      });

      it("asks again for a read of something else", async () => {
        send(listItems);
        await flush();
        send({ ...listItems, argsJson: '{"type":"items","search":"git"}' });
        await flush();

        expect(dialogService.open).toHaveBeenCalledTimes(2);
      });

      it("does not remember a read for an item that asks for the master password", async () => {
        ciphers = [login(guid, { reprompt: CipherRepromptType.Password })];
        const get: AgentRequestKind = {
          type: "operation",
          op: "get",
          argsJson: JSON.stringify({ object: "username", id: guid }),
        };

        send(get);
        await flush();
        send(get);
        await flush();

        expect(dialogService.open).toHaveBeenCalledTimes(2);
      });
    });
  });

  describe("session operations that wait for an unlock", () => {
    const unlock: AgentRequestKind = { type: "operation", op: "unlock", argsJson: "{}" };
    const sync: AgentRequestKind = { type: "operation", op: "sync", argsJson: "{}" };

    it.each([
      [
        "unlock",
        unlock,
        "agentAccessUnlockOperationRequired",
        "agentAccessUnlockOperationTimeout",
        '{"locked":false}',
      ],
      [
        "sync",
        sync,
        "agentAccessSyncUnlockRequired",
        "agentAccessSyncUnlockTimeout",
        '{"synced":true}',
      ],
    ] as [string, AgentRequestKind, string, string, string][])(
      "%s focuses the window, says why, and answers once the vault is unlocked",
      async (_, kind, required, _timeout, resultJson) => {
        status.next(AuthenticationStatus.Locked);
        send(kind);
        await flush();

        expect(ipc.platform.focusWindow).toHaveBeenCalled();
        expect(toast.showToast).toHaveBeenCalledWith({ variant: "info", message: required });
        expect(respond).not.toHaveBeenCalled();
        expect(fullSync).not.toHaveBeenCalled();

        status.next(AuthenticationStatus.Unlocked);
        await flush();

        expect(dialogService.open).not.toHaveBeenCalled();
        expect(answer()).toEqual({ status: "approved", resultJson });
      },
    );

    it("answers a rate limited sync without focusing the window or waiting", async () => {
      send(sync);
      await flush();
      respond.mockClear();
      jest.mocked(ipc.platform.focusWindow).mockClear();
      status.next(AuthenticationStatus.Locked);

      send(sync);
      await flush();

      expect(ipc.platform.focusWindow).not.toHaveBeenCalled();
      expect(answer()).toEqual({
        status: "approved",
        resultJson: '{"synced":false,"rateLimited":true}',
      });
    });

    it("syncs only after the unlock", async () => {
      status.next(AuthenticationStatus.Locked);
      send(sync);
      await flush();
      status.next(AuthenticationStatus.Unlocked);
      await flush();

      expect(fullSync).toHaveBeenCalledTimes(1);
      expect(fullSync).toHaveBeenCalledWith(true);
    });

    it.each([
      ["unlock", unlock, "agentAccessUnlockOperationTimeout"],
      ["sync", sync, "agentAccessSyncUnlockTimeout"],
    ] as [string, AgentRequestKind, string][])(
      "%s answers locked at the deadline, says so, and blocks a requester that keeps waiting out",
      async (_, kind, timeout) => {
        status.next(AuthenticationStatus.Locked);
        for (let i = 0; i < 2; i++) {
          send(kind, Date.now() + 20);
          await new Promise<void>((resolve) => setTimeout(resolve, 60));

          expect(answer()).toEqual({ status: "locked" });
        }

        expect(toast.showToast).toHaveBeenCalledWith({ variant: "error", message: timeout });
        expect(toast.showToast).not.toHaveBeenCalledWith(
          expect.objectContaining({ variant: "warning" }),
        );

        send(kind, Date.now() + 20);
        await new Promise<void>((resolve) => setTimeout(resolve, 60));

        expect(toast.showToast).toHaveBeenCalledWith(
          expect.objectContaining({ variant: "warning" }),
        );
        jest.mocked(ipc.platform.focusWindow).mockClear();
        send(kind, Date.now() + 20);
        await flush();

        expect(ipc.platform.focusWindow).not.toHaveBeenCalled();
        expect(answer()).toEqual({ status: "denied" });
        expect(fullSync).not.toHaveBeenCalled();
      },
    );

    it("does not count a sync or unlock that the user unlocked for", async () => {
      for (let i = 0; i < 4; i++) {
        status.next(AuthenticationStatus.Locked);
        send(unlock);
        await flush();
        status.next(AuthenticationStatus.Unlocked);
        await flush();
      }

      expect(answer().status).toBe("approved");
      expect(toast.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ variant: "warning" }),
      );
    });

    it("does not use the login request copy", async () => {
      status.next(AuthenticationStatus.Locked);
      send(unlock);
      await flush();

      expect(toast.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: "agentAccessUnlockRequired" }),
      );
    });

    it("still uses the login request copy for a credential request", async () => {
      status.next(AuthenticationStatus.Locked);
      send(run);
      await flush();

      expect(toast.showToast).toHaveBeenCalledWith({
        variant: "info",
        message: "agentAccessUnlockRequired",
      });
    });

    it("lock answers while locked, with no unlock wait and no toast", async () => {
      status.next(AuthenticationStatus.Locked);
      send({ type: "operation", op: "lock", argsJson: "{}" });
      await flush();

      expect(answer()).toEqual({ status: "approved", resultJson: '{"locked":true}' });
      expect(toast.showToast).not.toHaveBeenCalled();
    });

    it("lock locks an unlocked vault and tells the user, after the answer is sent", async () => {
      const order: string[] = [];
      respond.mockImplementation(async () => void order.push("respond"));
      jest.mocked(TestBed.inject(LockService).lock).mockImplementation(async () => {
        order.push("lock");
      });
      jest.mocked(TestBed.inject(VaultTimeoutSettingsService).canLock).mockResolvedValue(true);
      send({ type: "operation", op: "lock", argsJson: "{}" });
      await flush();

      expect(order).toEqual(["respond", "lock"]);
      expect(TestBed.inject(LockService).lock).toHaveBeenCalledWith("user-1", LockSource.Manual);
      expect(toast.showToast).toHaveBeenCalledWith({
        variant: "info",
        message: "agentAccessVaultLocked",
      });
      expect(answer().status).toBe("approved");
    });

    it("lock logs a failed lock after the answer and tells the user", async () => {
      const error = new Error("timed out");
      jest.mocked(TestBed.inject(LockService).lock).mockRejectedValue(error);
      jest.mocked(TestBed.inject(VaultTimeoutSettingsService).canLock).mockResolvedValue(true);
      send({ type: "operation", op: "lock", argsJson: "{}" });
      await flush();

      expect(answer().status).toBe("approved");
      expect(TestBed.inject(LogService).error).toHaveBeenCalledWith(
        "Agent operation failed after its answer was sent",
        error,
      );
      expect(toast.showToast).toHaveBeenLastCalledWith({
        variant: "error",
        message: "agentAccessVaultLockFailed",
      });
    });

    it("lock still locks when the answer could not be sent", async () => {
      respond.mockRejectedValue(new Error("ipc closed"));
      jest.mocked(TestBed.inject(VaultTimeoutSettingsService).canLock).mockResolvedValue(true);
      send({ type: "operation", op: "lock", argsJson: "{}" });
      await flush();

      expect(TestBed.inject(LockService).lock).toHaveBeenCalled();
    });

    it("lock does not lock for a request that is not approved", async () => {
      jest.mocked(TestBed.inject(VaultTimeoutSettingsService).canLock).mockResolvedValue(false);
      send({ type: "operation", op: "lock", argsJson: "{}" });
      await flush();

      expect(answer()).toEqual({ status: "error" });
      expect(TestBed.inject(LockService).lock).not.toHaveBeenCalled();
    });
  });

  describe("capability tiers", () => {
    const statusRequest: AgentRequestKind = { type: "operation", op: "status", argsJson: "{}" };
    const needs = (tier: "read" | "write" | "delete" | "sends") =>
      jest.spyOn(TestBed.inject(AgentOperationService), "tierOf").mockReturnValue(tier);

    it.each(["write", "delete", "sends"] as const)(
      "answers disabled for a %s operation while it is off, and says why",
      async (tier) => {
        needs(tier);
        send(statusRequest);
        await flush();

        expect(answer()).toEqual({ status: "disabled" });
        expect(toast.showToast).toHaveBeenCalledWith(expect.objectContaining({ variant: "info" }));
        expect(dialogService.open).not.toHaveBeenCalled();
      },
    );

    it("answers disabled without asking to unlock a locked vault", async () => {
      needs("write");
      status.next(AuthenticationStatus.Locked);
      send(statusRequest);
      await flush();

      expect(answer()).toEqual({ status: "disabled" });
      expect(toast.showToast).toHaveBeenCalledTimes(1);
      expect(ipc.platform.focusWindow).not.toHaveBeenCalled();
    });

    it.each([false, true])("never refuses a read for its switch (Read on: %s)", async (read) => {
      needs("read");
      capabilities.next({ read, write: false, delete: false, sends: false });
      send(statusRequest);
      await flush();

      expect(answer().status).toBe("approved");
      expect(toast.showToast).not.toHaveBeenCalled();
    });

    it("still refuses a write while Read is on", async () => {
      needs("write");
      capabilities.next({ read: true, write: false, delete: false, sends: false });
      send(statusRequest);
      await flush();

      expect(answer()).toEqual({ status: "disabled" });
    });

    it("follows a tier being switched on", async () => {
      needs("write");
      capabilities.next({ ...DEFAULT_AGENT_CAPABILITIES, write: true });
      send(statusRequest);
      await flush();

      expect(answer().status).toBe("approved");
    });

    it("answers denied, not disabled, when agent access itself is off", async () => {
      needs("write");
      enabled.next(false);
      send(statusRequest);
      await flush();

      expect(answer()).toEqual({ status: "denied" });
      expect(toast.showToast).not.toHaveBeenCalled();
    });

    it("does not count requests refused while agent access is off", async () => {
      enabled.next(false);
      for (let i = 0; i < 4; i++) {
        send(statusRequest);
        await flush();
      }
      enabled.next(true);
      send(statusRequest);
      await flush();

      expect(answer().status).toBe("approved");
      expect(toast.showToast).not.toHaveBeenCalled();
    });

    it("never turns a session operation off", async () => {
      capabilities.next({ read: false, write: false, delete: false, sends: false });
      send(statusRequest);
      await flush();

      expect(answer().status).toBe("approved");
    });

    it("treats an unknown operation as having no tier, so it fails like any other", async () => {
      send({ type: "operation", op: "no-such-operation", argsJson: "{}" });
      await flush();

      expect(answer()).toEqual({ status: "error" });
      expect(toast.showToast).not.toHaveBeenCalled();
    });

    it("refuses a request that waited for unlock while its tier was switched off", async () => {
      needs("write");
      jest.spyOn(TestBed.inject(AgentOperationService), "requiresUnlock").mockReturnValue(true);
      capabilities.next({ ...DEFAULT_AGENT_CAPABILITIES, write: true });
      status.next(AuthenticationStatus.Locked);
      send({ type: "operation", op: "status", argsJson: "{}" });
      await flush();
      capabilities.next({ ...DEFAULT_AGENT_CAPABILITIES });
      status.next(AuthenticationStatus.Unlocked);
      await flush();

      expect(answer()).toEqual({ status: "disabled" });
    });

    it("shows the tier hint once for a burst of refused requests", async () => {
      needs("write");
      for (let i = 0; i < 5; i++) {
        send(statusRequest);
        await flush();
      }

      expect(toast.showToast).toHaveBeenCalledTimes(1);
    });

    it("does not count a disabled answer as a denial", async () => {
      needs("write");
      for (let i = 0; i < 5; i++) {
        send(statusRequest);
        await flush();
      }
      jest.spyOn(TestBed.inject(AgentOperationService), "tierOf").mockReturnValue("session");
      send(statusRequest);
      await flush();

      expect(answer().status).toBe("approved");
    });
  });

  describe("capability tiers without an answer from the settings", () => {
    const statusRequest: AgentRequestKind = { type: "operation", op: "status", argsJson: "{}" };

    beforeEach(() => {
      jest.spyOn(TestBed.inject(AgentOperationService), "tierOf").mockReturnValue("write");
    });

    it("answers locked at once when nobody is signed in, though the tiers never emit", async () => {
      settings.agentAccessCapabilities$ = NEVER;
      account.next(null);
      send(statusRequest);
      await flush();

      expect(answer()).toEqual({ status: "locked" });
      expect(respond).toHaveBeenCalledTimes(1);
      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("does not count that answer as a denial", async () => {
      settings.agentAccessCapabilities$ = NEVER;
      account.next(null);
      for (let i = 0; i < 4; i++) {
        send(statusRequest);
        await flush();
      }

      expect(toast.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ variant: "warning" }),
      );
    });

    it("stops waiting for the tiers at the deadline and treats them as off", async () => {
      settings.agentAccessCapabilities$ = NEVER;
      send(statusRequest, Date.now() + 50);
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(answer()).toEqual({ status: "disabled" });
      expect(respond).toHaveBeenCalledTimes(1);
    });
  });

  describe("tier switched off while a dialog is open", () => {
    it("answers disabled and does not execute", async () => {
      jest.spyOn(TestBed.inject(AgentOperationService), "tierOf").mockReturnValue("write");
      capabilities.next({ ...DEFAULT_AGENT_CAPABILITIES, write: true });
      const executed = jest.fn();
      let approve!: () => void;
      const approved = new Promise<void>((resolve) => (approve = resolve));
      (
        TestBed.inject(AgentOperationService) as unknown as {
          operations: Map<string, unknown>;
        }
      ).operations.set("writing", {
        name: "writing",
        tier: "write",
        requiresUnlock: true,
        validate: (): undefined => undefined,
        execute: async (_: unknown, context: { assertTierOn: () => Promise<void> }) => {
          await approved;
          await context.assertTierOn();
          executed();
          return {};
        },
      });

      send({ type: "operation", op: "writing", argsJson: "{}" });
      await flush();
      capabilities.next({ ...DEFAULT_AGENT_CAPABILITIES });
      approve();
      await flush();

      expect(answer()).toEqual({ status: "disabled" });
      expect(executed).not.toHaveBeenCalled();
    });
  });

  describe("a request sent again with the same id", () => {
    it("is answered once when it is refused before the gate", async () => {
      jest.spyOn(TestBed.inject(AgentOperationService), "tierOf").mockReturnValue("write");
      const kind: AgentRequestKind = { type: "operation", op: "status", argsJson: "{}" };
      send(kind);
      send(kind);
      await flush();

      expect(respond).toHaveBeenCalledTimes(1);
    });
  });

  describe("denial rate limit", () => {
    const deny = async (n: number) => {
      dialogResult = { approved: false };
      for (let i = 0; i < n; i++) {
        send(run);
        await flush();
      }
    };

    it("asks again after two denials", async () => {
      await deny(2);
      dialogService.open.mockClear();
      send(run);
      await flush();

      expect(dialogService.open).toHaveBeenCalledTimes(1);
    });

    it("refuses without a prompt after three denials, and warns once", async () => {
      await deny(3);

      expect(toast.showToast).toHaveBeenCalledTimes(1);
      expect(toast.showToast).toHaveBeenCalledWith(expect.objectContaining({ variant: "warning" }));
      dialogService.open.mockClear();
      send(run);
      await flush();

      expect(dialogService.open).not.toHaveBeenCalled();
      expect(answer()).toEqual({ status: "denied" });
      expect(toast.showToast).toHaveBeenCalledTimes(1);
    });

    it("refuses an operation that would open a prompt from a blocked requester", async () => {
      await deny(3);
      send({ type: "operation", op: "list", argsJson: '{"type":"items"}' });
      await flush();

      expect(answer()).toEqual({ status: "denied" });
    });

    it.each(["status", "lock"])(
      "still answers the %s session operation from a blocked requester",
      async (op) => {
        await deny(3);
        respond.mockClear();
        send({ type: "operation", op, argsJson: "{}" });
        await flush();

        expect(answer()).not.toEqual({ status: "denied" });
      },
    );

    it.each(["sync", "unlock"])(
      "refuses %s from a blocked requester without focusing the window",
      async (op) => {
        await deny(3);
        respond.mockClear();
        status.next(AuthenticationStatus.Locked);
        jest.mocked(ipc.platform.focusWindow).mockClear();
        send({ type: "operation", op, argsJson: "{}" });
        await flush();

        expect(ipc.platform.focusWindow).not.toHaveBeenCalled();
        expect(answer()).toEqual({ status: "denied" });
      },
    );

    it("keeps reporting status for the tool list while the requester is blocked", async () => {
      await deny(3);
      respond.mockClear();
      send({ type: "operation", op: "status", argsJson: "{}" });
      await flush();

      expect(answer().status).toBe("approved");
    });

    it("refuses a request that was queued before the block started", async () => {
      dialogResult = { approved: false };
      let calls = 0;
      dialogService.open.mockImplementation(() => {
        calls++;
        return { closed: of(dialogResult), close: jest.fn() } as any;
      });
      for (let id = 1; id <= 5; id++) {
        requests.next({
          requestId: id,
          kind: run,
          deadline: Date.now() + 60_000,
          requester: bundledClaude,
        });
      }
      await flush();
      await flush();

      expect(calls).toBe(3);
    });

    it("lifts a block when agent access is switched off and on", async () => {
      await deny(3);
      enabled.next(false);
      enabled.next(true);
      dialogResult = { approved: true, cipherId: "c1" };
      send(run);
      await flush();

      expect(answer().status).toBe("approved");
    });

    it("lets the requester back in after five minutes", async () => {
      jest.useFakeTimers({ doNotFake: ["setTimeout", "nextTick", "setImmediate"] });
      await deny(3);
      jest.setSystemTime(Date.now() + 5 * 60_000);
      dialogResult = { approved: true, cipherId: "c1" };
      send(run, Date.now() + 60_000);
      await flush();

      expect(answer().status).toBe("approved");
    });

    it("does not count prompts the gate closed on a lock or account switch", async () => {
      dialogService.open.mockImplementation(
        () => ({ closed: new Subject(), close: jest.fn() }) as any,
      );
      for (let i = 0; i < 3; i++) {
        send(run);
        await flush();
        TestBed.inject(AgentRequestGate).cancelAll();
        await flush();
      }
      dialogService.open.mockImplementation(
        () => ({ closed: of(dialogResult), close: jest.fn() }) as any,
      );
      send(run);
      await flush();

      expect(dialogService.open).toHaveBeenCalledTimes(4);
      expect(answer().status).toBe("approved");
      expect(toast.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ variant: "warning" }),
      );
    });

    it("does not block another requester", async () => {
      await deny(3);
      dialogResult = { approved: true, cipherId: "c1" };
      const other: AgentRequester = {
        ...bundledClaude,
        app: { ...claude.app, signer: { kind: "developerId", id: "OTHER", valid: true } },
      };
      send(run, Date.now() + 60_000, other);
      await flush();

      expect(answer().status).toBe("approved");
    });

    it("does not count approvals", async () => {
      dialogResult = { approved: true, cipherId: "c1" };
      for (let i = 0; i < 5; i++) {
        send(run);
        await flush();
      }

      expect(toast.showToast).not.toHaveBeenCalled();
    });
  });

  describe("finding by id or search", () => {
    const views = (...items: Array<Partial<CipherView> & { id: string }>) =>
      items.map((i) => ({ ...login(i.id), ...i }) as unknown as CipherView);

    beforeEach(() => {
      (cipherService.cipherListViews$ as jest.Mock).mockImplementation(() =>
        of(
          views(
            { id: "c1", name: "GitHub" },
            { id: "c2", name: "GitLab" },
            { id: "c3", name: "GitHub old", isDeleted: true },
            { id: "c4", name: "GitHub archived", isArchived: true } as any,
            { id: "c5", name: "GitHub card", type: CipherType.Card },
          ),
        ),
      );
      cipherService.getAllDecryptedForIds.mockImplementation(async (_, ids) =>
        ids.map((id) => login(id)),
      );
    });

    it("decrypts only the matching usable items, never the whole vault", async () => {
      send({ ...run, query: { search: "GIT" } });
      await flush();

      expect(cipherService.getAllDecryptedForIds).toHaveBeenCalledWith("user-1", ["c1", "c2"]);
      expect(cipherService.getAllDecrypted).not.toHaveBeenCalled();
      expect(dialogData().candidates.map((c) => c.id)).toEqual(["c1", "c2"]);
    });

    it("finds one item by id", async () => {
      send({ ...run, query: { id: "c2" } });
      await flush();

      expect(cipherService.getAllDecryptedForIds).toHaveBeenCalledWith("user-1", ["c2"]);
      expect(dialogData().candidates.map((c) => c.id)).toEqual(["c2"]);
    });

    it.each([
      ["a deleted item", "c3"],
      ["an archived item", "c4"],
      ["a card", "c5"],
      ["an unknown id", "nope"],
    ])("answers notFound for %s, decrypting nothing", async (_, id) => {
      send({ ...run, query: { id } });
      await flush();

      expect(answer()).toEqual({ status: "notFound" });
      expect(cipherService.getAllDecryptedForIds).not.toHaveBeenCalled();
    });

    it("answers notFound for an empty query", async () => {
      send({ ...run, query: {} });
      await flush();

      expect(answer()).toEqual({ status: "notFound" });
      expect(cipherService.getAllDecryptedForIds).not.toHaveBeenCalled();
    });
  });

  it("releases the payload the dialog showed once the user authorizes", async () => {
    send(run);
    await flush();

    expect(cipherService.getAllDecryptedForUrl).toHaveBeenCalledWith(
      "https://github.com",
      "user-1",
    );
    expect(respond).toHaveBeenCalledWith(7, {
      status: "approved",
      credential: {
        credentialId: "c1",
        username: "me",
        password: "hunter2",
        totp: undefined,
      },
    });
  });

  it("answers notFound without a dialog", async () => {
    ciphers = [];
    send(run);
    await flush();

    expect(dialogService.open).not.toHaveBeenCalled();
    expect(answer()).toEqual({ status: "notFound" });
  });

  it("withholds password and TOTP the user may not view", async () => {
    ciphers = [login("c1", { viewPassword: false })];
    send(run);
    await flush();

    const candidates = dialogData().candidates;
    expect(candidates[0].fields).toEqual(["username"]);
    expect(answer().credential).toEqual(
      expect.objectContaining({ username: "me", password: undefined, totp: undefined }),
    );
  });

  it("generates the TOTP code only once the user approves", async () => {
    ciphers = [login("c1", { login: { username: "me", totp: "otpauth://x" } as any })];
    dialogService.open.mockImplementation(() => {
      expect(getCode$).not.toHaveBeenCalled();
      return { closed: of(dialogResult), close: jest.fn() } as any;
    });
    send(run);
    await flush();

    expect(dialogData().candidates[0].fields).toEqual(["username", "totp"]);
    expect(answer().credential.totp).toBe("123456");
  });

  it("withholds TOTP the account may not use", async () => {
    ciphers = [login("c1", { login: { username: "me", totp: "otpauth://x" } as any })];
    copyCipherField.totpAllowed.mockResolvedValue(false);
    send(run);
    await flush();

    expect(dialogData().candidates[0].fields).toEqual(["username"]);
    expect(getCode$).not.toHaveBeenCalled();
    expect(answer().credential.totp).toBeUndefined();
  });

  it("denies when the master password reprompt fails", async () => {
    ciphers = [login("c1", { reprompt: CipherRepromptType.Password })];
    reprompt.passwordRepromptCheck.mockResolvedValue(false);
    send(run);
    await flush();

    expect(answer()).toEqual({ status: "denied" });
  });

  it("releases the item picked from several matches", async () => {
    ciphers = [login("c1"), login("c2", { login: { username: "other" } as any })];
    dialogResult = { approved: true, cipherId: "c2" };
    send(run);
    await flush();

    expect(answer().credential.credentialId).toBe("c2");
  });

  it("remembers a run until lock when asked to", async () => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    dialogResult = { approved: true, cipherId: "c1", rememberMs: 15 * 60 * 1000 };
    send(run, undefined, bundledClaude);
    await flush();
    send(run, undefined, bundledClaude);
    await flush();

    expect(dialogService.open).toHaveBeenCalledTimes(1);
    expect(answer().status).toBe("approved");
  });

  describe("a login only goes into a command run by the bundled CLI", () => {
    const refused = async (kind: AgentRequestKind, requester: AgentRequester) => {
      send(kind, undefined, requester);
      await flush();

      expect(answer()).toEqual({ status: "refused" });
      expect(dialogService.open).not.toHaveBeenCalled();
      expect(cipherService.getAllDecryptedForUrl).not.toHaveBeenCalled();
    };

    it("refuses a client that is not the bundled CLI, even with env", async () => {
      await refused(run, claude);
    });

    it.each([
      ["no purpose", undefined],
      ["no variable to set", { command: "gh pr list", env: {} }],
      ["only fields", { env: {}, fields: ["password"] }],
    ])("refuses a request with %s", async (_, purpose) => {
      await refused(
        { type: "credential", query: { domain: "github.com" }, purpose },
        bundledClaude,
      );
    });

    it("refuses before asking to unlock a locked vault", async () => {
      status.next(AuthenticationStatus.Locked);

      await refused(run, claude);

      expect(toast.showToast).not.toHaveBeenCalled();
    });

    it("does not count a refusal as a denial", async () => {
      for (let i = 0; i < 5; i++) {
        send(run, undefined, claude);
        await flush();
      }
      send(run);
      await flush();

      expect(dialogService.open).toHaveBeenCalledTimes(1);
      expect(answer().status).toBe("approved");
    });

    it("refuses a client that was not the one remembered", async () => {
      prompt.next(AgentAccessPromptType.RememberUntilLock);
      dialogResult = { approved: true, cipherId: "c1", rememberMs: 15 * 60 * 1000 };
      send(run);
      await flush();
      send(run, undefined, claude);
      await flush();

      expect(dialogService.open).toHaveBeenCalledTimes(1);
      expect(answer()).toEqual({ status: "refused" });
    });
  });

  it("never remembers a requester it can't identify", async () => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    dialogResult = { approved: true, cipherId: "c1", rememberMs: 15 * 60 * 1000 };
    const adHoc: AgentRequester = {
      app: { pid: 3, name: "tool", signer: { kind: "adHoc", valid: true } },
      chain: [],
      bundledCli: false,
    };
    send(run, undefined, { ...adHoc, bundledCli: true });
    await flush();
    send(run, undefined, { ...adHoc, bundledCli: true });
    await flush();

    expect(dialogData().rememberable).toBe(false);
    expect(dialogService.open).toHaveBeenCalledTimes(2);
  });

  it("releases and lists only the requested fields", async () => {
    const usernameOnly: AgentRequestKind = {
      ...run,
      purpose: { ...runPurpose, fields: ["username"] },
    };
    send(usernameOnly);
    await flush();

    expect(dialogData().candidates[0].fields).toEqual(["username"]);
    expect(answer().credential).toMatchObject({ username: "me", password: undefined });
  });

  it("answers notFound when no item has a requested field", async () => {
    send({ ...run, purpose: { ...runPurpose, fields: ["totp"] } });
    await flush();

    expect(answer().status).toBe("notFound");
    expect(dialogService.open).not.toHaveBeenCalled();
  });

  it("does not let a remembered username cover a later password request", async () => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    dialogResult = { approved: true, cipherId: "c1", rememberMs: 15 * 60 * 1000 };
    const withFields = (fields: string[]) => ({
      ...run,
      purpose: { ...run.purpose!, fields },
    });
    send(withFields(["username"]), undefined, bundledClaude);
    await flush();
    send(withFields(["password"]), undefined, bundledClaude);
    await flush();

    expect(dialogService.open).toHaveBeenCalledTimes(2);
  });

  it("does not let a remembered run cover a different command", async () => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    dialogResult = { approved: true, cipherId: "c1", rememberMs: 15 * 60 * 1000 };
    send(run, undefined, bundledClaude);
    await flush();
    send({ ...run, purpose: { ...run.purpose!, command: "sh -c evil" } }, undefined, bundledClaude);
    await flush();

    expect(dialogService.open).toHaveBeenCalledTimes(2);
  });

  it("tells the user when a remembered approval answers silently", async () => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    dialogResult = { approved: true, cipherId: "c1", rememberMs: 15 * 60 * 1000 };
    send(run, undefined, bundledClaude);
    await flush();
    send(run, undefined, bundledClaude);
    await flush();

    expect(toast.showToast).toHaveBeenCalledTimes(1);
  });

  it("never remembers a reprompt item", async () => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    ciphers = [login("c1", { reprompt: CipherRepromptType.Password })];
    dialogResult = { approved: true, cipherId: "c1", rememberMs: 15 * 60 * 1000 };
    send(run, undefined, bundledClaude);
    await flush();
    send(run, undefined, bundledClaude);
    await flush();

    expect(dialogService.open).toHaveBeenCalledTimes(2);
  });

  it.each<[string, CipherView[], AgentRequester, boolean]>([
    ["one match from a verified signer", [login("c1")], bundledClaude, true],
    ["several matches", [login("c1"), login("c2")], bundledClaude, false],
    [
      "an item that asks for the master password",
      [login("c1", { reprompt: CipherRepromptType.Password })],
      bundledClaude,
      false,
    ],
    [
      "an unverified signer",
      [login("c1")],
      { ...bundledClaude, app: { ...claude.app, signer: undefined } },
      false,
    ],
    [
      "a platform signer such as an Apple-signed interpreter",
      [login("c1")],
      {
        ...bundledClaude,
        app: { ...claude.app, signer: { kind: "platform", id: "com.apple.python3", valid: true } },
      },
      false,
    ],
  ])("offers to remember only when it can apply: %s", async (_, items, requester, expected) => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    ciphers = items;
    send(run, undefined, requester);
    await flush();

    expect(dialogData().rememberable).toBe(expected);
  });

  it("never offers to remember when the setting asks every time", async () => {
    send(run);
    await flush();

    expect(dialogData().rememberable).toBe(false);
  });

  it("shows the dialog the command and the variables it sets", async () => {
    send(run);
    await flush();

    expect(dialogData().purpose).toEqual(runPurpose);
  });

  it("closes an open prompt when agent access is turned off, and answers it denied", async () => {
    const closed = new Subject<ApproveAgentRequestResult | undefined>();
    const close = jest.fn(() => closed.next(undefined));
    dialogService.open.mockImplementation(() => ({ closed, close }) as any);
    send(run);
    await flush();
    expect(dialogService.open).toHaveBeenCalledTimes(1);

    enabled.next(false);
    await flush();

    expect(close).toHaveBeenCalled();
    expect(answer()).toEqual({ status: "denied" });
  });

  it("treats a dismissed dialog as denied and an expired one as a timeout", async () => {
    dialogResult = undefined;
    send(run);
    await flush();
    expect(answer()).toEqual({ status: "denied" });

    send(run, Date.now() - 1);
    await flush();
    expect(answer()).toEqual({ status: "timeout" });
  });

  it("answers a request that arrives before the setting loads", async () => {
    const loading = new Subject<boolean>();
    settings.agentAccessEnabled$ = loading;
    service.ngOnDestroy();
    service = TestBed.runInInjectionContext(() => new AgentAccessService());
    await service.init();

    send(run);
    await flush();
    expect(respond).not.toHaveBeenCalled();

    loading.next(true);
    await flush();
    expect(answer().status).toBe("approved");
  });

  it("times out without releasing or remembering when the reprompt outlasts the deadline", async () => {
    jest.useFakeTimers();
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    dialogResult = { approved: true, cipherId: "c1", rememberMs: 15 * 60 * 1000 };
    const deadline = Date.now() + 60_000;
    reprompt.passwordRepromptCheck.mockImplementationOnce(async () => {
      jest.setSystemTime(deadline);
      return true;
    });
    send(run, deadline);
    await jest.advanceTimersByTimeAsync(0);
    expect(answer()).toEqual({ status: "timeout" });

    send(run);
    await jest.advanceTimersByTimeAsync(0);
    expect(dialogService.open).toHaveBeenCalledTimes(2);
  });

  it("refuses without touching the vault when the setting is off", async () => {
    enabled.next(false);
    send(run);
    await flush();

    expect(cipherService.getAllDecryptedForUrl).not.toHaveBeenCalled();
    expect(answer()).toEqual({ status: "denied" });
  });

  it("runs the listener only while the setting is on", async () => {
    await flush();
    expect(ipc.autofill.agentAccess.init).toHaveBeenCalled();

    (ipc.autofill.agentAccess.isLoaded as jest.Mock).mockResolvedValue(true);
    enabled.next(false);
    await flush();
    expect(ipc.autofill.agentAccess.stop).toHaveBeenCalled();
  });

  it("keeps managing the listener after an IPC call fails", async () => {
    await flush();
    const agentAccess = ipc.autofill.agentAccess;
    (agentAccess.isLoaded as jest.Mock).mockRejectedValueOnce(new Error("ipc failed"));
    enabled.next(false);
    await flush();

    (agentAccess.isLoaded as jest.Mock).mockResolvedValue(true);
    enabled.next(true);
    enabled.next(false);
    await flush();

    expect(agentAccess.stop).toHaveBeenCalled();
  });

  it("turns the setting off and tells the user when the listener cannot start", async () => {
    (ipc.autofill.agentAccess.init as jest.Mock).mockResolvedValue(false);
    enabled.next(false);
    await flush();

    enabled.next(true);
    await flush();

    expect(toast.showToast).toHaveBeenCalledWith(expect.objectContaining({ variant: "error" }));
    expect(settings.setAgentAccessEnabled).toHaveBeenCalledWith(false);
  });
});
