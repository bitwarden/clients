import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { AuditService } from "@bitwarden/common/abstractions/audit.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CollectionId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { CipherType, FieldType } from "@bitwarden/common/vault/enums";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";

import { FingerprintPhraseService } from "../../../app/accounts/settings-account/security-and-danger";

import { S, allCiphers, assertSurfacesLeakNothing } from "./agent-leak.spec-util";
import {
  AgentOperation,
  AgentOperationApproval,
  AgentOperationArgumentError,
  AgentOperationContext,
  AgentOperationDeniedError,
  AgentOperationNotFoundError,
  AgentOperationRefusedError,
  AgentOperationTierOffError,
} from "./agent-operation";
import { AgentSecretLeakError } from "./agent-secret-scan";
import {
  describeGeneration,
  GENERATE_NOTE,
  LIST_PAGE_SIZE,
  validateGenerate,
  validateGet,
  validateList,
  vaultReadOperations,
} from "./vault-read.operations";

const userId = "user-1" as UserId;
const orgId = "11111111-1111-4111-8111-111111111111" as OrganizationId;
const folderId = "22222222-2222-4222-8222-222222222222";
const collectionId = "33333333-3333-4333-8333-333333333333" as CollectionId;
const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("vault read operations", () => {
  let ciphers: CipherView[];
  let approvals: AgentOperationApproval[];
  let approveError: Error | undefined;
  let tierOff: boolean;

  const cipherService = mock<CipherService>();
  const folderService = mock<FolderService>();
  const collectionService = mock<CollectionService>();
  const organizationService = mock<OrganizationService>();
  const auditService = mock<AuditService>();
  const fingerprintPhraseService = mock<FingerprintPhraseService>();
  const i18nService = mock<I18nService>();

  const operations = () => {
    const found = vaultReadOperations({
      cipherService,
      folderService,
      collectionService,
      organizationService,
      auditService,
      fingerprintPhraseService,
      i18nService,
    });
    return Object.fromEntries(found.map((operation) => [operation.name, operation])) as Record<
      string,
      AgentOperation<unknown>
    >;
  };

  const context = (overrides: Partial<AgentOperationContext> = {}): AgentOperationContext => ({
    userId,
    requester: { app: { pid: 1, name: "agent" }, chain: [], bundledCli: false },
    deadline: Date.now() + 60_000,
    signal: new AbortController().signal,
    afterReply: jest.fn(),
    assertTimeToWrite: () => undefined,
    assertTierOn: async () => {
      if (tierOff) {
        throw new AgentOperationTierOffError();
      }
    },
    approve: async (approval) => {
      approvals.push(approval);
      if (approveError != null) {
        throw approveError;
      }
    },
    ...overrides,
  });

  const run = async (name: string, args: Record<string, unknown>) => {
    const operation = operations()[name];
    return operation.execute(operation.validate(args), context());
  };

  /** Every string the user or the agent could see for one call. */
  const surfaces = (result: unknown) => [
    JSON.stringify(result),
    ...approvals.flatMap((approval) => JSON.stringify(approval)),
  ];

  const login = () => ciphers.find((cipher) => cipher.type === CipherType.Login)!;

  beforeEach(() => {
    jest.clearAllMocks();
    approvals = [];
    approveError = undefined;
    tierOff = false;
    ciphers = allCiphers().map((cipher, index) => {
      cipher.id = guid(index + 1);
      return cipher;
    });
    i18nService.t.mockImplementation((key: string, ...args: string[]) =>
      args.length > 0 ? `${key}(${args.join(",")})` : key,
    );
    cipherService.cipherListViews$.mockImplementation(() => of(ciphers));
    cipherService.getAllDecryptedForIds.mockImplementation(async (_, ids) =>
      ciphers.filter((cipher) => ids.includes(cipher.id)),
    );
    cipherService.filterCiphersForUrl.mockImplementation((async (
      views: CipherView[],
      url: string,
    ) =>
      views.filter((view) =>
        (view.login?.uris ?? []).some((uri) => uri.uri?.includes(new URL(url).hostname)),
      )) as never);
    const folder = new FolderView();
    folder.id = folderId;
    folder.name = "Work";
    const unfiled = new FolderView();
    folderService.folderViews$.mockReturnValue(of([unfiled, folder]));
    collectionService.decryptedCollections$.mockReturnValue(
      of([new CollectionView({ id: collectionId, organizationId: orgId, name: "Finance" })]),
    );
    organizationService.organizations$.mockReturnValue(of([{ id: orgId, name: "Acme" } as never]));
    auditService.passwordLeakedStrict.mockResolvedValue(3);
    fingerprintPhraseService.phrase.mockResolvedValue(["alpha", "bravo", "charlie"]);
  });

  describe("registration", () => {
    it("registers list and get as read operations that wait for an unlock", () => {
      const { list, get } = operations();

      for (const operation of [list, get]) {
        expect(operation.tier).toBe("read");
        expect(operation.requiresUnlock).toBe(true);
      }
    });

    it("registers generate as a read operation that needs no unlock", () => {
      const { generate } = operations();

      expect(generate.tier).toBe("read");
      expect(generate.requiresUnlock).toBe(false);
    });
  });

  describe("validateList", () => {
    it("takes the type and defaults the item filters", () => {
      expect(validateList({ type: "items" })).toEqual({
        type: "items",
        search: undefined,
        url: undefined,
        folderid: undefined,
        collectionid: undefined,
        organizationid: undefined,
        trash: false,
        offset: 0,
      });
      expect(validateList({ type: "folders" })).toEqual({ type: "folders" });
    });

    it("trims text filters and treats a blank one as absent", () => {
      expect(validateList({ type: "items", search: "  bank ", url: "  " })).toMatchObject({
        search: "bank",
        url: undefined,
      });
    });

    it.each([
      ["no type", {}],
      ["an unknown type", { type: "org-members" }],
      ["an org type", { type: "org-collections" }],
      ["a non-string type", { type: 1 }],
      ["an unknown key", { type: "items", output: "x" }],
      ["a filter on a type that has none", { type: "folders", search: "x" }],
      ["a search that is not text", { type: "items", search: 5 }],
      ["a search that is too long", { type: "items", search: "x".repeat(257) }],
      ["a folder id that is not an id", { type: "items", folderid: "work" }],
      ["a collection id that is not an id", { type: "items", collectionid: "x" }],
      ["an organization id that is not an id", { type: "items", organizationid: "x" }],
      ["a trash flag that is not boolean", { type: "items", trash: "true" }],
      ["a negative offset", { type: "items", offset: -1 }],
      ["a fractional offset", { type: "items", offset: 1.5 }],
      ["an offset past the limit", { type: "items", offset: 100_001 }],
    ])("rejects %s", (_, args) => {
      expect(() => validateList(args)).toThrow(AgentOperationArgumentError);
    });
  });

  describe("validateGet", () => {
    it.each(["item", "username", "uri", "exposed"])("takes %s by id only", (object) => {
      expect(validateGet({ object, id: guid(1) })).toEqual({ object, id: guid(1) });
      expect(() => validateGet({ object, id: "GitHub" })).toThrow(
        expect.objectContaining({ message: "get needs the item's id; use list to find it" }),
      );
    });

    it("takes a folder, collection or organization by id", () => {
      for (const object of ["folder", "collection", "organization"]) {
        expect(validateGet({ object, id: folderId })).toEqual({ object, id: folderId });
        expect(() => validateGet({ object, id: "Work" })).toThrow(AgentOperationArgumentError);
      }
    });

    it("takes the fingerprint of the signed-in user only", () => {
      expect(validateGet({ object: "fingerprint", id: "me" })).toEqual({
        object: "fingerprint",
        id: "me",
      });
      expect(() => validateGet({ object: "fingerprint", id: folderId })).toThrow(
        AgentOperationArgumentError,
      );
    });

    it.each(["password", "totp", "notes"])("never answers get %s", (object) => {
      expect(() => validateGet({ object, id: guid(1) })).toThrow(
        expect.objectContaining({ message: `get ${object} is never answered` }),
      );
    });

    it.each([
      ["an object that is not offered", { object: "attachment", id: "x" }],
      ["an org object", { object: "org-collection", id: guid(1) }],
      ["no object", { id: "x" }],
      ["no id", { object: "item" }],
      ["a blank id", { object: "item", id: " " }],
      ["an unknown key", { object: "item", id: "x", output: "/tmp" }],
      ["an item id key", { object: "item", id: "x", itemid: guid(1) }],
    ])("rejects %s", (_, args) => {
      expect(() => validateGet(args)).toThrow(AgentOperationArgumentError);
    });
  });

  describe("validateGenerate", () => {
    it("defaults to a 14 character password", () => {
      expect(validateGenerate({})).toEqual({
        passphrase: false,
        length: 14,
        uppercase: 1,
        lowercase: 1,
        number: 1,
        special: 1,
        words: 3,
        separator: "-",
        capitalize: false,
      });
    });

    it.each([
      ["a short length", { length: 4 }],
      ["a long length", { length: 129 }],
      ["a fractional length", { length: 8.5 }],
      ["a negative count", { number: -1 }],
      ["too few words", { passphrase: true, words: 2 }],
      ["too many words", { passphrase: true, words: 21 }],
      ["a long separator", { separator: "-".repeat(11) }],
      ["a separator that is not text", { separator: 1 }],
      ["minimum counts above the length", { length: 6, uppercase: 3, lowercase: 3, number: 1 }],
      ["an unknown key", { value: true }],
      ["a flag that is not boolean", { passphrase: "yes" }],
    ])("rejects %s", (_, args) => {
      expect(() => validateGenerate(args)).toThrow(AgentOperationArgumentError);
    });

    it("lets a passphrase ignore the character counts", () => {
      expect(() =>
        validateGenerate({ passphrase: true, length: 5, uppercase: 9, words: 4 }),
      ).not.toThrow();
    });
  });

  describe("describeGeneration", () => {
    it("rates a password by its character sets and length", () => {
      const weak = describeGeneration(
        validateGenerate({ length: 6, uppercase: 0, number: 0, special: 0 }),
      );
      const strong = describeGeneration(validateGenerate({ length: 24 }));

      expect(weak).toMatchObject({
        kind: "password",
        characterSets: ["lowercase"],
        strength: "weak",
      });
      expect(strong.strength).toBe("very strong");
      expect(strong.entropyBits).toBeGreaterThan(weak.entropyBits);
    });

    it("rates a passphrase by its word count", () => {
      expect(describeGeneration(validateGenerate({ passphrase: true, words: 3 }))).toMatchObject({
        kind: "passphrase",
        words: 3,
        entropyBits: 39,
        strength: "weak",
      });
      expect(describeGeneration(validateGenerate({ passphrase: true, words: 6 })).strength).toBe(
        "strong",
      );
    });
  });

  describe("generate", () => {
    it("describes the policy and returns no value", async () => {
      const result = (await run("generate", { length: 20 })) as Record<string, unknown>;

      expect(result).toMatchObject({ generated: false, kind: "password", length: 20 });
      expect(result["note"]).toBe(GENERATE_NOTE);
      expect(Object.keys(result).sort()).toEqual(
        ["characterSets", "entropyBits", "generated", "kind", "length", "note", "strength"].sort(),
      );
    });

    it("opens no dialog and reads nothing from the vault", async () => {
      await run("generate", {});

      expect(approvals).toEqual([]);
      expect(cipherService.cipherListViews$).not.toHaveBeenCalled();
    });
  });

  describe("list folders, collections and organizations", () => {
    it("lists folders by id and name after asking", async () => {
      const result = await run("list", { type: "folders" });

      expect(result).toEqual({
        folders: [
          { id: null, name: "", revisionDate: expect.any(String) },
          { id: folderId, name: "Work", revisionDate: expect.any(String) },
        ],
      });
      expect(approvals).toHaveLength(1);
      expect(approvals[0].summary.title).toBe("agentAccessListFoldersTitle");
    });

    it("lists collections and organizations after asking", async () => {
      expect(await run("list", { type: "collections" })).toEqual({
        collections: [{ id: collectionId, name: "Finance", organizationId: orgId }],
      });
      expect(await run("list", { type: "organizations" })).toEqual({
        organizations: [{ id: orgId, name: "Acme" }],
      });
      expect(approvals.map((approval) => approval.summary.title)).toEqual([
        "agentAccessListCollectionsTitle",
        "agentAccessListOrganizationsTitle",
      ]);
    });

    it.each(["folders", "collections", "organizations"])(
      "says what is shared and what is not when listing %s",
      async (type) => {
        await run("list", { type });

        const kinds = approvals[0].summary.rows.map((row) => row.kind);
        expect(kinds).toEqual(["consequence", "withheld"]);
      },
    );

    it.each(["folders", "collections", "organizations"])(
      "reads no %s when the user denies",
      async (type) => {
        approveError = new AgentOperationDeniedError("denied");

        await expect(run("list", { type })).rejects.toBeInstanceOf(AgentOperationDeniedError);
        expect(folderService.folderViews$).not.toHaveBeenCalled();
        expect(collectionService.decryptedCollections$).not.toHaveBeenCalled();
        expect(organizationService.organizations$).not.toHaveBeenCalled();
      },
    );

    it("cleans names that carry hidden characters", async () => {
      const folder = new FolderView();
      folder.id = folderId;
      folder.name = "Pay‮roll\n";
      folderService.folderViews$.mockReturnValue(of([folder]));

      const result = (await run("list", { type: "folders" })) as { folders: { name: string }[] };

      expect(result.folders[0].name).toBe("Payroll");
    });
  });

  describe("list items", () => {
    const many = (count: number) => {
      ciphers = Array.from({ length: count }, (_, index) => {
        const cipher = new CipherView();
        cipher.id = guid(index + 1);
        cipher.name = `Item ${String(index).padStart(3, "0")}`;
        cipher.type = CipherType.SecureNote;
        return cipher;
      });
    };

    it("asks for approval before decrypting, and describes what is shared", async () => {
      cipherService.getAllDecryptedForIds.mockImplementation(async () => {
        expect(approvals).toHaveLength(1);
        return ciphers;
      });

      await run("list", { type: "items" });

      const [{ summary }] = approvals;
      expect(summary).toMatchObject({ severity: "info", title: "agentAccessListItemsTitle" });
      expect(summary.rows.map((row) => [row.kind, row.label, row.value])).toEqual([
        [undefined, "agentAccessRowItemsFound", String(ciphers.length)],
        ["consequence", "agentAccessRowShares", "agentAccessGetsItemList"],
        ["withheld", "agentAccessRowWithheld", "agentAccessWithholdsItemList"],
      ]);
    });

    it("returns summaries of every type and no secret value", async () => {
      const result = (await run("list", { type: "items" })) as { items: { id: string }[] };

      expect(result.items).toHaveLength(ciphers.length);
      assertSurfacesLeakNothing(surfaces(result));
      expect(Object.keys(result.items[0]).sort()).toEqual(
        [
          "collectionIds",
          "deleted",
          "favorite",
          "folderId",
          "hasTotp",
          "hostnames",
          "id",
          "name",
          "organizationId",
          "reprompt",
          "revisionDate",
          "type",
        ].sort(),
      );
    });

    it("decrypts only the page it returns", async () => {
      many(60);

      const result = (await run("list", { type: "items", offset: 25 })) as {
        items: { id: string }[];
        total: number;
        offset: number;
        hasMore: boolean;
      };

      expect(result).toMatchObject({ total: 60, offset: 25, hasMore: true });
      expect(result.items).toHaveLength(LIST_PAGE_SIZE);
      expect(cipherService.getAllDecryptedForIds).toHaveBeenCalledWith(
        userId,
        ciphers.slice(25, 50).map((cipher) => cipher.id),
      );
    });

    it("reports the last page and an offset past the end", async () => {
      many(30);

      const last = (await run("list", { type: "items", offset: 25 })) as {
        items: unknown[];
        hasMore: boolean;
      };
      const beyond = (await run("list", { type: "items", offset: 99 })) as {
        items: unknown[];
        hasMore: boolean;
      };

      expect([last.items.length, last.hasMore]).toEqual([5, false]);
      expect([beyond.items.length, beyond.hasMore]).toEqual([0, false]);
    });

    it("sorts by name so pages are stable", async () => {
      many(5);
      ciphers.reverse();

      const result = (await run("list", { type: "items" })) as { items: { name: string }[] };

      expect(result.items.map((item) => item.name)).toEqual([
        "Item 000",
        "Item 001",
        "Item 002",
        "Item 003",
        "Item 004",
      ]);
    });

    it("lists the trash only when asked", async () => {
      many(3);
      ciphers[1].deletedDate = new Date();

      const live = (await run("list", { type: "items" })) as { items: { id: string }[] };
      const trash = (await run("list", { type: "items", trash: true })) as {
        items: { id: string; deleted: boolean }[];
      };

      expect(live.items.map((item) => item.id)).toEqual([ciphers[0].id, ciphers[2].id]);
      expect(trash.items).toEqual([expect.objectContaining({ id: ciphers[1].id, deleted: true })]);
      expect(approvals[1].summary.rows.map((row) => row.label)).toContain("agentAccessRowTrash");
    });

    it("filters by the name text, case-insensitively", async () => {
      const result = (await run("list", { type: "items", search: "ITEM LOGIN" })) as {
        items: { id: string }[];
      };

      expect(result.items).toEqual([expect.objectContaining({ id: login().id })]);
    });

    it("filters by folder, collection and organization", async () => {
      many(3);
      ciphers[0].folderId = folderId;
      ciphers[1].collectionIds = [collectionId];
      ciphers[2].organizationId = orgId;

      const ids = async (args: Record<string, unknown>) =>
        ((await run("list", { type: "items", ...args })) as { items: { id: string }[] }).items.map(
          (item) => item.id,
        );

      expect(await ids({ folderid: folderId })).toEqual([ciphers[0].id]);
      expect(await ids({ collectionid: collectionId })).toEqual([ciphers[1].id]);
      expect(await ids({ organizationid: orgId })).toEqual([ciphers[2].id]);
    });

    it("shows the folder, collection and organization by the names the desktop knows", async () => {
      await run("list", {
        type: "items",
        folderid: folderId,
        collectionid: collectionId,
        organizationid: orgId,
      });

      const rows = approvals[0].summary.rows;
      expect(rows.slice(0, 3).map((row) => [row.label, row.value, row.fromAgent])).toEqual([
        ["folder", "Work", false],
        ["collection", "Finance", false],
        ["organization", "Acme", false],
      ]);
    });

    it("labels what the agent wrote as the agent's own", async () => {
      await run("list", { type: "items", search: "bank", url: "example.com" });

      const rows = approvals[0].summary.rows;
      expect(rows.slice(0, 2).map((row) => [row.label, row.value, row.fromAgent])).toEqual([
        ["search", "bank", true],
        ["website", "example.com", true],
      ]);
    });

    it("filters by website through the vault's own matching", async () => {
      const result = (await run("list", { type: "items", url: "example.com" })) as {
        items: { id: string }[];
      };

      expect(cipherService.filterCiphersForUrl).toHaveBeenCalledWith(
        expect.anything(),
        "https://example.com",
      );
      expect(result.items).toEqual([expect.objectContaining({ id: login().id })]);
    });

    it("can be remembered only for the same filters and page", async () => {
      await run("list", { type: "items", search: "a" });
      await run("list", { type: "items", search: "a" });
      await run("list", { type: "items", search: "b" });
      await run("list", { type: "items", search: "a", offset: 25 });

      const scopes = approvals.map((approval) => approval.rememberScope);
      expect(scopes[0]).toBe(scopes[1]);
      expect(scopes[2]).not.toBe(scopes[0]);
      expect(scopes[3]).not.toBe(scopes[0]);
    });

    it("never asks for a master password prompt, because it returns names only", async () => {
      ciphers[0].reprompt = CipherRepromptType.Password;

      await run("list", { type: "items" });

      expect(approvals[0].reprompt).toBeUndefined();
    });

    it("decrypts nothing when the user denies", async () => {
      approveError = new AgentOperationDeniedError();

      await expect(run("list", { type: "items" })).rejects.toBe(approveError);

      expect(cipherService.getAllDecryptedForIds).not.toHaveBeenCalled();
    });

    it("decrypts nothing when the tier went off while the dialog was open", async () => {
      const operation = operations()["list"];
      const turnOff = context({
        approve: async () => {
          tierOff = true;
        },
      });

      await expect(
        operation.execute(operation.validate({ type: "items" }), turnOff),
      ).rejects.toBeInstanceOf(AgentOperationTierOffError);

      expect(cipherService.getAllDecryptedForIds).not.toHaveBeenCalled();
    });

    it("withholds only the item whose name is its own password", async () => {
      many(3);
      ciphers[0].type = CipherType.Login;
      ciphers[0].name = S.password;
      ciphers[0].login = new LoginView();
      ciphers[0].login.password = S.password;

      const result = (await run("list", { type: "items" })) as {
        items: { id: string }[];
        withheld: number;
        total: number;
      };

      expect(result.items.map((item) => item.id)).toEqual([ciphers[1].id, ciphers[2].id]);
      expect(result.withheld).toBe(1);
      expect(result.total).toBe(3);
      assertSurfacesLeakNothing([JSON.stringify(result)]);
    });

    it("does not report withheld items when none tripped", async () => {
      many(2);

      expect(await run("list", { type: "items" })).not.toHaveProperty("withheld");
    });

    it("lists a login whose text field repeats its hostname", async () => {
      many(1);
      const cipher = ciphers[0];
      cipher.type = CipherType.Login;
      cipher.login = new LoginView();
      cipher.login.uris = [Object.assign(new LoginUriView(), { uri: "https://github.com/login" })];
      cipher.login.password = "correct-horse-battery";
      cipher.fields = [
        Object.assign(new FieldView(), {
          name: "Site",
          value: "github.com",
          type: FieldType.Text,
        }),
      ];

      const result = (await run("list", { type: "items" })) as { items: unknown[] };

      expect(result.items).toHaveLength(1);
      expect(result).not.toHaveProperty("withheld");
    });

    it("still withholds an item whose hostname equals a Hidden field value", async () => {
      many(1);
      const cipher = ciphers[0];
      cipher.type = CipherType.Login;
      cipher.login = new LoginView();
      cipher.login.uris = [Object.assign(new LoginUriView(), { uri: "https://github.com/login" })];
      cipher.fields = [
        Object.assign(new FieldView(), {
          name: "Token",
          value: "github.com",
          type: FieldType.Hidden,
        }),
      ];

      const result = (await run("list", { type: "items" })) as { items: unknown[] };

      expect(result.items).toHaveLength(0);
      expect(result).toMatchObject({ withheld: 1 });
    });

    it("refuses without an account", async () => {
      const operation = operations()["list"];

      await expect(
        operation.execute(operation.validate({ type: "items" }), context({ userId: undefined })),
      ).rejects.toBeInstanceOf(AgentOperationRefusedError);
    });
  });

  describe("get an item", () => {
    it("returns the summary, username and custom field names, but no secret value", async () => {
      const result = (await run("get", { object: "item", id: login().id })) as {
        item: Record<string, unknown>;
      };

      expect(result.item).toMatchObject({
        id: login().id,
        username: "jane.doe@example.com",
        hostnames: ["example.com"],
        fieldNames: [
          { name: "api token", type: 1 },
          { name: "pet", type: 0 },
        ],
      });
      assertSurfacesLeakNothing(surfaces(result));
    });

    it.each(allCiphers().map((cipher) => cipher.type))(
      "leaks nothing for an item of type %s, in any request",
      async (type) => {
        const cipher = ciphers.find((candidate) => candidate.type === type)!;
        for (const object of ["item", "username", "uri", "exposed"]) {
          approvals = [];
          const result = await run("get", { object, id: cipher.id });

          assertSurfacesLeakNothing(surfaces(result));
        }
      },
    );

    it("describes the item by the name the desktop looked up, not what the agent typed", async () => {
      await run("get", { object: "item", id: login().id });

      const { summary } = approvals[0];
      expect(summary.title).toBe("agentAccessGetItemTitle");
      expect(summary.rows).toEqual([
        { label: "name", value: "item login", fromAgent: false },
        { label: "type", value: "Login", fromAgent: false },
        { kind: "consequence", label: "agentAccessRowShares", value: "agentAccessGetsItem" },
        { kind: "withheld", label: "agentAccessRowWithheld", value: "agentAccessWithholdsItem" },
      ]);
    });

    it.each(["item", "username", "uri", "exposed"])(
      "refuses a name for get %s without a dialog or touching the vault",
      async (object) => {
        await expect(run("get", { object, id: "item login" })).rejects.toThrow(
          "get needs the item's id; use list to find it",
        );

        expect(approvals).toEqual([]);
        expect(cipherService.cipherListViews$).not.toHaveBeenCalled();
        expect(cipherService.getAllDecryptedForIds).not.toHaveBeenCalled();
      },
    );

    it("answers not found for an id that matches nothing", async () => {
      await expect(run("get", { object: "item", id: guid(99) })).rejects.toBeInstanceOf(
        AgentOperationNotFoundError,
      );

      expect(approvals).toEqual([]);
    });

    it("asks for the master password after the dialog when the item requires it", async () => {
      login().reprompt = CipherRepromptType.Password;

      await run("get", { object: "item", id: login().id });

      expect(approvals[0].reprompt).toBe(login());
      expect(approvals[0].summary.reprompts).toBe(true);
    });

    it("asks for no master password for an ordinary item", async () => {
      await run("get", { object: "item", id: login().id });

      expect(approvals[0].reprompt).toBeUndefined();
      expect(approvals[0].summary.reprompts).toBe(false);
    });

    it("scopes a remembered approval to the item and what is asked of it", async () => {
      await run("get", { object: "item", id: login().id });
      await run("get", { object: "username", id: login().id });
      await run("get", { object: "item", id: ciphers[1].id });

      const scopes = approvals.map((approval) => approval.rememberScope);
      expect(new Set(scopes).size).toBe(3);
      expect(scopes[0]).toContain(login().id);
    });

    it("decrypts nothing when the user denies", async () => {
      approveError = new AgentOperationDeniedError();

      await expect(run("get", { object: "item", id: login().id })).rejects.toBe(approveError);
    });

    it("fails closed when the name is the item's own password", async () => {
      login().name = S.password;

      await expect(run("get", { object: "item", id: login().id })).rejects.toBeInstanceOf(
        AgentSecretLeakError,
      );
    });

    it("returns an item whose text field holds its hostname", async () => {
      login().login.uris = [Object.assign(new LoginUriView(), { uri: "https://github.com/login" })];
      login().fields = [
        Object.assign(new FieldView(), { name: "Site", value: "github.com", type: FieldType.Text }),
      ];

      expect(await run("get", { object: "item", id: login().id })).toHaveProperty("item");
    });

    it("fails closed when a custom field name is a secret of the same item", async () => {
      login().fields[0].name = S.password;

      await expect(run("get", { object: "item", id: login().id })).rejects.toBeInstanceOf(
        AgentSecretLeakError,
      );
    });
  });

  describe("get a username or website", () => {
    it("returns the username of a login", async () => {
      expect(await run("get", { object: "username", id: login().id })).toEqual({
        username: "jane.doe@example.com",
      });
      expect(approvals[0].summary).toMatchObject({
        title: "agentAccessGetUsernameTitle",
        rows: expect.arrayContaining([
          expect.objectContaining({ kind: "consequence", value: "agentAccessGetsUsername" }),
          expect.objectContaining({ kind: "withheld", value: "agentAccessWithholdsUsername" }),
        ]),
      });
    });

    it("returns no username for an item that has none", async () => {
      expect(await run("get", { object: "username", id: ciphers[1].id })).toEqual({
        username: null,
      });
    });

    it("returns the website hostnames, not the saved addresses", async () => {
      const result = await run("get", { object: "uri", id: login().id });

      expect(result).toEqual({ hostnames: ["example.com"] });
      expect(JSON.stringify(result)).not.toContain("token=abc");
    });
  });

  describe("get exposed", () => {
    it("returns how many breaches hold the password and never the password", async () => {
      const result = await run("get", { object: "exposed", id: login().id });

      expect(result).toEqual({ checked: true, exposedCount: 3 });
      expect(auditService.passwordLeakedStrict).toHaveBeenCalledWith(S.password);
      assertSurfacesLeakNothing(surfaces(result));
    });

    it("names the breach service and says what is not sent, in the dialog", async () => {
      await run("get", { object: "exposed", id: login().id });

      expect(approvals[0].summary.title).toBe("agentAccessGetExposedTitle");
      const values = approvals[0].summary.rows.map((row) => row.value);
      expect(values).toContain("haveibeenpwned.com");
      expect(values).toContain("agentAccessWithholdsExposed");
    });

    it("contacts nothing when the user denies", async () => {
      approveError = new AgentOperationDeniedError();

      await expect(run("get", { object: "exposed", id: login().id })).rejects.toBe(approveError);

      expect(auditService.passwordLeakedStrict).not.toHaveBeenCalled();
    });

    it("checks nothing for an item without a password", async () => {
      login().login.password = "";

      expect(await run("get", { object: "exposed", id: login().id })).toEqual({ checked: false });
      expect(auditService.passwordLeakedStrict).not.toHaveBeenCalled();
    });

    it("checks nothing for an item that is not a login", async () => {
      expect(await run("get", { object: "exposed", id: ciphers[1].id })).toEqual({
        checked: false,
      });
    });

    it("refuses before asking when the user may not view the password", async () => {
      login().viewPassword = false;

      await expect(run("get", { object: "exposed", id: login().id })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );

      expect(approvals).toEqual([]);
      expect(auditService.passwordLeakedStrict).not.toHaveBeenCalled();
    });

    it("lets a network failure end the request as an error", async () => {
      auditService.passwordLeakedStrict.mockRejectedValue(new Error("offline"));

      await expect(run("get", { object: "exposed", id: login().id })).rejects.toThrow("offline");
    });
  });

  describe("get a folder, collection, organization or the fingerprint", () => {
    it("gets each by id after asking, and names it in the dialog", async () => {
      expect(await run("get", { object: "folder", id: folderId })).toEqual({
        folder: { id: folderId, name: "Work", revisionDate: expect.any(String) },
      });
      expect(await run("get", { object: "collection", id: collectionId })).toEqual({
        collection: { id: collectionId, name: "Finance" },
      });
      expect(await run("get", { object: "organization", id: orgId })).toEqual({
        organization: { id: orgId, name: "Acme" },
      });
      expect(approvals.map((approval) => approval.summary.title)).toEqual([
        "agentAccessGetFolderTitle",
        "agentAccessGetCollectionTitle",
        "agentAccessGetOrganizationTitle",
      ]);
      expect(approvals.map((approval) => approval.summary.rows[0].value)).toEqual([
        "Work",
        "Finance",
        "Acme",
      ]);
    });

    it.each([
      ["folder", folderId],
      ["collection", collectionId],
      ["organization", orgId],
    ])("returns no %s when the user denies", async (object, id) => {
      approveError = new AgentOperationDeniedError("denied");

      await expect(run("get", { object, id })).rejects.toBeInstanceOf(AgentOperationDeniedError);
    });

    it.each(["folder", "collection", "organization"])(
      "answers not found for an unknown %s",
      async (object) => {
        await expect(run("get", { object, id: guid(99) })).rejects.toBeInstanceOf(
          AgentOperationNotFoundError,
        );
      },
    );

    it("returns the fingerprint phrase of the account after asking", async () => {
      expect(await run("get", { object: "fingerprint", id: "me" })).toEqual({
        fingerprint: "alpha-bravo-charlie",
      });
      expect(approvals).toHaveLength(1);
      expect(approvals[0].summary.title).toBe("agentAccessGetFingerprintTitle");
    });

    it("computes no fingerprint phrase when the user denies", async () => {
      approveError = new AgentOperationDeniedError("denied");

      await expect(run("get", { object: "fingerprint", id: "me" })).rejects.toBeInstanceOf(
        AgentOperationDeniedError,
      );
      expect(fingerprintPhraseService.phrase).not.toHaveBeenCalled();
    });

    it("answers not found when the account has no public key", async () => {
      fingerprintPhraseService.phrase.mockResolvedValue(undefined);

      await expect(run("get", { object: "fingerprint", id: "me" })).rejects.toBeInstanceOf(
        AgentOperationNotFoundError,
      );
    });
  });
});
