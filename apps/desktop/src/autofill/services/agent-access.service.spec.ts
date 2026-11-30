import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, EMPTY, Observable, of, Subject } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessageListener } from "@bitwarden/common/platform/messaging";
import { SyncService } from "@bitwarden/common/platform/sync";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { TotpService } from "@bitwarden/common/vault/abstractions/totp.service";
import { CipherRepromptType, CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { DialogService, ToastService } from "@bitwarden/components";
import { CopyCipherFieldService, PasswordRepromptService } from "@bitwarden/vault";

import { DesktopSettingsService } from "../../platform/services/desktop-settings.service";
import {
  ApproveAgentRequestParams,
  ApproveAgentRequestResult,
} from "../components/approve-agent-request.component";
import { AgentAccessPromptType } from "../models/agent-access-setting";
import { AgentRequest, AgentRequester, AgentRequestKind } from "../models/agent-request";
import { AGENT_ACCESS_IPC_CHANNELS } from "../models/ipc-channels";

import { AgentAccessService } from "./agent-access.service";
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
    setAgentAccessEnabled: jest.Mock;
  };
  let toast: ReturnType<typeof mock<ToastService>>;
  let prompt: BehaviorSubject<AgentAccessPromptType>;
  let status: BehaviorSubject<AuthenticationStatus>;
  let lastSync: Date | null;
  let ciphers: CipherView[];
  let dialogResult: ApproveAgentRequestResult | undefined;
  let respond: jest.Mock;
  const cipherService = mock<CipherService>();
  const dialogService = mock<DialogService>();
  const reprompt = mock<PasswordRepromptService>();
  const copyCipherField = mock<CopyCipherFieldService>();
  const getCode$ = jest.fn();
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
  const send = (
    kind: AgentRequestKind,
    deadline = Date.now() + 60_000,
    requester: AgentRequester = claude,
  ) => requests.next({ requestId: 7, kind, deadline, requester });
  const github: AgentRequestKind = { type: "credential", query: { domain: "github.com" } };
  const run: AgentRequestKind = {
    ...github,
    purpose: { command: "gh pr list", env: { GH_TOKEN: "password" } },
  };
  const dialogData = (call = 0) =>
    dialogService.open.mock.calls[call][1]?.data as ApproveAgentRequestParams;
  const answer = () => respond.mock.calls.at(-1)?.[1];

  beforeEach(async () => {
    requests = new Subject();
    enabled = new BehaviorSubject(true);
    prompt = new BehaviorSubject<AgentAccessPromptType>(AgentAccessPromptType.Always);
    settings = {
      agentAccessEnabled$: enabled,
      agentAccessPromptBehavior$: prompt,
      setAgentAccessEnabled: jest.fn().mockResolvedValue(undefined),
    };
    ciphers = [login("c1")];
    dialogResult = { approved: true, cipherId: "c1" };
    respond = jest.fn().mockResolvedValue(undefined);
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
    const account = new BehaviorSubject({ id: "user-1" as UserId });
    status = new BehaviorSubject(AuthenticationStatus.Unlocked);
    lastSync = new Date("2026-11-30T10:00:00.000Z");
    const auth = { activeAccountStatus$: status };
    const gate = new AgentRequestGate(
      auth as any,
      { activeAccount$: account } as any,
      mock<ToastService>(),
      mock<I18nService>(),
      mock<LogService>(),
    );
    TestBed.configureTestingModule({
      providers: [
        { provide: AccountService, useValue: { activeAccount$: account } },
        { provide: AuthService, useValue: auth },
        { provide: SyncService, useValue: { lastSync$: () => of(lastSync) } },
        { provide: CipherService, useValue: cipherService },
        { provide: DialogService, useValue: dialogService },
        { provide: AgentRequestGate, useValue: gate },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: ToastService, useValue: toast },
        { provide: I18nService, useValue: mock<I18nService>() },
        { provide: PasswordRepromptService, useValue: reprompt },
        { provide: CopyCipherFieldService, useValue: copyCipherField },
        { provide: TotpService, useValue: { getCode$ } },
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

  it("releases the payload the dialog showed once the user authorizes", async () => {
    send(github);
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
        uri: "https://github.com",
      },
    });
  });

  it("answers notFound without a dialog", async () => {
    ciphers = [];
    send(github);
    await flush();

    expect(dialogService.open).not.toHaveBeenCalled();
    expect(answer()).toEqual({ status: "notFound" });
  });

  it("withholds password and TOTP the user may not view", async () => {
    ciphers = [login("c1", { viewPassword: false })];
    send(github);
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
    send(github);
    await flush();

    expect(dialogData().candidates[0].fields).toEqual(["username", "totp"]);
    expect(answer().credential.totp).toBe("123456");
  });

  it("withholds TOTP the account may not use", async () => {
    ciphers = [login("c1", { login: { username: "me", totp: "otpauth://x" } as any })];
    copyCipherField.totpAllowed.mockResolvedValue(false);
    send(github);
    await flush();

    expect(dialogData().candidates[0].fields).toEqual(["username"]);
    expect(getCode$).not.toHaveBeenCalled();
    expect(answer().credential.totp).toBeUndefined();
  });

  it("denies when the master password reprompt fails", async () => {
    ciphers = [login("c1", { reprompt: CipherRepromptType.Password })];
    reprompt.passwordRepromptCheck.mockResolvedValue(false);
    send(github);
    await flush();

    expect(answer()).toEqual({ status: "denied" });
  });

  it("releases the item picked from several matches", async () => {
    ciphers = [login("c1"), login("c2", { login: { username: "other" } as any })];
    dialogResult = { approved: true, cipherId: "c2" };
    send(github);
    await flush();

    expect(answer().credential.credentialId).toBe("c2");
  });

  it("remembers an approval until lock when asked to", async () => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    dialogResult = { approved: true, cipherId: "c1", remember: true };
    send(github);
    await flush();
    send(github);
    await flush();

    expect(dialogService.open).toHaveBeenCalledTimes(1);
    expect(answer().status).toBe("approved");
  });

  it("never remembers a requester it can't identify", async () => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    dialogResult = { approved: true, cipherId: "c1", remember: true };
    const adHoc: AgentRequester = {
      app: { pid: 3, name: "tool", signer: { kind: "adHoc", valid: true } },
      chain: [],
      bundledCli: false,
    };
    send(github, undefined, adHoc);
    await flush();
    send(github, undefined, adHoc);
    await flush();

    expect(dialogData().rememberable).toBe(false);
    expect(dialogService.open).toHaveBeenCalledTimes(2);
  });

  it("does not let a remembered run release the credential to the caller", async () => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    dialogResult = { approved: true, cipherId: "c1", remember: true };
    send(run, undefined, { ...claude, bundledCli: true });
    await flush();
    send(github);
    await flush();

    expect(dialogService.open).toHaveBeenCalledTimes(2);
  });

  it("does not release the website in run mode", async () => {
    send(run, undefined, { ...claude, bundledCli: true });
    await flush();

    expect(answer().credential?.uri).toBeUndefined();
  });

  it("releases and lists only the requested fields", async () => {
    const usernameOnly: AgentRequestKind = {
      ...github,
      purpose: { env: {}, fields: ["username"] },
    };
    send(usernameOnly);
    await flush();

    expect(dialogData().candidates[0].fields).toEqual(["username"]);
    expect(answer().credential).toMatchObject({ username: "me", password: undefined });
  });

  it("answers notFound when no item has a requested field", async () => {
    send({ ...github, purpose: { env: {}, fields: ["totp"] } });
    await flush();

    expect(answer().status).toBe("notFound");
    expect(dialogService.open).not.toHaveBeenCalled();
  });

  it("does not let a remembered username cover a later password request", async () => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    dialogResult = { approved: true, cipherId: "c1", remember: true };
    send({ ...github, purpose: { env: {}, fields: ["username"] } });
    await flush();
    send({ ...github, purpose: { env: {}, fields: ["password"] } });
    await flush();

    expect(dialogService.open).toHaveBeenCalledTimes(2);
  });

  it("does not let a remembered run cover a different command", async () => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    dialogResult = { approved: true, cipherId: "c1", remember: true };
    const bundled = { ...claude, bundledCli: true };
    send(run, undefined, bundled);
    await flush();
    send({ ...run, purpose: { ...run.purpose!, command: "sh -c evil" } }, undefined, bundled);
    await flush();

    expect(dialogService.open).toHaveBeenCalledTimes(2);
  });

  it("tells the user when a remembered approval answers silently", async () => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    dialogResult = { approved: true, cipherId: "c1", remember: true };
    send(github);
    await flush();
    send(github);
    await flush();

    expect(toast.showToast).toHaveBeenCalledTimes(1);
  });

  it("shows env only for the bundled CLI", async () => {
    send(run);
    await flush();
    send(run, undefined, { ...claude, bundledCli: true });
    await flush();

    expect(dialogData(0).purpose).toEqual({ command: "gh pr list", env: {} });
    expect(dialogData(1).purpose?.env).toEqual({ GH_TOKEN: "password" });
  });

  it("never remembers a reprompt item", async () => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    ciphers = [login("c1", { reprompt: CipherRepromptType.Password })];
    dialogResult = { approved: true, cipherId: "c1", remember: true };
    send(github);
    await flush();
    send(github);
    await flush();

    expect(dialogService.open).toHaveBeenCalledTimes(2);
  });

  it.each<[string, CipherView[], AgentRequester, boolean]>([
    ["one match from a verified signer", [login("c1")], claude, true],
    ["several matches", [login("c1"), login("c2")], claude, false],
    [
      "an item that asks for the master password",
      [login("c1", { reprompt: CipherRepromptType.Password })],
      claude,
      false,
    ],
    [
      "an unverified signer",
      [login("c1")],
      { ...claude, app: { ...claude.app, signer: undefined } },
      false,
    ],
    [
      "a platform signer such as an Apple-signed interpreter",
      [login("c1")],
      {
        ...claude,
        app: { ...claude.app, signer: { kind: "platform", id: "com.apple.python3", valid: true } },
      },
      false,
    ],
  ])("offers to remember only when it can apply: %s", async (_, items, requester, expected) => {
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    ciphers = items;
    send(github, undefined, requester);
    await flush();

    expect(dialogData().rememberable).toBe(expected);
  });

  it("never offers to remember when the setting asks every time", async () => {
    send(github);
    await flush();

    expect(dialogData().rememberable).toBe(false);
  });

  it("tells the dialog the mode once", async () => {
    send(run, undefined, { ...claude, bundledCli: true });
    await flush();
    send(run);
    await flush();

    expect(dialogData(0).mode).toBe("run");
    expect(dialogData(1).mode).toBe("share");
  });

  it("closes an open prompt when agent access is turned off, and answers it denied", async () => {
    const closed = new Subject<ApproveAgentRequestResult | undefined>();
    const close = jest.fn(() => closed.next(undefined));
    dialogService.open.mockImplementation(() => ({ closed, close }) as any);
    send(github);
    await flush();
    expect(dialogService.open).toHaveBeenCalledTimes(1);

    enabled.next(false);
    await flush();

    expect(close).toHaveBeenCalled();
    expect(answer()).toEqual({ status: "denied" });
  });

  it("treats a dismissed dialog as denied and an expired one as a timeout", async () => {
    dialogResult = undefined;
    send(github);
    await flush();
    expect(answer()).toEqual({ status: "denied" });

    send(github, Date.now() - 1);
    await flush();
    expect(answer()).toEqual({ status: "timeout" });
  });

  it("answers a request that arrives before the setting loads", async () => {
    const loading = new Subject<boolean>();
    settings.agentAccessEnabled$ = loading;
    service.ngOnDestroy();
    service = TestBed.runInInjectionContext(() => new AgentAccessService());
    await service.init();

    send(github);
    await flush();
    expect(respond).not.toHaveBeenCalled();

    loading.next(true);
    await flush();
    expect(answer().status).toBe("approved");
  });

  it("times out without releasing or remembering when the reprompt outlasts the deadline", async () => {
    jest.useFakeTimers();
    prompt.next(AgentAccessPromptType.RememberUntilLock);
    dialogResult = { approved: true, cipherId: "c1", remember: true };
    const deadline = Date.now() + 60_000;
    reprompt.passwordRepromptCheck.mockImplementationOnce(async () => {
      jest.setSystemTime(deadline);
      return true;
    });
    send(github, deadline);
    await jest.advanceTimersByTimeAsync(0);
    expect(answer()).toEqual({ status: "timeout" });

    send(github);
    await jest.advanceTimersByTimeAsync(0);
    expect(dialogService.open).toHaveBeenCalledTimes(2);
  });

  it("refuses without touching the vault when the setting is off", async () => {
    enabled.next(false);
    send(github);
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
