import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";
import { FolderApiServiceAbstraction } from "@bitwarden/common/vault/abstractions/folder/folder-api.service.abstraction";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { FolderData } from "@bitwarden/common/vault/models/data/folder.data";
import { Folder } from "@bitwarden/common/vault/models/domain/folder";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { KeyService } from "@bitwarden/key-management";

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
import {
  folderWriteOperations,
  MAX_FOLDER_NAME_LENGTH,
  validateCreateFolder,
  validateEditFolder,
} from "./folder.operations";

const userId = "user-1" as UserId;
const folderId = "22222222-2222-4222-8222-222222222222";
const savedRevision = "2026-02-02T00:00:00.000Z";

describe("folder write operations", () => {
  let folders: FolderView[];
  let approvals: AgentOperationApproval[];
  let approveError: Error | undefined;
  let tierOff: boolean;
  let timeShort: boolean;
  let onApprove: (() => void) | undefined;

  const folderService = mock<FolderService>();
  const folderApiService = mock<FolderApiServiceAbstraction>();
  const keyService = mock<KeyService>();
  const i18nService = mock<I18nService>();

  const operations = () =>
    Object.fromEntries(
      folderWriteOperations({ folderService, folderApiService, keyService, i18nService }).map(
        (operation) => [operation.name, operation],
      ),
    ) as Record<string, AgentOperation<unknown>>;

  const context = (): AgentOperationContext => ({
    userId,
    requester: { app: { pid: 1, name: "agent" }, chain: [], bundledCli: false },
    deadline: Date.now() + 60_000,
    signal: new AbortController().signal,
    afterReply: jest.fn(),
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

  const folderView = (id: string, name: string, revisionDate: Date) => {
    const view = new FolderView();
    view.id = id;
    view.name = name;
    view.revisionDate = revisionDate;
    return view;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    approvals = [];
    approveError = undefined;
    tierOff = false;
    timeShort = false;
    onApprove = undefined;
    folders = [
      folderView("", "No folder", new Date()),
      folderView(folderId, "Work", new Date("2026-01-01T00:00:00.000Z")),
    ];
    i18nService.t.mockImplementation((key: string) => key);
    folderService.folderViews$.mockImplementation(() => of(folders));
    folderService.encrypt.mockResolvedValue({ marker: "encrypted" } as unknown as Folder);
    keyService.userKey$.mockReturnValue(of({ marker: "key" } as never));
    folderApiService.save.mockImplementation(
      async (_, __) =>
        ({ id: folderId, name: "enc", revisionDate: savedRevision }) as unknown as FolderData,
    );
  });

  it("registers the two folder writes in the write tier, behind an unlock", () => {
    for (const name of ["create_folder", "edit_folder"]) {
      expect(operations()[name]).toMatchObject({ tier: "write", requiresUnlock: true });
    }
  });

  describe("validation", () => {
    it.each([
      ["no name", {}],
      ["an empty name", { name: "  " }],
      ["a number", { name: 1 }],
      ["an extra argument", { name: "Work", parent: "x" }],
      ["a control character", { name: "Wo\u0000rk" }],
      ["a bidi override", { name: "Work‮gpj" }],
      ["a line break", { name: "Work\nclose" }],
      ["a name that is too long", { name: "a".repeat(MAX_FOLDER_NAME_LENGTH + 1) }],
    ])("create_folder rejects %s", (_, args) => {
      expect(() => validateCreateFolder(args)).toThrow(AgentOperationArgumentError);
    });

    it("create_folder trims the name and accepts the longest one", () => {
      expect(validateCreateFolder({ name: "  Work  " })).toEqual({ name: "Work" });
      const longest = "a".repeat(MAX_FOLDER_NAME_LENGTH);
      expect(validateCreateFolder({ name: longest })).toEqual({ name: longest });
    });

    it.each([
      ["no id", { name: "New" }],
      ["an id that is not a guid", { id: "../x", name: "New" }],
      ["no name", { id: folderId }],
      ["an extra argument", { id: folderId, name: "New", permanent: true }],
    ])("edit_folder rejects %s", (_, args) => {
      expect(() => validateEditFolder(args)).toThrow(AgentOperationArgumentError);
    });
  });

  describe("create_folder", () => {
    it("asks first, then saves the approved name once and returns the folder metadata", async () => {
      const result = await run("create_folder", { name: "Projects" });

      expect(folderApiService.save).toHaveBeenCalledTimes(1);
      const view = folderService.encrypt.mock.calls[0][0];
      expect(view.id).toBe("");
      expect(view.name).toBe("Projects");
      expect(result).toEqual({
        folder: { id: folderId, name: "Projects", revisionDate: savedRevision },
      });
    });

    it("shows the name as the agent's own words and offers no way to remember", async () => {
      await run("create_folder", { name: "Projects" });

      const [approval] = approvals;
      expect(approval.summary.severity).toBe("info");
      expect(approval.summary.rows[0]).toMatchObject({
        value: "Projects",
        fromAgent: true,
      });
      expect(approval.rememberScope).toBeUndefined();
      expect(approval.reprompt).toBeUndefined();
    });

    it("saves nothing when the user denies", async () => {
      approveError = new AgentOperationDeniedError("no");

      await expect(run("create_folder", { name: "Projects" })).rejects.toBeInstanceOf(
        AgentOperationDeniedError,
      );
      expect(folderApiService.save).not.toHaveBeenCalled();
    });

    it("saves nothing when the tier went off while the dialog was open", async () => {
      onApprove = () => {
        tierOff = true;
      };

      await expect(run("create_folder", { name: "Projects" })).rejects.toBeInstanceOf(
        AgentOperationTierOffError,
      );
      expect(folderApiService.save).not.toHaveBeenCalled();
    });

    it("saves nothing and times out when too little time is left for the server call", async () => {
      timeShort = true;

      await expect(run("create_folder", { name: "Projects" })).rejects.toBeInstanceOf(
        AgentOperationExpiredError,
      );
      expect(folderApiService.save).not.toHaveBeenCalled();
    });

    it("refuses without an account and when the vault has no key", async () => {
      const operation = operations()["create_folder"];
      await expect(
        operation.execute({ name: "x" }, { ...context(), userId: undefined }),
      ).rejects.toBeInstanceOf(AgentOperationRefusedError);

      keyService.userKey$.mockReturnValue(of(null as never));
      await expect(run("create_folder", { name: "x" })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(folderApiService.save).not.toHaveBeenCalled();
    });
  });

  describe("edit_folder", () => {
    it("shows the folder's current name from the vault, and the new name as the agent's", async () => {
      await run("edit_folder", { id: folderId, name: "Office" });

      expect(approvals[0].summary.rows[0]).toEqual({
        label: "folder",
        before: "Work",
        after: "Office",
        fromAgent: true,
      });
      expect(approvals[0].rememberScope).toBeUndefined();
    });

    it("saves the new name under the approved id", async () => {
      const result = await run("edit_folder", { id: folderId, name: "Office" });

      const view = folderService.encrypt.mock.calls[0][0];
      expect(view.id).toBe(folderId);
      expect(view.name).toBe("Office");
      expect(result).toEqual({
        folder: { id: folderId, name: "Office", revisionDate: savedRevision },
      });
    });

    it("sanitizes the current name it shows", async () => {
      folders[1].name = "Wo‮rk";

      await run("edit_folder", { id: folderId, name: "Office" });

      expect(approvals[0].summary.rows[0].before).toBe("Work");
    });

    it("is not found, and asks nothing, for an unknown folder", async () => {
      await expect(
        run("edit_folder", { id: "33333333-3333-4333-8333-333333333333", name: "x" }),
      ).rejects.toBeInstanceOf(AgentOperationNotFoundError);
      expect(approvals).toHaveLength(0);
    });

    it("saves nothing when the user denies or the tier went off", async () => {
      approveError = new AgentOperationDeniedError("no");
      await expect(run("edit_folder", { id: folderId, name: "x" })).rejects.toBeInstanceOf(
        AgentOperationDeniedError,
      );

      approveError = undefined;
      onApprove = () => {
        tierOff = true;
      };
      await expect(run("edit_folder", { id: folderId, name: "x" })).rejects.toBeInstanceOf(
        AgentOperationTierOffError,
      );
      expect(folderApiService.save).not.toHaveBeenCalled();
    });

    it("refuses when the folder changed while the dialog was open", async () => {
      onApprove = () => {
        folders = [folderView(folderId, "Renamed elsewhere", new Date("2026-01-05T00:00:00.000Z"))];
      };

      await expect(run("edit_folder", { id: folderId, name: "Office" })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(folderApiService.save).not.toHaveBeenCalled();
    });

    it("is not found when the folder was deleted while the dialog was open", async () => {
      onApprove = () => {
        folders = [];
      };

      await expect(run("edit_folder", { id: folderId, name: "Office" })).rejects.toBeInstanceOf(
        AgentOperationNotFoundError,
      );
      expect(folderApiService.save).not.toHaveBeenCalled();
    });
  });
});
