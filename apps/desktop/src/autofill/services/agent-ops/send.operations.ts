import { firstValueFrom } from "rxjs";

import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { WhoCanAccessType } from "@bitwarden/common/tools/models/send-who-can-access-type";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service.abstraction";
import { SendDecryptionService } from "@bitwarden/common/tools/send/services/send-decryption.service";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { AuthType } from "@bitwarden/common/tools/send/types/auth-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { SendPolicyService } from "@bitwarden/send-ui";

import { AgentOperationRow } from "../../models/agent-operation-summary";

import { allowOnly, plainText, requiredGuid } from "./agent-arguments";
import {
  AgentOperation,
  AgentOperationArgumentError,
  AgentOperationNotFoundError,
  AgentOperationRefusedError,
  requireUser,
  approveOnce,
  READ_UNLOCK_MESSAGES as readUnlockMessages,
  WRITE_UNLOCK_MESSAGES as writeUnlockMessages,
} from "./agent-operation";
import { projectSend } from "./agent-projections";
import { AgentSecretLeakError, assertNoSecrets, sendSecrets } from "./agent-secret-scan";
import { hasUnsafeMaskedText, sanitizeAgentText, stripUnsafeText } from "./agent-text";

export type SendOperationDeps = {
  sendService: SendService;
  sendApiService: SendApiService;
  sendDecryptionService: SendDecryptionService;
  sendPolicyService: SendPolicyService;
  environmentService: EnvironmentService;
  /** Shows the user a Send's access link. The link never goes back to the agent. */
  showSendLink: (link: { name: string; link: string; hasPassword: boolean }) => Promise<void>;
  i18nService: I18nService;
};

export const MAX_SEND_NAME_LENGTH = 100;
export const MAX_SEND_TEXT_LENGTH = 1000;
export const MAX_SEND_NOTES_LENGTH = 1000;
export const MAX_SEND_PASSWORD_LENGTH = 128;
export const MAX_SEND_ACCESS_COUNT = 1_000_000;

const HOUR_MS = 3_600_000;
const SAVED_WITHOUT_DETAILS_NOTE =
  "the change was saved; the Send's details are left out because they match a secret value";

const DEFAULT_DELETION_HOURS = 168;
const MAX_DELETION_HOURS = 720;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

type SendOptions = {
  notes?: string | null;
  password?: string;
  maxAccessCount?: number | null;
  expirationDate?: Date | null;
  deletionDate?: Date;
};

type CreateTextSendArgs = SendOptions & { name: string; text: string; hidden: boolean };
type EditSendArgs = SendOptions & { id: string; name?: string; disabled?: boolean };
type SendIdArgs = { id: string };

function freeText(value: unknown, name: string, max: number, nullable: boolean): string | null {
  if (value === null && nullable) {
    return null;
  }
  if (typeof value !== "string" || value === "" || Array.from(value).length > max) {
    throw new AgentOperationArgumentError(
      `${name} must be a non-empty string of at most ${max} characters`,
    );
  }
  if (hasUnsafeMaskedText(value)) {
    throw new AgentOperationArgumentError(`${name} has control or invisible characters`);
  }
  return value;
}

function isoDate(value: unknown, name: string): Date {
  if (typeof value !== "string" || !ISO_DATE.test(value) || Number.isNaN(Date.parse(value))) {
    throw new AgentOperationArgumentError(`${name} must be an ISO 8601 date with a time zone`);
  }
  return new Date(value);
}

function accessCount(value: unknown, nullable: boolean): number | null {
  if (value === null && nullable) {
    return null;
  }
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_SEND_ACCESS_COUNT
  ) {
    throw new AgentOperationArgumentError(
      `maxAccessCount must be a whole number from 1 to ${MAX_SEND_ACCESS_COUNT}`,
    );
  }
  return value;
}

function parseOptions(args: Record<string, unknown>, editing: boolean): SendOptions {
  const options: SendOptions = {};
  if (args["notes"] !== undefined) {
    options.notes = freeText(args["notes"], "notes", MAX_SEND_NOTES_LENGTH, editing);
  }
  if (args["password"] !== undefined) {
    options.password = freeText(
      args["password"],
      "password",
      MAX_SEND_PASSWORD_LENGTH,
      false,
    ) as string;
  }
  if (args["maxAccessCount"] !== undefined) {
    options.maxAccessCount = accessCount(args["maxAccessCount"], editing);
  }
  if (args["expirationDate"] !== undefined) {
    options.expirationDate =
      args["expirationDate"] === null && editing
        ? null
        : isoDate(args["expirationDate"], "expirationDate");
  }
  if (args["deletionDate"] !== undefined) {
    options.deletionDate = isoDate(args["deletionDate"], "deletionDate");
  }
  return options;
}

const OPTION_KEYS = [
  "notes",
  "password",
  "maxAccessCount",
  "expirationDate",
  "deletionDate",
] as const;

export function validateCreateTextSend(args: Record<string, unknown>): CreateTextSendArgs {
  allowOnly(args, ["name", "text", "hidden", ...OPTION_KEYS], "create_text_send");
  if (args["hidden"] !== undefined && typeof args["hidden"] !== "boolean") {
    throw new AgentOperationArgumentError("hidden must be true or false");
  }
  return {
    name: plainText(args["name"], "name", MAX_SEND_NAME_LENGTH),
    text: freeText(args["text"], "text", MAX_SEND_TEXT_LENGTH, false) as string,
    hidden: args["hidden"] === true,
    ...parseOptions(args, false),
  };
}

export function validateEditSend(args: Record<string, unknown>): EditSendArgs {
  allowOnly(args, ["id", "name", "disabled", ...OPTION_KEYS], "edit_send");
  const parsed: EditSendArgs = { id: requiredGuid(args, "id"), ...parseOptions(args, true) };
  if (args["name"] !== undefined) {
    parsed.name = plainText(args["name"], "name", MAX_SEND_NAME_LENGTH);
  }
  if (args["disabled"] !== undefined) {
    if (typeof args["disabled"] !== "boolean") {
      throw new AgentOperationArgumentError("disabled must be true or false");
    }
    parsed.disabled = args["disabled"];
  }
  if (Object.keys(parsed).length === 1) {
    throw new AgentOperationArgumentError("edit_send needs at least one field to change");
  }
  return parsed;
}

export function validateSendId(name: string) {
  return (args: Record<string, unknown>): SendIdArgs => {
    allowOnly(args, ["id"], name);
    return { id: requiredGuid(args, "id") };
  };
}

function validateNoArguments(args: Record<string, unknown>): Record<string, never> {
  allowOnly(args, [], "list_send");
  return {};
}

export function sendOperations(deps: SendOperationDeps): AgentOperation[] {
  const {
    sendService,
    sendApiService,
    sendDecryptionService,
    sendPolicyService,
    environmentService,
    showSendLink,
    i18nService,
  } = deps;
  const t = (key: string, ...args: string[]) => i18nService.t(key, ...args);

  /** Item Sends are shares of vault items, not Sends an agent can see or change. */
  const isAgentSend = (send: SendView) =>
    send.type === SendType.Text || send.type === SendType.File;

  const allSends = async (): Promise<SendView[]> =>
    (await firstValueFrom(sendService.sendViews$)).filter(isAgentSend);

  const loadSend = async (id: string): Promise<SendView> => {
    const send = (await allSends()).find((candidate) => candidate.id === id);
    if (send == null) {
      throw new AgentOperationNotFoundError("no such Send");
    }
    return send;
  };

  const revisionOf = (send: SendView) => send.revisionDate?.getTime();

  /** The dialog can stay open for a minute; the user approved the Send as it was shown. */
  const reload = async (approved: SendView): Promise<SendView> => {
    const latest = await loadSend(approved.id);
    if (revisionOf(latest) !== revisionOf(approved)) {
      throw new AgentOperationRefusedError("the Send changed while the request waited");
    }
    return latest;
  };

  const scanned = <T>(result: T, looked: SendView[], extra: string[] = []): T => {
    assertNoSecrets(JSON.stringify(result), [...looked.flatMap(sendSecrets), ...extra]);
    return result;
  };

  /**
   * Called after the write went through. A scan hit here is a coincidence of text, such as a text
   * that equals a projected value, so the result falls back to the minimal form with a note
   * instead of reporting an error for a change that was saved.
   */
  const committed = (
    result: object,
    minimal: object,
    looked: SendView[],
    extra: string[] = [],
  ): object => {
    try {
      assertNoSecrets(JSON.stringify(result), [...looked.flatMap(sendSecrets), ...extra]);
      return result;
    } catch (error) {
      if (error instanceof AgentSecretLeakError) {
        return { ...minimal, note: SAVED_WITHOUT_DETAILS_NOTE };
      }
      throw error;
    }
  };

  const shown = (value: string | null | undefined) => sanitizeAgentText(value);

  const row = (label: string, value: string, fromAgent = false): AgentOperationRow => ({
    label,
    value: fromAgent ? stripUnsafeText(value) : shown(value),
    fromAgent,
  });

  const secretRow = (label: string, value: string | null): AgentOperationRow =>
    value == null || value === ""
      ? { label, value: t("agentAccessValueCleared") }
      : { label, value, masked: true, fromAgent: true };

  const dateText = (value: Date | null | undefined, whenNone = "agentAccessValueEmpty") =>
    value == null ? t(whenNone) : value.toISOString();

  const limitText = (value: number | null | undefined) =>
    value == null ? t("agentAccessValueUnlimited") : String(value);

  /** The policies that decide whether an agent may create or change a Send at all. */
  const assertSendsAllowed = async () => {
    if (await firstValueFrom(sendPolicyService.disableSend$)) {
      throw new AgentOperationRefusedError("an organization policy prevents changing Sends");
    }
  };

  const assertPasswordAllowed = async (hasPassword: boolean) => {
    const whoCanAccess = await firstValueFrom(sendPolicyService.whoCanAccess$);
    if (whoCanAccess === WhoCanAccessType.SpecificPeople) {
      throw new AgentOperationRefusedError("an organization policy requires email verification");
    }
    if (whoCanAccess === WhoCanAccessType.PasswordProtected && !hasPassword) {
      throw new AgentOperationRefusedError("an organization policy requires a password");
    }
  };

  /** The deletion window an organization policy sets, in hours, if there is one. */
  const policyDeletionHours = async (): Promise<number | null> => {
    const info = await firstValueFrom(sendPolicyService.deletionDatePolicyInfo$);
    return info?.deletionHours ?? null;
  };

  const checkDates = (
    deletionDate: Date,
    expirationDate: Date | null | undefined,
    policyHours: number | null,
  ) => {
    const now = Date.now();
    const latest = now + (policyHours ?? MAX_DELETION_HOURS) * HOUR_MS;
    if (deletionDate.getTime() <= now || deletionDate.getTime() > latest) {
      throw new AgentOperationRefusedError("the deletion date is not allowed");
    }
    if (expirationDate != null) {
      if (expirationDate.getTime() <= now || expirationDate.getTime() > deletionDate.getTime()) {
        throw new AgentOperationRefusedError("the expiration date is not allowed");
      }
    }
  };

  const listSend: AgentOperation<Record<string, never>> = {
    name: "list_send",
    tier: "sends",
    requiresUnlock: true,
    unlockMessages: readUnlockMessages,
    validate: validateNoArguments,
    execute: async (_, context) => {
      requireUser(context.userId);
      const sends = (await allSends()).sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
      await approveOnce(context, {
        summary: {
          severity: "info",
          title: t("agentAccessListSendsTitle"),
          rows: [
            row(t("agentAccessRowSendsFound"), String(sends.length)),
            {
              kind: "consequence",
              label: t("agentAccessRowShares"),
              value: t("agentAccessGetsSendList"),
            },
            {
              kind: "withheld",
              label: t("agentAccessRowWithheld"),
              value: t("agentAccessWithholdsSend"),
            },
          ],
        },
      });
      return scanned({ sends: sends.map(projectSend) }, sends);
    },
  };

  const getSend: AgentOperation<SendIdArgs> = {
    name: "get_send",
    tier: "sends",
    requiresUnlock: true,
    unlockMessages: readUnlockMessages,
    validate: validateSendId("get_send"),
    execute: async ({ id }, context) => {
      requireUser(context.userId);
      const send = await loadSend(id);
      await approveOnce(context, {
        summary: {
          severity: "info",
          title: t("agentAccessGetSendTitle"),
          rows: [
            row(t("name"), send.name),
            {
              kind: "consequence",
              label: t("agentAccessRowShares"),
              value: t("agentAccessGetsSend"),
            },
            {
              kind: "withheld",
              label: t("agentAccessRowWithheld"),
              value: t("agentAccessWithholdsSend"),
            },
          ],
        },
      });
      return scanned({ send: projectSend(send) }, [send]);
    },
  };

  /** Rows for the options both create and edit take; an edit shows each as before and after. */
  const optionRows = (options: SendOptions, current: SendView | undefined): AgentOperationRow[] => {
    const rows: AgentOperationRow[] = [];
    const change = (label: string, was: string, now: string) => {
      rows.push(
        current == null
          ? { label, value: now, fromAgent: true }
          : { label, before: was, after: now, fromAgent: true },
      );
    };
    if (options.notes !== undefined) {
      rows.push(secretRow(t("notes"), options.notes));
    }
    if (options.password !== undefined) {
      rows.push(secretRow(t("password"), options.password));
    }
    if (options.maxAccessCount !== undefined) {
      change(
        t("maxAccessCount"),
        limitText(current?.maxAccessCount),
        limitText(options.maxAccessCount),
      );
    }
    if (options.expirationDate !== undefined) {
      change(
        t("expirationDate"),
        dateText(current?.expirationDate, "agentAccessValueNeverExpires"),
        dateText(options.expirationDate, "agentAccessValueNeverExpires"),
      );
    }
    if (options.deletionDate !== undefined) {
      change(t("deletionDate"), dateText(current?.deletionDate), dateText(options.deletionDate));
    }
    return rows;
  };

  const createTextSend: AgentOperation<CreateTextSendArgs> = {
    name: "create_text_send",
    tier: "sends",
    requiresUnlock: true,
    unlockMessages: writeUnlockMessages,
    validate: validateCreateTextSend,
    execute: async (args, context) => {
      const userId = requireUser(context.userId);
      await assertSendsAllowed();
      const allowed = await firstValueFrom(sendPolicyService.allowedSendTypes$);
      if (!allowed.includes(SendType.Text)) {
        throw new AgentOperationRefusedError("an organization policy blocks text Sends");
      }
      await assertPasswordAllowed(args.password != null);
      const policyHours = await policyDeletionHours();
      const deletionDate =
        args.deletionDate ??
        new Date(Date.now() + (policyHours ?? DEFAULT_DELETION_HOURS) * HOUR_MS);
      checkDates(deletionDate, args.expirationDate, policyHours);
      // The result names the Send, so a name that holds what the agent sent as a secret would
      // trip the scan after the Send exists. Refuse it before anything is created.
      const supplied = [args.text, args.notes, args.password].filter(
        (value): value is string => value != null,
      );
      assertNoSecrets(JSON.stringify({ name: args.name }), supplied);

      await approveOnce(context, {
        summary: {
          severity: "info",
          title: t("agentAccessCreateSendTitle"),
          rows: [
            row(t("name"), args.name, true),
            row(t("type"), t("sendTypeText")),
            secretRow(t("text"), args.text),
            row(t("hideTextByDefault"), t(args.hidden ? "yes" : "no"), true),
            ...optionRows(
              {
                notes: args.notes,
                password: args.password,
                maxAccessCount: args.maxAccessCount,
                expirationDate: args.expirationDate,
                deletionDate,
              },
              undefined,
            ),
            {
              kind: "consequence",
              label: t("agentAccessRowChange"),
              value: t("agentAccessChangeCreateSend"),
            },
          ],
        },
      });
      // A policy can change while the dialog is open.
      await assertSendsAllowed();
      checkDates(deletionDate, args.expirationDate, policyHours);

      const view = new SendView();
      view.type = SendType.Text;
      view.name = args.name;
      view.notes = args.notes ?? null;
      view.text.text = args.text;
      view.text.hidden = args.hidden;
      view.maxAccessCount = args.maxAccessCount ?? undefined;
      view.expirationDate = args.expirationDate ?? null;
      view.deletionDate = deletionDate;
      view.authType = args.password != null ? AuthType.Password : AuthType.None;
      const saved = await sendApiService.saveView(view, null, args.password, context.signal);
      const created = await sendDecryptionService.decryptSend(saved, userId);
      const environment = await firstValueFrom(environmentService.getEnvironment$(userId));
      const link = `${environment.getSendUrl()}${created.accessId}/${created.urlB64Key}`;

      const name = shown(created.name);
      const hasPassword = args.password != null;
      context.afterReply(() => showSendLink({ name, link, hasPassword }));
      return committed(
        { send: projectSend(created), linkShownToUser: true },
        { send: { id: created.id }, linkShownToUser: true },
        [created],
        [...supplied, link],
      );
    },
  };

  const editSend: AgentOperation<EditSendArgs> = {
    name: "edit_send",
    tier: "sends",
    requiresUnlock: true,
    unlockMessages: writeUnlockMessages,
    validate: validateEditSend,
    execute: async (args, context) => {
      const userId = requireUser(context.userId);
      await assertSendsAllowed();
      if (args.password != null) {
        await assertPasswordAllowed(true);
      }
      const current = await loadSend(args.id);
      if (args.password != null && current.authType === AuthType.Email) {
        throw new AgentOperationRefusedError(
          "the Send is protected by email; a password would replace that restriction",
        );
      }
      const policyHours = await policyDeletionHours();
      if (args.deletionDate !== undefined || args.expirationDate != null) {
        checkDates(
          args.deletionDate ?? current.deletionDate,
          args.expirationDate === undefined ? current.expirationDate : args.expirationDate,
          args.deletionDate === undefined ? null : policyHours,
        );
      }
      const supplied = [args.notes, args.password].filter(
        (value): value is string => value != null,
      );
      const resultName = args.name ?? current.name;
      assertNoSecrets(JSON.stringify({ name: resultName }), [...sendSecrets(current), ...supplied]);

      const rows: AgentOperationRow[] = [row(t("name"), current.name)];
      if (args.name !== undefined) {
        rows[0] = {
          label: t("name"),
          before: shown(current.name),
          after: args.name,
          fromAgent: true,
        };
      }
      if (args.disabled !== undefined) {
        rows.push({
          label: t("disabled"),
          before: t(current.disabled ? "yes" : "no"),
          after: t(args.disabled ? "yes" : "no"),
          fromAgent: true,
        });
      }
      rows.push(...optionRows(args, current), {
        kind: "consequence",
        label: t("agentAccessRowChange"),
        value: t("agentAccessChangeEditSend"),
      });
      const reEnables = args.disabled === false && current.disabled;
      const replacesPassword = args.password != null && current.authType === AuthType.Password;
      const widensLimit =
        args.maxAccessCount !== undefined &&
        current.maxAccessCount != null &&
        (args.maxAccessCount == null || args.maxAccessCount > current.maxAccessCount);
      const widensExpiry =
        args.expirationDate !== undefined &&
        current.expirationDate != null &&
        (args.expirationDate == null ||
          args.expirationDate.getTime() > current.expirationDate.getTime());
      const widens = reEnables || replacesPassword || widensLimit || widensExpiry;
      if (widens) {
        rows.push({
          kind: "consequence",
          label: t("agentAccessRowWarning"),
          value: t("agentAccessEditSendWidens"),
        });
      }
      await approveOnce(context, {
        summary: {
          severity: widens ? "warn" : "info",
          title: t("agentAccessEditSendTitle"),
          rows,
        },
      });
      await assertSendsAllowed();
      const approved = await reload(current);

      const next = Object.assign(new SendView(), approved);
      if (args.name !== undefined) {
        next.name = args.name;
      }
      if (args.disabled !== undefined) {
        next.disabled = args.disabled;
      }
      if (args.notes !== undefined) {
        next.notes = args.notes;
      }
      if (args.maxAccessCount !== undefined) {
        next.maxAccessCount = args.maxAccessCount ?? undefined;
      }
      if (args.expirationDate !== undefined) {
        next.expirationDate = args.expirationDate;
      }
      if (args.deletionDate !== undefined) {
        next.deletionDate = args.deletionDate;
      }
      if (args.password != null) {
        next.authType = AuthType.Password;
      }
      const saved = await sendApiService.saveView(next, null, args.password, context.signal);
      const updated = await sendDecryptionService.decryptSend(saved, userId);
      return committed(
        { send: projectSend(updated) },
        { send: { id: updated.id } },
        [updated, approved],
        supplied,
      );
    },
  };

  const removeSendPassword: AgentOperation<SendIdArgs> = {
    name: "remove_send_password",
    tier: "sends",
    requiresUnlock: true,
    unlockMessages: writeUnlockMessages,
    validate: validateSendId("remove_send_password"),
    execute: async ({ id }, context) => {
      requireUser(context.userId);
      await assertSendsAllowed();
      const current = await loadSend(id);
      if (current.authType !== AuthType.Password) {
        throw new AgentOperationRefusedError("the Send has no password");
      }
      if (current.disabled) {
        throw new AgentOperationRefusedError("the Send is disabled");
      }
      if (await firstValueFrom(sendPolicyService.sendAuthRequired$)) {
        throw new AgentOperationRefusedError(
          "an organization policy requires Sends to be protected",
        );
      }
      await approveOnce(context, {
        summary: {
          severity: "warn",
          title: t("agentAccessRemoveSendPasswordTitle"),
          rows: [
            row(t("name"), current.name),
            {
              kind: "consequence",
              label: t("agentAccessRowChange"),
              value: t("agentAccessChangeRemoveSendPassword"),
            },
          ],
        },
      });
      await assertSendsAllowed();
      const approved = await reload(current);
      await sendApiService.removeAuth(id);
      const updated = Object.assign(new SendView(), approved, {
        authType: AuthType.None,
        password: null,
      });
      return committed({ send: projectSend(updated) }, { send: { id: updated.id } }, [approved]);
    },
  };

  const deleteSend: AgentOperation<SendIdArgs> = {
    name: "delete_send",
    tier: "sends",
    requiresUnlock: true,
    unlockMessages: writeUnlockMessages,
    validate: validateSendId("delete_send"),
    execute: async ({ id }, context) => {
      requireUser(context.userId);
      const current = await loadSend(id);
      await approveOnce(context, {
        summary: {
          severity: "danger",
          title: t("agentAccessDeleteSendTitle"),
          rows: [
            row(t("name"), current.name),
            {
              kind: "consequence",
              label: t("agentAccessRowChange"),
              value: t("agentAccessChangeDeleteSend"),
            },
          ],
        },
      });
      const approved = await reload(current);
      await sendApiService.delete(id);
      return committed(
        { deleted: { object: "send", id, name: shown(approved.name) } },
        { deleted: { object: "send", id } },
        [approved],
      );
    },
  };

  return [
    listSend as AgentOperation,
    getSend as AgentOperation,
    createTextSend as AgentOperation,
    editSend as AgentOperation,
    removeSendPassword as AgentOperation,
    deleteSend as AgentOperation,
  ];
}
