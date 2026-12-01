import { firstValueFrom } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { UserId } from "@bitwarden/common/types/guid";
import { FolderApiServiceAbstraction } from "@bitwarden/common/vault/abstractions/folder/folder-api.service.abstraction";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { KeyService } from "@bitwarden/key-management";

import {
  AgentOperation,
  AgentOperationArgumentError,
  AgentOperationNotFoundError,
  AgentOperationRefusedError,
} from "./agent-operation";
import { projectFolder } from "./agent-projections";
import { sanitizeAgentText } from "./agent-text";

export type FolderOperationDeps = {
  folderService: FolderService;
  folderApiService: FolderApiServiceAbstraction;
  keyService: KeyService;
  i18nService: I18nService;
};

/** The longest name `sanitizeAgentText` keeps whole, so the dialog shows the name that is saved. */
export const MAX_FOLDER_NAME_LENGTH = 100;

type CreateFolderArgs = { name: string };
type EditFolderArgs = { id: string; name: string };

function allowOnly(args: Record<string, unknown>, allowed: readonly string[], name: string) {
  const unknown = Object.keys(args).find((key) => !allowed.includes(key));
  if (unknown != null) {
    throw new AgentOperationArgumentError(`${name} does not take ${JSON.stringify(unknown)}`);
  }
}

/**
 * A name that sanitizing would change is refused instead of cleaned, so the name the user
 * approves is exactly the name that is saved.
 */
function folderName(args: Record<string, unknown>): string {
  const name = args["name"];
  if (typeof name !== "string" || name.trim() === "") {
    throw new AgentOperationArgumentError("name must be a non-empty string");
  }
  if (Array.from(name).length > MAX_FOLDER_NAME_LENGTH) {
    throw new AgentOperationArgumentError(
      `name must be at most ${MAX_FOLDER_NAME_LENGTH} characters`,
    );
  }
  const trimmed = name.trim();
  if (sanitizeAgentText(trimmed) !== trimmed) {
    throw new AgentOperationArgumentError("name has control or invisible characters");
  }
  return trimmed;
}

export function validateCreateFolder(args: Record<string, unknown>): CreateFolderArgs {
  allowOnly(args, ["name"], "create_folder");
  return { name: folderName(args) };
}

export function validateEditFolder(args: Record<string, unknown>): EditFolderArgs {
  allowOnly(args, ["id", "name"], "edit_folder");
  const id = args["id"];
  if (typeof id !== "string" || !Utils.isGuid(id)) {
    throw new AgentOperationArgumentError("id must be a folder id");
  }
  return { id, name: folderName(args) };
}

export function folderWriteOperations({
  folderService,
  folderApiService,
  keyService,
  i18nService,
}: FolderOperationDeps): AgentOperation[] {
  const t = (key: string) => i18nService.t(key);

  const unlockMessages = {
    required: "agentAccessWriteUnlockRequired",
    timeout: "agentAccessWriteUnlockTimeout",
  };

  const requireUser = (userId: UserId | undefined): UserId => {
    if (userId == null) {
      throw new AgentOperationRefusedError("no active account");
    }
    return userId;
  };

  const findFolder = async (id: string, userId: UserId): Promise<FolderView> => {
    const folders = await firstValueFrom(folderService.folderViews$(userId));
    const folder = folders.find((candidate) => candidate.id === id);
    if (folder == null) {
      throw new AgentOperationNotFoundError("no such folder");
    }
    return folder;
  };

  const save = async (view: FolderView, userId: UserId) => {
    const userKey = await firstValueFrom(keyService.userKey$(userId));
    if (userKey == null) {
      throw new AgentOperationRefusedError("the vault is locked");
    }
    const saved = await folderApiService.save(await folderService.encrypt(view, userKey), userId);
    const result = new FolderView();
    result.id = saved.id;
    result.name = view.name;
    result.revisionDate = new Date(saved.revisionDate);
    return { folder: projectFolder(result) };
  };

  const createFolder: AgentOperation<CreateFolderArgs> = {
    name: "create_folder",
    tier: "write",
    requiresUnlock: true,
    unlockMessages,
    validate: validateCreateFolder,
    execute: async ({ name }, context) => {
      const userId = requireUser(context.userId);
      await context.approve({
        summary: {
          severity: "info",
          title: t("agentAccessCreateFolderTitle"),
          rows: [
            { label: t("agentAccessRowFolderName"), value: name, fromAgent: true },
            {
              kind: "consequence",
              label: t("agentAccessRowChange"),
              value: t("agentAccessChangeCreateFolder"),
            },
          ],
        },
      });
      await context.assertTierOn();
      context.assertTimeToWrite();
      const view = new FolderView();
      view.name = name;
      return save(view, userId);
    },
  };

  const editFolder: AgentOperation<EditFolderArgs> = {
    name: "edit_folder",
    tier: "write",
    requiresUnlock: true,
    unlockMessages,
    validate: validateEditFolder,
    execute: async ({ id, name }, context) => {
      const userId = requireUser(context.userId);
      const current = await findFolder(id, userId);
      const approvedRevision = current.revisionDate?.getTime();
      await context.approve({
        summary: {
          severity: "info",
          title: t("agentAccessEditFolderTitle"),
          rows: [
            {
              label: t("folder"),
              before: sanitizeAgentText(current.name),
              after: name,
              fromAgent: true,
            },
            {
              kind: "consequence",
              label: t("agentAccessRowChange"),
              value: t("agentAccessChangeEditFolder"),
            },
          ],
        },
      });
      await context.assertTierOn();
      context.assertTimeToWrite();
      // The dialog can stay open for a minute, so the folder may have been renamed or removed
      // meanwhile; the user approved a change to the folder as it was shown.
      const latest = await findFolder(id, userId);
      if (latest.revisionDate?.getTime() !== approvedRevision) {
        throw new AgentOperationRefusedError("the folder changed while the request waited");
      }
      const view = new FolderView();
      view.id = id;
      view.name = name;
      return save(view, userId);
    },
  };

  return [createFolder as AgentOperation, editFolder as AgentOperation];
}
