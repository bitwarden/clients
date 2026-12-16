import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { WhoCanAccessType } from "@bitwarden/common/tools/models/send-who-can-access-type";
import { Send } from "@bitwarden/common/tools/send/models/domain/send";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service.abstraction";
import { SendDecryptionService } from "@bitwarden/common/tools/send/services/send-decryption.service";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { AuthType } from "@bitwarden/common/tools/send/types/auth-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { UserId } from "@bitwarden/common/types/guid";
import { SendPolicyService } from "@bitwarden/send-ui";

import { S, assertSurfacesLeakNothing, sendWithSentinels } from "./agent-leak.spec-util";
import {
  AgentOperation,
  AgentOperationApproval,
  AgentOperationArgumentError,
  AgentOperationContext,
  AgentOperationDeniedError,
  AgentOperationNotFoundError,
  AgentOperationRefusedError,
  AgentOperationExpiredError,
  AgentOperationTierOffError,
} from "./agent-operation";
import { AgentSecretLeakError } from "./agent-secret-scan";
import {
  MAX_SEND_NAME_LENGTH,
  MAX_SEND_TEXT_LENGTH,
  sendOperations,
  validateCreateTextSend,
  validateEditSend,
  validateSendId,
} from "./send.operations";

const userId = "user-1" as UserId;
const sendId = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const itemSendId = "33333333-3333-4333-8333-333333333333";
const baseUrl = "https://vault.example.com/#/send/";
const HOUR = 3_600_000;

describe("send operations", () => {
  let sends: SendView[];
  let approvals: AgentOperationApproval[];
  let approveError: Error | undefined;
  let tierOff: boolean;
  let timeShort: boolean;
  let onApprove: (() => void) | undefined;
  let afterReply: jest.Mock;
  let policy: {
    disableSend: boolean;
    whoCanAccess: WhoCanAccessType | null;
    allowedSendTypes: SendType[];
    deletionHours: number | null;
    sendAuthRequired: boolean;
  };

  const sendService = mock<SendService>();
  const sendApiService = mock<SendApiService>();
  const sendDecryptionService = mock<SendDecryptionService>();
  const environmentService = mock<EnvironmentService>();
  const i18nService = mock<I18nService>();
  const showSendLink = jest.fn();
  const sendPolicyService = {
    get disableSend$() {
      return of(policy.disableSend);
    },
    get whoCanAccess$() {
      return of(policy.whoCanAccess);
    },
    get allowedSendTypes$() {
      return of(policy.allowedSendTypes);
    },
    get deletionDatePolicyInfo$() {
      return of({ deletionHours: policy.deletionHours, orgId: null });
    },
    get sendAuthRequired$() {
      return of(policy.sendAuthRequired);
    },
  } as unknown as SendPolicyService;

  Object.defineProperty(sendService, "sendViews$", { get: () => of(sends) });

  const operations = () =>
    Object.fromEntries(
      sendOperations({
        sendService,
        sendApiService,
        sendDecryptionService,
        sendPolicyService,
        environmentService,
        showSendLink,
        i18nService,
      }).map((operation) => [operation.name, operation]),
    ) as Record<string, AgentOperation<unknown>>;

  const context = (): AgentOperationContext => ({
    userId,
    requester: { app: { pid: 1, name: "agent" }, chain: [], bundledCli: false },
    deadline: Date.now() + 60_000,
    signal: new AbortController().signal,
    afterReply,
    assertTimeToWrite: () => {
      if (timeShort) {
        throw new AgentOperationExpiredError();
      }
    },
    assertTierOn: async () => {
      if (tierOff) {
        throw new AgentOperationTierOffError();
      }
    },
    approve: async (approval) => {
      approvals.push(approval);
      onApprove?.();
      if (approveError != null) {
        throw approveError;
      }
    },
  });

  const run = async (name: string, args: Record<string, unknown>) => {
    const operation = operations()[name];
    return operation.execute(operation.validate(args), context());
  };

  const textSend = (id: string, overrides: Partial<SendView> = {}) => {
    const send = sendWithSentinels();
    send.id = id;
    send.name = "Quarterly figures";
    send.revisionDate = new Date("2026-01-01T00:00:00.000Z");
    send.deletionDate = new Date(Date.now() + 48 * HOUR);
    return Object.assign(send, overrides);
  };

  /** What the server returns after a create: a send with a link and every secret slot filled. */
  const created = () =>
    textSend(otherId, {
      name: "Wi-Fi",
      authType: AuthType.None,
      password: null,
    });

  const surfaces = (result: unknown) => [
    JSON.stringify(result),
    JSON.stringify(approvals.map((approval) => approval.summary)),
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    approvals = [];
    approveError = undefined;
    tierOff = false;
    timeShort = false;
    onApprove = undefined;
    afterReply = jest.fn();
    policy = {
      disableSend: false,
      whoCanAccess: null,
      allowedSendTypes: [SendType.Text, SendType.File, SendType.Item],
      deletionHours: null,
      sendAuthRequired: false,
    };
    const itemSend = textSend(itemSendId, { type: SendType.Item });
    sends = [textSend(sendId), itemSend];
    i18nService.t.mockImplementation((key: string) => key);
    environmentService.getEnvironment$.mockReturnValue(of({ getSendUrl: () => baseUrl } as never));
    sendApiService.saveView.mockResolvedValue({ marker: "saved" } as unknown as Send);
    sendDecryptionService.decryptSend.mockImplementation(async () => created());
    sendApiService.removeAuth.mockResolvedValue(undefined);
    sendApiService.delete.mockResolvedValue(undefined);
  });

  it("registers six operations in the sends tier, behind an unlock", () => {
    expect(Object.keys(operations()).sort()).toEqual(
      [
        "create_text_send",
        "delete_send",
        "edit_send",
        "get_send",
        "list_send",
        "remove_send_password",
      ].sort(),
    );
    for (const operation of Object.values(operations())) {
      expect(operation).toMatchObject({ tier: "sends", requiresUnlock: true });
    }
  });

  describe("validation", () => {
    const valid = { name: "Wi-Fi", text: "correct horse" };

    it.each([
      ["no name", { text: "x" }],
      ["no text", { name: "x" }],
      ["an empty text", { name: "x", text: "" }],
      ["a text that is too long", { name: "x", text: "a".repeat(MAX_SEND_TEXT_LENGTH + 1) }],
      ["a name that is too long", { text: "x", name: "a".repeat(MAX_SEND_NAME_LENGTH + 1) }],
      ["a control character in the name", { text: "x", name: "a\u0000b" }],
      ["a file path", { ...valid, filePath: "/etc/passwd" }],
      ["hidden that is not a boolean", { ...valid, hidden: "yes" }],
      ["an empty password", { ...valid, password: "" }],
      ["a null password", { ...valid, password: null }],
      ["null notes on create", { ...valid, notes: null }],
      ["a zero access count", { ...valid, maxAccessCount: 0 }],
      ["a fractional access count", { ...valid, maxAccessCount: 1.5 }],
      ["a null expiration on create", { ...valid, expirationDate: null }],
      ["a date without a time zone", { ...valid, deletionDate: "2030-01-01T00:00:00" }],
      ["a date that is not a date", { ...valid, deletionDate: "tomorrow" }],
      ["a date that does not exist", { ...valid, deletionDate: "2030-13-45T00:00:00Z" }],
    ])("create_text_send rejects %s", (_, args) => {
      expect(() => validateCreateTextSend(args)).toThrow(AgentOperationArgumentError);
    });

    it("create_text_send parses every option", () => {
      expect(
        validateCreateTextSend({
          ...valid,
          hidden: true,
          notes: "n",
          password: "pw",
          maxAccessCount: 3,
          expirationDate: "2030-01-01T00:00:00Z",
          deletionDate: "2030-01-02T00:00:00.000+02:00",
        }),
      ).toEqual({
        name: "Wi-Fi",
        text: "correct horse",
        hidden: true,
        notes: "n",
        password: "pw",
        maxAccessCount: 3,
        expirationDate: new Date("2030-01-01T00:00:00Z"),
        deletionDate: new Date("2030-01-01T22:00:00Z"),
      });
    });

    it.each([
      ["no id", { name: "x" }],
      ["an id that is not a guid", { id: "../x", name: "x" }],
      ["nothing to change", { id: sendId }],
      ["a text change", { id: sendId, text: "x" }],
      ["disabled that is not a boolean", { id: sendId, disabled: 1 }],
      ["a null name", { id: sendId, name: null }],
      ["a null deletion date", { id: sendId, deletionDate: null }],
      ["a null password", { id: sendId, password: null }],
    ])("edit_send rejects %s", (_, args) => {
      expect(() => validateEditSend(args)).toThrow(AgentOperationArgumentError);
    });

    it("edit_send lets null clear notes, the access limit and the expiration", () => {
      expect(
        validateEditSend({ id: sendId, notes: null, maxAccessCount: null, expirationDate: null }),
      ).toEqual({ id: sendId, notes: null, maxAccessCount: null, expirationDate: null });
    });

    it.each(["get_send", "remove_send_password", "delete_send"])(
      "%s needs exactly a guid id",
      (name) => {
        const validate = validateSendId(name);
        expect(validate({ id: sendId })).toEqual({ id: sendId });
        expect(() => validate({})).toThrow(AgentOperationArgumentError);
        expect(() => validate({ id: "x" })).toThrow(AgentOperationArgumentError);
        expect(() => validate({ id: sendId, extra: 1 })).toThrow(AgentOperationArgumentError);
      },
    );

    it("list_send takes no arguments", () => {
      expect(() => operations()["list_send"].validate({ a: 1 })).toThrow(
        AgentOperationArgumentError,
      );
    });
  });

  describe("list_send and get_send", () => {
    it("lists text and file Sends as redacted metadata after one dialog", async () => {
      const result = await run("list_send", {});

      expect(approvals).toHaveLength(1);
      expect(approvals[0].summary.severity).toBe("info");
      expect(approvals[0].rememberScope).toBeUndefined();
      expect(approvals[0].summary.rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: "consequence", value: "agentAccessGetsSendList" }),
          expect.objectContaining({ kind: "withheld", value: "agentAccessWithholdsSend" }),
        ]),
      );
      expect(result).toEqual({
        sends: [
          {
            id: sendId,
            name: "Quarterly figures",
            type: "text",
            revisionDate: "2026-01-01T00:00:00.000Z",
            deletionDate: expect.any(String),
            expirationDate: null,
            maxAccessCount: null,
            accessCount: 0,
            hasPassword: true,
            disabled: false,
          },
        ],
      });
      assertSurfacesLeakNothing(surfaces(result));
    });

    it("saves nothing and times out when too little time is left for the server call", async () => {
      timeShort = true;

      await expect(run("create_text_send", { name: "x", text: "y" })).rejects.toBeInstanceOf(
        AgentOperationExpiredError,
      );
      expect(sendApiService.saveView).not.toHaveBeenCalled();
    });

    it("answers nothing when the user denies or the tier went off", async () => {
      approveError = new AgentOperationDeniedError("no");
      await expect(run("list_send", {})).rejects.toBeInstanceOf(AgentOperationDeniedError);

      approveError = undefined;
      onApprove = () => {
        tierOff = true;
      };
      await expect(run("list_send", {})).rejects.toBeInstanceOf(AgentOperationTierOffError);
    });

    it("gets one Send without its text, notes, password or link", async () => {
      const result = await run("get_send", { id: sendId });

      expect(result).toMatchObject({ send: { id: sendId, hasPassword: true } });
      assertSurfacesLeakNothing(surfaces(result));
      expect(JSON.stringify(result)).not.toContain(S.sendAccessId);
    });

    it("is not found, and asks nothing, for an unknown Send or an item Send", async () => {
      for (const id of [otherId, itemSendId]) {
        await expect(run("get_send", { id })).rejects.toBeInstanceOf(AgentOperationNotFoundError);
      }
      expect(approvals).toHaveLength(0);
    });

    it("fails closed when a result would hold a secret", async () => {
      sends[0].name = S.sendPassword;
      sends[0].password = S.sendPassword;

      await expect(run("get_send", { id: sendId })).rejects.toBeInstanceOf(AgentSecretLeakError);
    });
  });

  describe("create_text_send", () => {
    const args = {
      name: "Wi-Fi",
      text: "correct horse battery",
      password: "hunter2hunter2",
      notes: "for the guests",
      maxAccessCount: 2,
    };

    it("saves the approved Send, then shows the user the link and not the agent", async () => {
      const result = await run("create_text_send", args);

      const [view, file, password] = sendApiService.saveView.mock.calls[0];
      expect(file).toBeNull();
      expect(password).toBe("hunter2hunter2");
      expect(view).toMatchObject({
        type: SendType.Text,
        name: "Wi-Fi",
        notes: "for the guests",
        maxAccessCount: 2,
        authType: AuthType.Password,
        disabled: false,
      });
      expect(view.text).toMatchObject({ text: "correct horse battery", hidden: false });

      expect(result).toMatchObject({ send: { id: otherId, name: "Wi-Fi" }, linkShownToUser: true });
      const serialized = JSON.stringify(result);
      for (const secret of [S.sendAccessId, S.sendKey, "correct horse", "hunter2", "guests"]) {
        expect(serialized).not.toContain(secret);
      }

      expect(afterReply).toHaveBeenCalledTimes(1);
      expect(showSendLink).not.toHaveBeenCalled();
      await afterReply.mock.calls[0][0]();
      expect(showSendLink).toHaveBeenCalledWith({
        name: "Wi-Fi",
        link: `${baseUrl}${S.sendAccessId}/${S.sendKey}`,
        hasPassword: true,
      });
    });

    it("creates an open Send that is deleted after seven days by default", async () => {
      await run("create_text_send", { name: "Wi-Fi", text: "correct horse" });

      const [view, , password] = sendApiService.saveView.mock.calls[0];
      expect(password).toBeUndefined();
      expect(view.authType).toBe(AuthType.None);
      const days = (view.deletionDate.getTime() - Date.now()) / (24 * HOUR);
      expect(days).toBeGreaterThan(6.99);
      expect(days).toBeLessThanOrEqual(7);
      await afterReply.mock.calls[0][0]();
      expect(showSendLink).toHaveBeenCalledWith(expect.objectContaining({ hasPassword: false }));
    });

    it("masks the text, notes and password in the dialog and labels the agent's words", async () => {
      await run("create_text_send", { ...args, hidden: true });

      const rows = approvals[0].summary.rows;
      expect(approvals[0].summary.severity).toBe("info");
      expect(approvals[0].rememberScope).toBeUndefined();
      expect(rows.find((row) => row.label === "text")).toMatchObject({
        value: "correct horse battery",
        masked: true,
        fromAgent: true,
      });
      for (const label of ["password", "notes"]) {
        expect(rows.find((row) => row.label === label)).toMatchObject({
          masked: true,
          fromAgent: true,
        });
      }
      expect(rows.find((row) => row.label === "name")).toMatchObject({
        value: "Wi-Fi",
        fromAgent: true,
      });
      expect(rows.find((row) => row.label === "hideTextByDefault")?.value).toBe("yes");
      expect(rows.find((row) => row.label === "deletionDate")?.value).toEqual(expect.any(String));
    });

    it("shows the dates it will save, as the agent gave them", async () => {
      const deletionDate = new Date(Date.now() + 5 * 24 * HOUR).toISOString();
      const expirationDate = new Date(Date.now() + 2 * 24 * HOUR).toISOString();

      await run("create_text_send", { name: "Wi-Fi", text: "x1234", deletionDate, expirationDate });

      const rows = approvals[0].summary.rows;
      expect(rows.find((row) => row.label === "deletionDate")?.value).toBe(deletionDate);
      expect(rows.find((row) => row.label === "expirationDate")?.value).toBe(expirationDate);
    });

    it.each([
      ["a deletion date in the past", { deletionDate: new Date(Date.now() - HOUR).toISOString() }],
      [
        "a deletion date past the limit",
        { deletionDate: new Date(Date.now() + 40 * 24 * HOUR).toISOString() },
      ],
      [
        "an expiration date in the past",
        { expirationDate: new Date(Date.now() - HOUR).toISOString() },
      ],
      [
        "an expiration after the deletion date",
        {
          deletionDate: new Date(Date.now() + 2 * HOUR).toISOString(),
          expirationDate: new Date(Date.now() + 3 * HOUR).toISOString(),
        },
      ],
    ])("refuses %s before asking", async (_, extra) => {
      await expect(
        run("create_text_send", { name: "Wi-Fi", text: "correct horse", ...extra }),
      ).rejects.toBeInstanceOf(AgentOperationRefusedError);
      expect(approvals).toHaveLength(0);
      expect(sendApiService.saveView).not.toHaveBeenCalled();
    });

    it("follows a policy deletion window", async () => {
      policy.deletionHours = 24;

      await run("create_text_send", { name: "Wi-Fi", text: "correct horse" });
      const hours =
        (sendApiService.saveView.mock.calls[0][0].deletionDate.getTime() - Date.now()) / HOUR;
      expect(hours).toBeGreaterThan(23.9);
      expect(hours).toBeLessThanOrEqual(24);

      await expect(
        run("create_text_send", {
          name: "Wi-Fi",
          text: "correct horse",
          deletionDate: new Date(Date.now() + 48 * HOUR).toISOString(),
        }),
      ).rejects.toBeInstanceOf(AgentOperationRefusedError);
    });

    it.each([
      ["Sends are disabled", () => (policy.disableSend = true), {}],
      ["text Sends are blocked", () => (policy.allowedSendTypes = [SendType.File]), {}],
      [
        "email verification is required",
        () => (policy.whoCanAccess = WhoCanAccessType.SpecificPeople),
        { password: "hunter2hunter2" },
      ],
      [
        "a password is required and none is given",
        () => (policy.whoCanAccess = WhoCanAccessType.PasswordProtected),
        {},
      ],
    ])("refuses before asking when a policy says %s", async (_, set, extra) => {
      set();

      await expect(
        run("create_text_send", { name: "Wi-Fi", text: "correct horse", ...extra }),
      ).rejects.toBeInstanceOf(AgentOperationRefusedError);
      expect(approvals).toHaveLength(0);
    });

    it("accepts a password when a policy requires one", async () => {
      policy.whoCanAccess = WhoCanAccessType.PasswordProtected;

      await run("create_text_send", {
        name: "Wi-Fi",
        text: "correct horse",
        password: "hunter2hunter2",
      });

      expect(sendApiService.saveView).toHaveBeenCalledTimes(1);
    });

    it("refuses a name that holds the text or the password, before anything is created", async () => {
      await expect(
        run("create_text_send", { name: "correct horse battery", text: "correct horse battery" }),
      ).rejects.toBeInstanceOf(AgentSecretLeakError);
      await expect(
        run("create_text_send", {
          name: "hunter2hunter2",
          text: "x1234",
          password: "hunter2hunter2",
        }),
      ).rejects.toBeInstanceOf(AgentSecretLeakError);
      expect(approvals).toHaveLength(0);
      expect(sendApiService.saveView).not.toHaveBeenCalled();
    });

    it("creates nothing, and shows no link, when the user denies", async () => {
      approveError = new AgentOperationDeniedError("no");

      await expect(run("create_text_send", args)).rejects.toBeInstanceOf(AgentOperationDeniedError);
      expect(sendApiService.saveView).not.toHaveBeenCalled();
      expect(afterReply).not.toHaveBeenCalled();
    });

    it("creates nothing when the tier or a policy changed while the dialog was open", async () => {
      onApprove = () => {
        tierOff = true;
      };
      await expect(run("create_text_send", args)).rejects.toBeInstanceOf(
        AgentOperationTierOffError,
      );

      tierOff = false;
      onApprove = () => {
        policy.disableSend = true;
      };
      await expect(run("create_text_send", args)).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(sendApiService.saveView).not.toHaveBeenCalled();
    });

    it("still shows the link and returns a minimal result when the text equals a projected value", async () => {
      sendDecryptionService.decryptSend.mockImplementation(async () => {
        const send = created();
        send.text.text = "text";
        return send;
      });

      const result = await run("create_text_send", { ...args, text: "text" });

      expect(sendApiService.saveView).toHaveBeenCalledTimes(1);
      expect(afterReply).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({ send: { id: otherId }, linkShownToUser: true });
      expect(result).toHaveProperty("note");
      expect(result).not.toHaveProperty("send.name");
      assertSurfacesLeakNothing(surfaces(result));
    });
  });

  describe("edit_send", () => {
    it("shows each change as before and after, with secrets masked", async () => {
      const expirationDate = new Date(Date.now() + 24 * HOUR).toISOString();

      await run("edit_send", {
        id: sendId,
        name: "Renamed",
        notes: "new notes",
        password: "hunter2hunter2",
        maxAccessCount: 5,
        expirationDate,
        disabled: true,
      });

      const rows = approvals[0].summary.rows;
      expect(approvals[0].rememberScope).toBeUndefined();
      expect(rows[0]).toEqual({
        label: "name",
        before: "Quarterly figures",
        after: "Renamed",
        fromAgent: true,
      });
      expect(rows.find((row) => row.label === "disabled")).toMatchObject({
        before: "no",
        after: "yes",
      });
      expect(rows.find((row) => row.label === "maxAccessCount")).toMatchObject({
        before: "agentAccessValueUnlimited",
        after: "5",
      });
      expect(rows.find((row) => row.label === "expirationDate")).toMatchObject({
        before: "agentAccessValueNeverExpires",
        after: expirationDate,
      });
      for (const label of ["password", "notes"]) {
        expect(rows.find((row) => row.label === label)).toMatchObject({ masked: true });
      }
      assertSurfacesLeakNothing(surfaces({}));
    });

    it("saves only the given fields, keeps the stored password and returns metadata", async () => {
      const result = await run("edit_send", { id: sendId, name: "Renamed", maxAccessCount: null });

      const [view, file, password] = sendApiService.saveView.mock.calls[0];
      expect(file).toBeNull();
      expect(password).toBeUndefined();
      expect(view).toMatchObject({ id: sendId, name: "Renamed", authType: AuthType.Password });
      expect(view.maxAccessCount).toBeUndefined();
      expect(view.text.text).toBe(S.sendText);
      expect(result).toMatchObject({ send: { id: otherId } });
      assertSurfacesLeakNothing(surfaces(result));
    });

    it("sets the password protection when a password is given", async () => {
      sends[0].authType = AuthType.None;
      sends[0].password = null;

      await run("edit_send", { id: sendId, password: "hunter2hunter2" });

      const [view, , password] = sendApiService.saveView.mock.calls[0];
      expect(password).toBe("hunter2hunter2");
      expect(view.authType).toBe(AuthType.Password);
    });

    it("refuses a password, and asks nothing, for a Send protected by email", async () => {
      sends[0].authType = AuthType.Email;

      await expect(run("edit_send", { id: sendId, password: "hunter2hunter2" })).rejects.toThrow(
        "the Send is protected by email; a password would replace that restriction",
      );

      expect(approvals).toHaveLength(0);
      expect(sendApiService.saveView).not.toHaveBeenCalled();
    });

    it("still edits other fields of a Send protected by email", async () => {
      sends[0].authType = AuthType.Email;

      await run("edit_send", { id: sendId, name: "Renamed" });

      expect(sendApiService.saveView.mock.calls[0][0].authType).toBe(AuthType.Email);
    });

    it("does not modify the Send the vault holds", async () => {
      await run("edit_send", { id: sendId, name: "Renamed" });

      expect(sends[0].name).toBe("Quarterly figures");
    });

    it("is not found, and asks nothing, for an unknown Send or an item Send", async () => {
      for (const id of [otherId, itemSendId]) {
        await expect(run("edit_send", { id, name: "x" })).rejects.toBeInstanceOf(
          AgentOperationNotFoundError,
        );
      }
      expect(approvals).toHaveLength(0);
    });

    it("refuses when a policy disables Sends or requires email verification for a password", async () => {
      policy.disableSend = true;
      await expect(run("edit_send", { id: sendId, name: "x" })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );

      policy.disableSend = false;
      policy.whoCanAccess = WhoCanAccessType.SpecificPeople;
      await expect(
        run("edit_send", { id: sendId, password: "hunter2hunter2" }),
      ).rejects.toBeInstanceOf(AgentOperationRefusedError);
      expect(approvals).toHaveLength(0);
    });

    it("refuses an expiration after the Send's current deletion date", async () => {
      await expect(
        run("edit_send", {
          id: sendId,
          expirationDate: new Date(Date.now() + 10 * 24 * HOUR).toISOString(),
        }),
      ).rejects.toBeInstanceOf(AgentOperationRefusedError);
    });

    it("saves nothing when the user denies or the tier went off", async () => {
      approveError = new AgentOperationDeniedError("no");
      await expect(run("edit_send", { id: sendId, name: "x" })).rejects.toBeInstanceOf(
        AgentOperationDeniedError,
      );

      approveError = undefined;
      onApprove = () => {
        tierOff = true;
      };
      await expect(run("edit_send", { id: sendId, name: "x" })).rejects.toBeInstanceOf(
        AgentOperationTierOffError,
      );
      expect(sendApiService.saveView).not.toHaveBeenCalled();
    });

    it("refuses when the Send changed while the dialog was open", async () => {
      onApprove = () => {
        sends = [textSend(sendId, { revisionDate: new Date("2026-01-09T00:00:00.000Z") })];
      };

      await expect(run("edit_send", { id: sendId, name: "x" })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(sendApiService.saveView).not.toHaveBeenCalled();
    });
  });

  describe("edit_send after the write", () => {
    it("returns a minimal result and a note when the saved Send matches a secret", async () => {
      sendDecryptionService.decryptSend.mockImplementation(async () => {
        const send = created();
        send.text.text = "text";
        return send;
      });

      const result = await run("edit_send", { id: sendId, maxAccessCount: 3 });

      expect(sendApiService.saveView).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({ send: { id: otherId } });
      expect(result).toHaveProperty("note");
      expect(result).not.toHaveProperty("send.type");
    });
  });

  describe("remove_send_password", () => {
    it("asks with a warning, removes the password and returns metadata without one", async () => {
      const result = await run("remove_send_password", { id: sendId });

      expect(approvals[0].summary.severity).toBe("warn");
      expect(approvals[0].rememberScope).toBeUndefined();
      expect(sendApiService.removeAuth).toHaveBeenCalledWith(sendId);
      expect(result).toMatchObject({ send: { id: sendId, hasPassword: false } });
      assertSurfacesLeakNothing(surfaces(result));
    });

    it("returns a minimal result and a note when the Send matches a secret", async () => {
      sends[0].text.text = "text";

      const result = await run("remove_send_password", { id: sendId });

      expect(sendApiService.removeAuth).toHaveBeenCalledWith(sendId);
      expect(result).toMatchObject({ send: { id: sendId }, note: expect.any(String) });
      expect(result).not.toHaveProperty("send.hasPassword");
    });

    it.each([
      ["has no password", () => (sends[0].authType = AuthType.None)],
      ["is disabled", () => (sends[0].disabled = true)],
      ["is protected by email", () => (sends[0].authType = AuthType.Email)],
      ["is under a policy that requires protection", () => (policy.sendAuthRequired = true)],
      ["is under a policy that disables Sends", () => (policy.disableSend = true)],
    ])("refuses, and asks nothing, when the Send %s", async (_, set) => {
      set();

      await expect(run("remove_send_password", { id: sendId })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(approvals).toHaveLength(0);
      expect(sendApiService.removeAuth).not.toHaveBeenCalled();
    });

    it("changes nothing when the user denies, the tier went off or the Send changed", async () => {
      approveError = new AgentOperationDeniedError("no");
      await expect(run("remove_send_password", { id: sendId })).rejects.toBeInstanceOf(
        AgentOperationDeniedError,
      );

      approveError = undefined;
      onApprove = () => {
        tierOff = true;
      };
      await expect(run("remove_send_password", { id: sendId })).rejects.toBeInstanceOf(
        AgentOperationTierOffError,
      );

      tierOff = false;
      onApprove = () => {
        sends = [textSend(sendId, { revisionDate: new Date("2026-01-09T00:00:00.000Z") })];
      };
      await expect(run("remove_send_password", { id: sendId })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(sendApiService.removeAuth).not.toHaveBeenCalled();
    });
  });

  describe("delete_send", () => {
    it("asks with a danger dialog, deletes the approved Send and returns its name", async () => {
      const result = await run("delete_send", { id: sendId });

      expect(approvals[0].summary.severity).toBe("danger");
      expect(approvals[0].rememberScope).toBeUndefined();
      expect(approvals[0].summary.rows[0]).toMatchObject({
        label: "name",
        value: "Quarterly figures",
      });
      expect(sendApiService.delete).toHaveBeenCalledWith(sendId);
      expect(result).toEqual({
        deleted: { object: "send", id: sendId, name: "Quarterly figures" },
      });
    });

    it("returns the id and a note when the name equals the Send's text", async () => {
      sends[0].name = "correct horse battery";
      sends[0].text.text = "correct horse battery";

      const result = await run("delete_send", { id: sendId });

      expect(sendApiService.delete).toHaveBeenCalledWith(sendId);
      expect(result).toEqual({
        deleted: { object: "send", id: sendId },
        note: expect.any(String),
      });
    });

    it("sanitizes the name it shows", async () => {
      sends[0].name = "Quar‮terly";

      const result = await run("delete_send", { id: sendId });

      expect(approvals[0].summary.rows[0].value).toBe("Quarterly");
      expect(result).toMatchObject({ deleted: { name: "Quarterly" } });
    });

    it("is not found for an unknown Send or an item Send", async () => {
      for (const id of [otherId, itemSendId]) {
        await expect(run("delete_send", { id })).rejects.toBeInstanceOf(
          AgentOperationNotFoundError,
        );
      }
      expect(sendApiService.delete).not.toHaveBeenCalled();
    });

    it("deletes nothing when the user denies, the tier went off or the Send changed", async () => {
      approveError = new AgentOperationDeniedError("no");
      await expect(run("delete_send", { id: sendId })).rejects.toBeInstanceOf(
        AgentOperationDeniedError,
      );

      approveError = undefined;
      onApprove = () => {
        tierOff = true;
      };
      await expect(run("delete_send", { id: sendId })).rejects.toBeInstanceOf(
        AgentOperationTierOffError,
      );

      tierOff = false;
      onApprove = () => {
        sends = [];
      };
      await expect(run("delete_send", { id: sendId })).rejects.toBeInstanceOf(
        AgentOperationNotFoundError,
      );
      expect(sendApiService.delete).not.toHaveBeenCalled();
    });
  });

  it("refuses every operation without an account", async () => {
    for (const [name, args] of [
      ["list_send", {}],
      ["get_send", { id: sendId }],
      ["create_text_send", { name: "x", text: "y" }],
      ["edit_send", { id: sendId, name: "x" }],
      ["remove_send_password", { id: sendId }],
      ["delete_send", { id: sendId }],
    ] as [string, Record<string, unknown>][]) {
      const operation = operations()[name];
      await expect(
        operation.execute(operation.validate(args), { ...context(), userId: undefined }),
      ).rejects.toBeInstanceOf(AgentOperationRefusedError);
    }
  });
});
