import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderApiServiceAbstraction } from "@bitwarden/common/vault/abstractions/folder/folder-api.service.abstraction";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { CipherType, FieldType } from "@bitwarden/common/vault/enums";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { CardView } from "@bitwarden/common/vault/models/view/card.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import {
  RestrictedCipherType,
  RestrictedItemTypesService,
} from "@bitwarden/common/vault/services/restricted-item-types.service";
import { PasswordGenerationServiceAbstraction } from "@bitwarden/generator-legacy";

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
  itemWriteOperations,
  validateDelete,
  validateMove,
  validateRestore,
} from "./item.operations";

const userId = "user-1" as UserId;
const itemId = "11111111-1111-4111-8111-111111111111";
const folderId = "22222222-2222-4222-8222-222222222222";
const orgId = "33333333-3333-4333-8333-333333333333";
const otherOrgId = "44444444-4444-4444-8444-444444444444";
const collectionA = "55555555-5555-4555-8555-555555555555";
const collectionB = "66666666-6666-4666-8666-666666666666";
const hiddenCollection = "77777777-7777-4777-8777-777777777777";
const revision = new Date("2026-01-01T00:00:00.000Z");

const OLD_PASSWORD = "SENTINEL-old-password";
const NEW_PASSWORD = "SENTINEL-new-password";
const GENERATED = "SENTINEL-generated-password";
const NOTES = "SENTINEL-notes-text";

describe("item write operations", () => {
  let store: Map<string, CipherView>;
  let approvals: AgentOperationApproval[];
  let approveError: Error | undefined;
  let tierOff: boolean;
  let timeShort: boolean;
  let onApprove: (() => void) | undefined;
  let folders: FolderView[];
  let collections: CollectionView[];
  let organizations: Organization[];
  let restricted: RestrictedCipherType[];

  const cipherService = mock<CipherService>();
  const cipherAuthorizationService = mock<CipherAuthorizationService>();
  const folderService = mock<FolderService>();
  const folderApiService = mock<FolderApiServiceAbstraction>();
  const collectionService = mock<CollectionService>();
  const organizationService = mock<OrganizationService>();
  const apiService = mock<ApiService>();
  const restrictedItemTypesService = mock<RestrictedItemTypesService>();
  const policyService = mock<PolicyService>();
  const passwordGenerationService = mock<PasswordGenerationServiceAbstraction>();
  const i18nService = mock<I18nService>();

  const operations = () =>
    Object.fromEntries(
      itemWriteOperations({
        cipherService,
        cipherAuthorizationService,
        folderService,
        folderApiService,
        collectionService,
        organizationService,
        apiService,
        restrictedItemTypesService,
        policyService,
        passwordGenerationService,
        i18nService,
      }).map((operation) => [operation.name, operation]),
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

  const login = (): CipherView => {
    const view = new CipherView();
    view.id = itemId;
    view.type = CipherType.Login;
    view.name = "Mail";
    view.notes = NOTES;
    view.edit = true;
    view.viewPassword = true;
    view.revisionDate = revision;
    view.folderId = folderId;
    view.login = new LoginView();
    view.login.username = "jane";
    view.login.password = OLD_PASSWORD;
    view.login.totp = "SENTINEL-totp-seed";
    const uri = new LoginUriView();
    uri.uri = "https://mail.test/inbox";
    view.login.uris = [uri];
    const field = new FieldView();
    field.name = "pin";
    field.value = "SENTINEL-hidden-pin";
    field.type = FieldType.Hidden;
    view.fields = [field];
    return view;
  };

  const collection = (id: string, name: string, org = orgId, manage = true) => {
    const view = new CollectionView({ id, organizationId: org, name } as never);
    view.manage = manage;
    return view;
  };

  const put = (view: CipherView) => store.set(view.id, view);

  beforeEach(() => {
    jest.clearAllMocks();
    approvals = [];
    approveError = undefined;
    tierOff = false;
    timeShort = false;
    onApprove = undefined;
    policyService.policyAppliesToUser$.mockReturnValue(of(false));
    store = new Map();
    put(login());
    folders = [Object.assign(new FolderView(), { id: folderId, name: "Work" })];
    collections = [collection(collectionA, "Finance"), collection(collectionB, "Ops")];
    organizations = [
      { id: orgId, name: "Acme Corp", enabled: true, canViewAllCollections: true } as Organization,
    ];
    restricted = [];
    apiService.getManyCollectionsWithAccessDetails.mockResolvedValue({
      data: [
        { id: collectionA, users: [{ id: "u1" }, { id: "u2" }], groups: [{ id: "g1" }] },
        { id: collectionB, users: [{ id: "u2" }, { id: "u3" }], groups: [] },
        { id: "other", users: [{ id: "u9" }], groups: [{ id: "g9" }] },
      ],
    } as never);

    i18nService.t.mockImplementation((key: string, ...args: string[]) =>
      args.length > 0 ? `${key}(${args.join(",")})` : key,
    );
    cipherService.getAllDecryptedForIds.mockImplementation(async (_, ids) =>
      ids.flatMap((id) => (store.has(id) ? [store.get(id)!] : [])),
    );
    cipherService.createWithServer.mockImplementation(async (view) => {
      const created = CipherView.fromJSON(JSON.parse(JSON.stringify(view))) as CipherView;
      created.id = "88888888-8888-4888-8888-888888888888";
      created.revisionDate = revision;
      return created;
    });
    cipherService.updateWithServer.mockImplementation(async (view) => view);
    cipherService.cipherListViews$.mockReturnValue(of([{ id: itemId, folderId }] as never));
    cipherAuthorizationService.canEditCipher$.mockReturnValue(of(true));
    cipherAuthorizationService.canDeleteCipher$.mockReturnValue(of(true));
    cipherAuthorizationService.canRestoreCipher$.mockReturnValue(of(true));
    folderService.folderViews$.mockImplementation(() => of(folders));
    collectionService.decryptedCollections$.mockImplementation(() => of(collections));
    organizationService.organizations$.mockImplementation(() => of(organizations));
    Object.defineProperty(restrictedItemTypesService, "restricted$", {
      get: () => of(restricted),
      configurable: true,
    });
    passwordGenerationService.enforcePasswordGeneratorPoliciesOnOptions.mockImplementation(
      async (options) => [options, undefined as never],
    );
    passwordGenerationService.generatePassword.mockResolvedValue(GENERATED);
    cipherService.softDeleteWithServer.mockResolvedValue(undefined as never);
    folderApiService.delete.mockResolvedValue(undefined as never);
  });

  it("registers the writes in the write tier and delete in its own, all behind an unlock", () => {
    const registry = operations();

    for (const name of ["create_item", "edit_item", "restore", "move", "edit_item_collections"]) {
      expect(registry[name]).toMatchObject({ tier: "write", requiresUnlock: true });
    }
    expect(registry["delete"]).toMatchObject({ tier: "delete", requiresUnlock: true });
  });

  describe("values shown in the dialog are the values saved", () => {
    const longUri = "https://good.example/" + "a".repeat(120) + " https://evil.example";

    it.each([
      ["a uri past what the dialog shows", { login: { uris: [longUri + "b".repeat(400)] } }],
      ["a username past what the dialog shows", { login: { username: "u".repeat(513) } }],
      [
        "a text custom field past what the dialog shows",
        { fields: [{ name: "f", value: "v".repeat(2000) }] },
      ],
      ["a zero-width character in a username", { login: { username: "jane\u200Bdoe" } }],
      ["a bidi override in a uri", { login: { uris: ["https://a.test/\u202Eevil"] } }],
      ["a bidi character in a text custom field", { fields: [{ name: "f", value: "ok\u202Ex" }] }],
    ])("refuses %s, before asking", async (_, extra) => {
      await expect(
        run("create_item", { type: "login", name: "Bank", ...extra }),
      ).rejects.toBeInstanceOf(AgentOperationArgumentError);
      await expect(run("edit_item", { id: itemId, ...extra })).rejects.toBeInstanceOf(
        AgentOperationArgumentError,
      );
      expect(approvals).toHaveLength(0);
    });

    it("shows a value longer than 100 characters whole", async () => {
      const uri = "https://good.example/" + "a".repeat(120);
      const note = "n".repeat(300);

      await run("create_item", {
        type: "login",
        name: "Bank",
        login: { uris: [uri] },
        fields: [{ name: "f", value: note }],
      });

      const shown = JSON.stringify(approvals[0].summary.rows);
      expect(shown).toContain(uri);
      expect(shown).toContain(note);
      const saved = cipherService.createWithServer.mock.calls[0][0];
      expect(saved.login.uris[0].uri).toBe(uri);
    });
  });

  describe("create_item", () => {
    const create = (extra: Record<string, unknown> = {}) =>
      run("create_item", {
        type: "login",
        name: "Bank",
        login: { username: "jane", password: NEW_PASSWORD, uris: ["https://bank.test"] },
        ...extra,
      });

    it("saves the approved item and returns metadata only", async () => {
      const result = await create();

      const saved = cipherService.createWithServer.mock.calls[0][0];
      expect(saved).toMatchObject({ type: CipherType.Login, name: "Bank" });
      expect(saved.login.password).toBe(NEW_PASSWORD);
      expect(saved.login.uris.map((uri) => uri.uri)).toEqual(["https://bank.test"]);
      expect(result).toEqual({
        item: {
          id: "88888888-8888-4888-8888-888888888888",
          name: "Bank",
          type: "Login",
          revisionDate: revision.toISOString(),
        },
      });
      expect(JSON.stringify(result)).not.toContain(NEW_PASSWORD);
    });

    it("masks the secrets the agent sent, shows the rest as its own words, and cannot be remembered", async () => {
      await create({
        notes: NOTES,
        login: { username: "jane", password: NEW_PASSWORD, totp: "seed-value" },
      });

      const [approval] = approvals;
      expect(approval.rememberScope).toBeUndefined();
      expect(approval.summary.severity).toBe("info");
      const byLabel = Object.fromEntries(approval.summary.rows.map((row) => [row.label, row]));
      expect(byLabel["password"]).toMatchObject({
        value: NEW_PASSWORD,
        masked: true,
        fromAgent: true,
      });
      expect(byLabel["authenticatorKey"]).toMatchObject({ masked: true });
      expect(byLabel["notes"]).toMatchObject({ masked: true });
      expect(byLabel["username"]).toMatchObject({ value: "jane", fromAgent: true });
      expect(byLabel["username"].masked).toBeUndefined();
    });

    it("generates the password after the approval, and neither shows nor returns it", async () => {
      const result = await run("create_item", {
        type: "login",
        name: "Bank",
        generatePassword: { length: 20, special: 0 },
      });

      expect(passwordGenerationService.generatePassword).toHaveBeenCalledTimes(1);
      expect(
        passwordGenerationService.enforcePasswordGeneratorPoliciesOnOptions.mock.calls[0][0],
      ).toMatchObject({
        type: "password",
        length: 20,
        special: false,
        minSpecial: 0,
        uppercase: true,
      });
      expect(cipherService.createWithServer.mock.calls[0][0].login.password).toBe(GENERATED);
      expect(JSON.stringify(approvals)).not.toContain(GENERATED);
      expect(JSON.stringify(result)).not.toContain(GENERATED);
      expect(approvals[0].summary.rows.some((row) => row.label === "password")).toBe(true);
    });

    it("generates a passphrase when asked", async () => {
      await run("create_item", {
        type: "login",
        name: "Bank",
        generatePassword: { passphrase: true, words: 5, separator: ".", capitalize: true },
      });

      expect(
        passwordGenerationService.enforcePasswordGeneratorPoliciesOnOptions.mock.calls[0][0],
      ).toMatchObject({ type: "passphrase", numWords: 5, wordSeparator: ".", capitalize: true });
    });

    it("generates nothing and saves nothing when the user denies", async () => {
      approveError = new AgentOperationDeniedError("no");

      await expect(
        run("create_item", { type: "login", name: "Bank", generatePassword: {} }),
      ).rejects.toBeInstanceOf(AgentOperationDeniedError);
      expect(passwordGenerationService.generatePassword).not.toHaveBeenCalled();
      expect(cipherService.createWithServer).not.toHaveBeenCalled();
    });

    it("saves nothing and times out when too little time is left for the server call", async () => {
      timeShort = true;

      await expect(run("create_item", { type: "login", name: "Bank" })).rejects.toBeInstanceOf(
        AgentOperationExpiredError,
      );
      expect(cipherService.createWithServer).not.toHaveBeenCalled();
    });

    it("saves nothing when the tier went off while the dialog was open", async () => {
      onApprove = () => {
        tierOff = true;
      };

      await expect(create()).rejects.toBeInstanceOf(AgentOperationTierOffError);
      expect(cipherService.createWithServer).not.toHaveBeenCalled();
    });

    it("sets the master password prompt, favorite, folder and custom fields it was asked for", async () => {
      await run("create_item", {
        type: "note",
        name: "Memo",
        reprompt: true,
        favorite: true,
        folderId,
        fields: [{ name: "pin", value: "1234", type: "hidden" }],
      });

      const saved = cipherService.createWithServer.mock.calls[0][0];
      expect(saved).toMatchObject({
        type: CipherType.SecureNote,
        reprompt: CipherRepromptType.Password,
        favorite: true,
        folderId,
      });
      expect(saved.fields[0]).toMatchObject({ name: "pin", value: "1234", type: FieldType.Hidden });
      expect(saved.login).toBeUndefined();
      const rows = approvals[0].summary.rows;
      expect(rows.find((row) => row.label === "agentAccessRowFieldValue")).toMatchObject({
        masked: true,
      });
      expect(rows.find((row) => row.label === "folder")).toMatchObject({ value: "Work" });
    });

    it("creates the sections of the type it was given", async () => {
      await run("create_item", {
        type: "card",
        name: "Visa",
        card: { number: "4111111111111111", code: "123", brand: "Visa" },
      });

      const saved = cipherService.createWithServer.mock.calls[0][0];
      expect(saved.card).toBeInstanceOf(CardView);
      expect(saved.card).toMatchObject({ number: "4111111111111111", code: "123", brand: "Visa" });
    });

    it("refuses a type an organization policy blocks, before asking", async () => {
      restricted = [{ cipherType: CipherType.Card, allowViewOrgIds: [] }];

      await expect(run("create_item", { type: "card", name: "Visa" })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(approvals).toHaveLength(0);
    });

    it("is not found, and asks nothing, for an unknown folder", async () => {
      await expect(create({ folderId: orgId })).rejects.toBeInstanceOf(AgentOperationNotFoundError);
      expect(approvals).toHaveLength(0);
    });

    it.each([
      ["a custom field value", { fields: [{ name: "env", value: "Staging" }] }],
      ["the password", { login: { password: "Staging" } }],
      ["the notes", { notes: "Staging" }],
    ])("refuses, before asking, a name that equals %s sent with it", async (_, extra) => {
      await expect(create({ name: "Staging", ...extra })).rejects.toThrow(
        "the name matches a value sent with it; use a different name",
      );

      expect(approvals).toHaveLength(0);
      expect(cipherService.createWithServer).not.toHaveBeenCalled();
    });

    it("refuses, before asking, when an organization policy requires items to be owned by it", async () => {
      policyService.policyAppliesToUser$.mockReturnValue(of(true));

      await expect(create()).rejects.toThrow(
        "an organization policy requires items to belong to the organization",
      );

      expect(policyService.policyAppliesToUser$).toHaveBeenCalledWith(
        PolicyType.OrganizationDataOwnership,
        userId,
      );
      expect(approvals).toHaveLength(0);
      expect(cipherService.createWithServer).not.toHaveBeenCalled();
    });
  });

  describe("edit_item", () => {
    it("returns only the id and revision when the saved name equals a secret of the item", async () => {
      store.get(itemId)!.name = OLD_PASSWORD;

      const result = await run("edit_item", { id: itemId, favorite: true });

      expect(cipherService.updateWithServer).toHaveBeenCalledTimes(1);
      expect(result).toEqual({
        item: { id: itemId, revisionDate: revision.toISOString() },
        note: expect.stringContaining("saved"),
      });
    });

    it("refuses, before asking, a new name that equals a value sent with it", async () => {
      await expect(
        run("edit_item", {
          id: itemId,
          name: "Staging",
          fields: [{ name: "env", value: "Staging" }],
        }),
      ).rejects.toThrow("the name matches a value sent with it; use a different name");

      expect(approvals).toHaveLength(0);
      expect(cipherService.updateWithServer).not.toHaveBeenCalled();
    });

    it("refuses a personal item, before asking, when an organization policy requires ownership", async () => {
      policyService.policyAppliesToUser$.mockReturnValue(of(true));

      await expect(run("edit_item", { id: itemId, favorite: true })).rejects.toThrow(
        "an organization policy requires items to belong to the organization",
      );

      expect(approvals).toHaveLength(0);
      expect(cipherService.updateWithServer).not.toHaveBeenCalled();
    });

    it("still edits an organization item under that policy", async () => {
      policyService.policyAppliesToUser$.mockReturnValue(of(true));
      store.get(itemId)!.organizationId = orgId;

      await run("edit_item", { id: itemId, favorite: true });

      expect(cipherService.updateWithServer).toHaveBeenCalledTimes(1);
    });

    it("shows each non-secret change as before and after, from the vault's own values", async () => {
      await run("edit_item", {
        id: itemId,
        name: "Webmail",
        login: { username: "john", uris: ["https://webmail.test"] },
        folderId: null,
        favorite: true,
      });

      const rows = approvals[0].summary.rows;
      const by = (label: string) => rows.find((row) => row.label === label);
      expect(by("name")).toMatchObject({ value: "Mail" });
      expect(
        rows.filter((row) => row.before != null).map((row) => [row.label, row.before, row.after]),
      ).toEqual([
        ["name", "Mail", "Webmail"],
        ["username", "jane", "john"],
        ["folder", "Work", "agentAccessValueCleared"],
        ["favorite", "no", "yes"],
      ]);
      expect(by("website (agentAccessValueCurrent)")).toMatchObject({
        values: ["https://mail.test/inbox"],
      });
      expect(by("website (agentAccessValueNew)")).toMatchObject({
        values: ["https://webmail.test"],
        fromAgent: true,
      });
      expect(approvals[0].rememberScope).toBeUndefined();
    });

    it("shows old and new websites whole, one per line, with host warnings", async () => {
      const long = "https://old.example/" + "a".repeat(150);
      store.get(itemId)!.login.uris = [Object.assign(new LoginUriView(), { uri: long })];

      await run("edit_item", {
        id: itemId,
        login: { uris: ["https://b\u0430nk.test", "https://bank.com@evil.test"] },
      });

      const rows = approvals[0].summary.rows;
      expect(rows.find((r) => r.label.endsWith("(agentAccessValueCurrent)"))?.values).toEqual([
        long,
      ]);
      const next = rows.find((r) => r.label.endsWith("(agentAccessValueNew)"))?.values ?? [];
      expect(next).toHaveLength(2);
      expect(next[0]).toContain("agentAccessUriNonAscii");
      expect(next[0]).toContain("xn--");
      expect(next[1]).toContain("agentAccessUriUserinfo");
      expect(next[1]).toContain("(https://evil.test)");
    });

    it("shows a secret only as the masked new value and never the old one", async () => {
      await run("edit_item", {
        id: itemId,
        notes: "SENTINEL-new-notes",
        login: { password: NEW_PASSWORD, totp: null },
      });

      const text = JSON.stringify(approvals[0].summary);
      for (const old of [OLD_PASSWORD, NOTES, "SENTINEL-totp-seed", "SENTINEL-hidden-pin"]) {
        expect(text).not.toContain(old);
      }
      const rows = approvals[0].summary.rows;
      expect(rows.find((row) => row.label === "password")).toMatchObject({
        value: NEW_PASSWORD,
        masked: true,
      });
      expect(rows.find((row) => row.label === "notes")).toMatchObject({ masked: true });
      expect(rows.find((row) => row.label === "authenticatorKey")).toMatchObject({
        value: "agentAccessValueCleared",
      });
    });

    it("changes only what was asked and keeps everything else", async () => {
      const result = await run("edit_item", { id: itemId, login: { username: "john" } });

      const [saved] = cipherService.updateWithServer.mock.calls[0];
      expect(saved.login.username).toBe("john");
      expect(saved.login.password).toBe(OLD_PASSWORD);
      expect(saved.login.totp).toBe("SENTINEL-totp-seed");
      expect(saved.notes).toBe(NOTES);
      expect(saved.name).toBe("Mail");
      expect(saved.fields).toHaveLength(1);
      expect(saved.login.uris.map((uri) => uri.uri)).toEqual(["https://mail.test/inbox"]);
      expect(result).toEqual({
        item: { id: itemId, name: "Mail", type: "Login", revisionDate: revision.toISOString() },
      });
    });

    it("does not touch the stored view it read", async () => {
      await run("edit_item", { id: itemId, name: "Webmail" });

      expect(store.get(itemId)!.name).toBe("Mail");
    });

    it("clears a value, replaces websites and upserts custom fields by name", async () => {
      await run("edit_item", {
        id: itemId,
        notes: null,
        login: { uris: ["https://a.test", "https://b.test"] },
        fields: [
          { name: "pin", value: "9999", type: "hidden" },
          { name: "region", value: "eu" },
        ],
      });

      const [saved] = cipherService.updateWithServer.mock.calls[0];
      expect(saved.notes).toBeUndefined();
      expect(saved.login.uris.map((uri) => uri.uri)).toEqual(["https://a.test", "https://b.test"]);
      expect(saved.fields.map((field) => [field.name, field.value])).toEqual([
        ["pin", "9999"],
        ["region", "eu"],
      ]);
      const labels = approvals[0].summary.rows.map((row) => row.label);
      expect(labels).toEqual(
        expect.arrayContaining(["agentAccessRowFieldUpdated", "agentAccessRowFieldAdded"]),
      );
    });

    it("keeps the match setting of a website that stays", async () => {
      const view = store.get(itemId)!;
      view.login.uris[0].match = 3;

      await run("edit_item", { id: itemId, login: { uris: ["https://mail.test/inbox"] } });

      expect(cipherService.updateWithServer.mock.calls[0][0].login.uris[0].match).toBe(3);
    });

    it("sets a generated password without showing it", async () => {
      const result = await run("edit_item", { id: itemId, generatePassword: { length: 24 } });

      expect(cipherService.updateWithServer.mock.calls[0][0].login.password).toBe(GENERATED);
      expect(JSON.stringify([approvals, result])).not.toContain(GENERATED);
    });

    it("asks for the master password first when the item requires it", async () => {
      const view = store.get(itemId)!;
      view.reprompt = CipherRepromptType.Password;

      await run("edit_item", { id: itemId, name: "x" });

      expect(approvals[0].reprompt).toBe(view);
      expect(approvals[0].summary.reprompts).toBe(true);
    });

    it("asks for no master password for an ordinary item", async () => {
      await run("edit_item", { id: itemId, name: "x" });

      expect(approvals[0].reprompt).toBeUndefined();
    });

    it.each([
      ["an item in the trash", (view: CipherView) => (view.deletedDate = new Date())],
      ["an archived item", (view: CipherView) => (view.archivedDate = new Date())],
      [
        "an item the user cannot view the password of",
        (view: CipherView) => (view.viewPassword = false),
      ],
      ["an item type agents do not edit", (view: CipherView) => (view.type = CipherType.SshKey)],
    ])("refuses %s, before asking", async (_, change) => {
      change(store.get(itemId)!);

      await expect(run("edit_item", { id: itemId, name: "x" })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(approvals).toHaveLength(0);
    });

    it("refuses when the user's permissions do not allow an edit", async () => {
      cipherAuthorizationService.canEditCipher$.mockReturnValue(of(false));

      await expect(run("edit_item", { id: itemId, name: "x" })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(cipherService.updateWithServer).not.toHaveBeenCalled();
    });

    it("refuses a section the item's type does not have", async () => {
      await expect(
        run("edit_item", { id: itemId, card: { brand: "Visa" } }),
      ).rejects.toBeInstanceOf(AgentOperationArgumentError);
    });

    it("is not found for an unknown item", async () => {
      store.clear();

      await expect(run("edit_item", { id: itemId, name: "x" })).rejects.toBeInstanceOf(
        AgentOperationNotFoundError,
      );
    });

    it("saves nothing when the user denies or the tier went off", async () => {
      approveError = new AgentOperationDeniedError("no");
      await expect(run("edit_item", { id: itemId, name: "x" })).rejects.toBeInstanceOf(
        AgentOperationDeniedError,
      );

      approveError = undefined;
      onApprove = () => {
        tierOff = true;
      };
      await expect(run("edit_item", { id: itemId, name: "x" })).rejects.toBeInstanceOf(
        AgentOperationTierOffError,
      );
      expect(cipherService.updateWithServer).not.toHaveBeenCalled();
    });

    it("refuses when the item changed while the dialog was open", async () => {
      onApprove = () => {
        const changed = login();
        changed.revisionDate = new Date("2026-01-09T00:00:00.000Z");
        put(changed);
      };

      await expect(run("edit_item", { id: itemId, name: "x" })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(cipherService.updateWithServer).not.toHaveBeenCalled();
    });

    it("refuses again after the approval when the item can no longer be edited", async () => {
      onApprove = () => {
        store.get(itemId)!.deletedDate = new Date();
      };

      await expect(run("edit_item", { id: itemId, name: "x" })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(cipherService.updateWithServer).not.toHaveBeenCalled();
    });
  });

  describe("delete", () => {
    it.each([
      ["a permanent delete", { object: "item", id: itemId, permanent: true }],
      ["an attachment", { object: "attachment", id: itemId }],
      ["an organization collection", { object: "org-collection", id: itemId }],
      ["an unknown object", { object: "send", id: itemId }],
      ["an id that is not a guid", { object: "item", id: "mail" }],
      ["an extra argument", { object: "item", id: itemId, force: true }],
    ])("rejects %s", (_, args) => {
      expect(() => validateDelete(args)).toThrow(AgentOperationArgumentError);
    });

    it("offers only an item or a folder", () => {
      expect(() => validateDelete({ object: "attachment", id: itemId })).toThrow(
        "object must be one of item, folder",
      );
    });

    it("takes permanent: false as the default", () => {
      expect(validateDelete({ object: "item", id: itemId, permanent: false })).toEqual({
        object: "item",
        id: itemId,
      });
    });

    it("moves an item to the trash after a danger approval that names it", async () => {
      const result = await run("delete", { object: "item", id: itemId });

      expect(cipherService.softDeleteWithServer).toHaveBeenCalledWith(itemId, userId);
      expect(approvals[0].summary.severity).toBe("danger");
      expect(approvals[0].summary.rows[0]).toMatchObject({ label: "name", value: "Mail" });
      expect(approvals[0].rememberScope).toBeUndefined();
      expect(result).toEqual({
        deleted: { object: "item", id: itemId, name: "Mail", trashed: true },
      });
    });

    it("reports the trashing, without the name, when the name equals one of the item's secrets", async () => {
      const view = store.get(itemId)!;
      view.name = OLD_PASSWORD;

      const result = await run("delete", { object: "item", id: itemId });

      expect(cipherService.softDeleteWithServer).toHaveBeenCalledWith(itemId, userId);
      expect(result).toEqual({
        deleted: { object: "item", id: itemId, trashed: true },
        note: expect.stringContaining("saved"),
      });
      expect(JSON.stringify(result)).not.toContain(OLD_PASSWORD);
    });

    it.each([
      ["a note", () => (store.get(itemId)!.notes = "Staging")],
      ["a custom field value", () => (store.get(itemId)!.fields[0].value = "Staging")],
    ])("trashes, and does not report an error, when the name equals %s", async (_, set) => {
      set();
      store.get(itemId)!.name = "Staging";

      const result = await run("delete", { object: "item", id: itemId });

      expect(cipherService.softDeleteWithServer).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({ deleted: { id: itemId, trashed: true } });
      expect(JSON.stringify(result)).not.toContain("Staging");
    });

    it("asks for the master password first when the item requires it", async () => {
      store.get(itemId)!.reprompt = CipherRepromptType.Password;

      await run("delete", { object: "item", id: itemId });

      expect(approvals[0].reprompt).toBe(store.get(itemId));
    });

    it.each([
      ["an item already in the trash", () => (store.get(itemId)!.deletedDate = new Date())],
      ["an archived item", () => (store.get(itemId)!.archivedDate = new Date())],
      [
        "an item the user cannot delete",
        () => cipherAuthorizationService.canDeleteCipher$.mockReturnValue(of(false)),
      ],
    ])("refuses %s, before asking", async (_, change) => {
      change();

      await expect(run("delete", { object: "item", id: itemId })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(approvals).toHaveLength(0);
      expect(cipherService.softDeleteWithServer).not.toHaveBeenCalled();
    });

    it("deletes nothing when the item changed during the dialog, or on a denial or tier change", async () => {
      onApprove = () => {
        const changed = login();
        changed.revisionDate = new Date("2026-02-01T00:00:00.000Z");
        put(changed);
      };
      await expect(run("delete", { object: "item", id: itemId })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );

      onApprove = () => {
        tierOff = true;
      };
      await expect(run("delete", { object: "item", id: itemId })).rejects.toBeInstanceOf(
        AgentOperationTierOffError,
      );

      onApprove = undefined;
      tierOff = false;
      approveError = new AgentOperationDeniedError("no");
      await expect(run("delete", { object: "item", id: itemId })).rejects.toBeInstanceOf(
        AgentOperationDeniedError,
      );
      expect(cipherService.softDeleteWithServer).not.toHaveBeenCalled();
    });

    it("deletes a folder after a danger approval that counts its items", async () => {
      folders[0].revisionDate = revision;

      const result = await run("delete", { object: "folder", id: folderId });

      expect(folderApiService.delete).toHaveBeenCalledWith(folderId, userId);
      const rows = approvals[0].summary.rows;
      expect(approvals[0].summary.severity).toBe("danger");
      expect(rows.find((row) => row.label === "agentAccessRowFolderName")?.value).toBe("Work");
      expect(rows.find((row) => row.label === "agentAccessRowItemsFound")?.value).toBe("1");
      expect(result).toEqual({ deleted: { object: "folder", id: folderId, name: "Work" } });
    });

    it("is not found for an unknown folder, and refuses a folder renamed during the dialog", async () => {
      await expect(run("delete", { object: "folder", id: orgId })).rejects.toBeInstanceOf(
        AgentOperationNotFoundError,
      );

      folders[0].revisionDate = revision;
      onApprove = () => {
        folders[0] = Object.assign(new FolderView(), folders[0], {
          revisionDate: new Date("2026-03-01T00:00:00.000Z"),
        });
      };
      await expect(run("delete", { object: "folder", id: folderId })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(folderApiService.delete).not.toHaveBeenCalled();
    });
  });

  describe("restore", () => {
    beforeEach(() => {
      store.get(itemId)!.deletedDate = new Date("2026-01-02T00:00:00.000Z");
    });

    it("restores a trashed item and returns its metadata", async () => {
      cipherService.restoreWithServer.mockImplementation(async () => {
        store.get(itemId)!.deletedDate = undefined as never;
      });

      const result = await run("restore", { object: "item", id: itemId });

      expect(cipherService.restoreWithServer).toHaveBeenCalledWith(itemId, userId);
      expect(approvals[0].summary.severity).toBe("info");
      expect(approvals[0].rememberScope).toBeUndefined();
      expect(result).toMatchObject({ item: { id: itemId, name: "Mail" } });
    });

    it("rejects another object, and refuses an item that is not in the trash", async () => {
      expect(() => validateRestore({ object: "folder", id: itemId })).toThrow(
        AgentOperationArgumentError,
      );
      store.get(itemId)!.deletedDate = undefined as never;

      await expect(run("restore", { id: itemId })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
    });

    it("refuses without permission, and when the item changed during the dialog", async () => {
      cipherAuthorizationService.canRestoreCipher$.mockReturnValue(of(false));
      await expect(run("restore", { id: itemId })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );

      cipherAuthorizationService.canRestoreCipher$.mockReturnValue(of(true));
      onApprove = () => {
        put(
          Object.assign(login(), {
            deletedDate: new Date("2026-01-02T00:00:00.000Z"),
            revisionDate: new Date("2026-05-01T00:00:00.000Z"),
          }),
        );
      };
      await expect(run("restore", { id: itemId })).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(cipherService.restoreWithServer).not.toHaveBeenCalled();
    });
  });

  describe("move", () => {
    const personal = () => {
      const view = login();
      view.organizationId = undefined as never;
      return view;
    };
    const args = { itemId, organizationId: orgId, collectionIds: [collectionA] };

    beforeEach(() => {
      put(personal());
      cipherService.shareWithServer.mockResolvedValue({} as Cipher);
    });

    it("rejects missing, malformed and empty arguments", () => {
      for (const bad of [
        { ...args, collectionIds: [] },
        { ...args, collectionIds: ["x"] },
        { ...args, itemId: "x" },
        { itemId, organizationId: orgId },
        { ...args, extra: 1 },
      ]) {
        expect(() => validateMove(bad)).toThrow(AgentOperationArgumentError);
      }
    });

    it("needs the organization's name typed, and says what it exposes", async () => {
      await run("move", args);

      const [approval] = approvals;
      expect(approval.summary.confirmText).toBe("Acme Corp");
      expect(approval.summary.severity).toBe("warn");
      expect(approval.rememberScope).toBeUndefined();
      expect(
        approval.summary.rows.map((row) => [row.label, row.value, row.values, row.kind]),
      ).toEqual([
        ["name", "Mail", undefined, undefined],
        ["organization", "Acme Corp", undefined, undefined],
        ["collections", undefined, ["Finance"], undefined],
        ["agentAccessRowAccess", "agentAccessAccessCounts(2,1)", undefined, undefined],
        ["agentAccessRowChange", "agentAccessChangeMove", undefined, "consequence"],
      ]);
    });

    it("counts each member and group once across the target collections", async () => {
      await run("move", { ...args, collectionIds: [collectionA, collectionB] });

      const access = approvals[0].summary.rows.find((r) => r.label === "agentAccessRowAccess");
      expect(access?.value).toBe("agentAccessAccessCounts(3,1)");
    });

    it("says the counts are for admins when the user cannot view them", async () => {
      organizations[0] = { ...organizations[0], canViewAllCollections: false } as Organization;

      await run("move", args);

      const access = approvals[0].summary.rows.find((r) => r.label === "agentAccessRowAccess");
      expect(access?.value).toBe("agentAccessAccessUnknown");
      expect(apiService.getManyCollectionsWithAccessDetails).not.toHaveBeenCalled();
    });

    it("shows every collection and the count when the list is long", async () => {
      const ids = Array.from(
        { length: 49 },
        (_, i) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, "0")}`,
      );
      const names = ids.map((_, i) => `${"Long collection name ".repeat(8)}${i}`);
      ids.forEach((id, i) => collections.push(collection(id, names[i])));
      // The broad collection is last, where a cut joined string would have hidden it.
      collections.push(collection(hiddenCollection, "Everyone"));

      await run("move", { ...args, collectionIds: [...ids, hiddenCollection] });

      const rows = approvals[0].summary.rows;
      const list = rows.filter((r) => r.label === "collections");
      expect(list).toHaveLength(1);
      expect(list[0].values).toEqual([...names, "Everyone"]);
    });

    it("says the counts are unknown when the access list misses a target collection", async () => {
      collections.push(collection(hiddenCollection, "Legal"));

      await run("move", { ...args, collectionIds: [collectionA, hiddenCollection] });

      const access = approvals[0].summary.rows.find((r) => r.label === "agentAccessRowAccess");
      expect(access?.value).toBe("agentAccessAccessUnknown");
    });

    it("shares the item with the approved organization and collections", async () => {
      const result = await run("move", { ...args, collectionIds: [collectionA, collectionB] });

      const [shared, org, ids, user] = cipherService.shareWithServer.mock.calls[0];
      expect(shared.id).toBe(itemId);
      expect([org, ids, user]).toEqual([orgId, [collectionA, collectionB], userId]);
      expect(result).toMatchObject({ item: { id: itemId } });
    });

    it("asks for the master password first when the item requires it", async () => {
      store.get(itemId)!.reprompt = CipherRepromptType.Password;

      await run("move", args);

      expect(approvals[0].reprompt).toBe(store.get(itemId));
    });

    it.each([
      [
        "an item already in an organization",
        () => (store.get(itemId)!.organizationId = otherOrgId),
      ],
      ["an item in the trash", () => (store.get(itemId)!.deletedDate = new Date())],
      ["an archived item", () => (store.get(itemId)!.archivedDate = new Date())],
      [
        "an item the user cannot edit",
        () => cipherAuthorizationService.canEditCipher$.mockReturnValue(of(false)),
      ],
      ["a disabled organization", () => (organizations[0].enabled = false)],
      [
        "a type the organization restricts",
        () => (restricted = [{ cipherType: CipherType.Login, allowViewOrgIds: [otherOrgId] }]),
      ],
      [
        "a collection of another organization",
        () => (collections[0] = collection(collectionA, "Finance", otherOrgId)),
      ],
      [
        "a collection the user cannot add items to",
        () => (collections[0] = collection(collectionA, "Finance", orgId, false)),
      ],
    ])("refuses %s, before asking", async (_, change) => {
      change();

      await expect(run("move", args)).rejects.toBeInstanceOf(AgentOperationRefusedError);
      expect(approvals).toHaveLength(0);
      expect(cipherService.shareWithServer).not.toHaveBeenCalled();
    });

    it("allows a restricted type to an organization that allows it", async () => {
      restricted = [{ cipherType: CipherType.Login, allowViewOrgIds: [orgId] }];

      await run("move", args);

      expect(cipherService.shareWithServer).toHaveBeenCalled();
    });

    it("is not found for an unknown organization or collection", async () => {
      await expect(run("move", { ...args, organizationId: otherOrgId })).rejects.toBeInstanceOf(
        AgentOperationNotFoundError,
      );
      await expect(
        run("move", { ...args, collectionIds: [hiddenCollection] }),
      ).rejects.toBeInstanceOf(AgentOperationNotFoundError);
    });

    it("moves nothing when the item or the rules changed during the dialog", async () => {
      onApprove = () => put(Object.assign(personal(), { revisionDate: new Date("2026-06-01") }));
      await expect(run("move", args)).rejects.toBeInstanceOf(AgentOperationRefusedError);

      put(personal());
      onApprove = () => {
        organizations[0].enabled = false;
      };
      await expect(run("move", args)).rejects.toBeInstanceOf(AgentOperationRefusedError);

      organizations[0].enabled = true;
      onApprove = () => {
        tierOff = true;
      };
      await expect(run("move", args)).rejects.toBeInstanceOf(AgentOperationTierOffError);
      expect(cipherService.shareWithServer).not.toHaveBeenCalled();
    });
  });

  describe("edit_item_collections", () => {
    const orgItem = (collectionIds: string[]) => {
      const view = login();
      view.organizationId = orgId;
      view.collectionIds = collectionIds;
      return view;
    };
    const args = { itemId, organizationId: orgId, collectionIds: [collectionB] };
    let stored: Cipher;

    beforeEach(() => {
      put(orgItem([collectionA]));
      stored = { id: itemId, collectionIds: [collectionA] } as Cipher;
      cipherService.get.mockResolvedValue(stored);
      cipherService.saveCollectionsWithServer.mockImplementation(async (cipher) => cipher);
      cipherService.decrypt.mockImplementation(async () => store.get(itemId)!);
    });

    it("shows what is added, removed and kept, by name from the vault", async () => {
      put(orgItem([collectionA, collectionB]));
      collections.push(collection(hiddenCollection, "Legal"));
      store.get(itemId)!.collectionIds = [collectionA, collectionB];

      await run("edit_item_collections", {
        ...args,
        collectionIds: [collectionB, hiddenCollection],
      });

      const by = Object.fromEntries(
        approvals[0].summary.rows.map((row) => [row.label, row.values]),
      );
      expect(by["agentAccessRowCollectionsAdded"]).toEqual(["Legal"]);
      expect(by["agentAccessRowCollectionsRemoved"]).toEqual(["Finance"]);
      expect(by["agentAccessRowCollectionsKept"]).toEqual(["Ops"]);
      expect(approvals[0].summary.severity).toBe("warn");
      expect(approvals[0].summary.confirmText).toBeUndefined();
      expect(approvals[0].rememberScope).toBeUndefined();
    });

    it("shows every added collection and the count when the list is long", async () => {
      const ids = Array.from(
        { length: 50 },
        (_, i) => `bbbbbbbb-bbbb-4bbb-8bbb-${String(i).padStart(12, "0")}`,
      );
      const names = ids.map((_, i) => `${"Long collection name ".repeat(8)}${i}`);
      ids.forEach((id, i) => collections.push(collection(id, names[i])));
      collections.push(collection(hiddenCollection, "Everyone"));

      await run("edit_item_collections", {
        ...args,
        collectionIds: [collectionA, ...ids.slice(0, 48), hiddenCollection],
      });

      const rows = approvals[0].summary.rows;
      expect(rows.find((r) => r.label === "agentAccessRowCollectionsAdded")?.values).toEqual([
        ...names.slice(0, 48),
        "Everyone",
      ]);
    });

    it("saves the new list of collections", async () => {
      await run("edit_item_collections", args);

      expect(stored.collectionIds).toEqual([collectionB]);
      expect(cipherService.saveCollectionsWithServer).toHaveBeenCalledWith(stored, userId);
      expect(cipherService.saveCollectionsWithServerAdmin).not.toHaveBeenCalled();
    });

    it("keeps the collections the user cannot see", async () => {
      put(orgItem([collectionA, hiddenCollection]));
      stored.collectionIds = [collectionA, hiddenCollection];

      await run("edit_item_collections", args);

      expect(stored.collectionIds).toEqual([collectionB, hiddenCollection]);
      const labels = approvals[0].summary.rows.map((row) => row.label);
      expect(labels).toContain("agentAccessRowCollectionsRemoved");
      expect(JSON.stringify(approvals[0].summary)).not.toContain(hiddenCollection);
    });

    it("uses the administrator route for an unassigned item an administrator can edit", async () => {
      put(orgItem([]));
      Object.assign(organizations[0], { canEditUnassignedCiphers: true });
      cipherService.saveCollectionsWithServerAdmin.mockImplementation(async (cipher) => cipher);

      await run("edit_item_collections", args);

      expect(cipherService.saveCollectionsWithServerAdmin).toHaveBeenCalled();
      expect(cipherService.saveCollectionsWithServer).not.toHaveBeenCalled();
    });

    it("says so when the user no longer has access afterwards", async () => {
      cipherService.saveCollectionsWithServer.mockResolvedValue(undefined as never);

      const result = await run("edit_item_collections", args);

      expect(result).toEqual({ item: { id: itemId, accessLost: true } });
    });

    it("rejects an empty list, and refuses a list that changes nothing", async () => {
      expect(() =>
        operations()["edit_item_collections"].validate({ ...args, collectionIds: [] }),
      ).toThrow(AgentOperationArgumentError);

      await expect(
        run("edit_item_collections", { ...args, collectionIds: [collectionA] }),
      ).rejects.toBeInstanceOf(AgentOperationArgumentError);
      expect(approvals).toHaveLength(0);
    });

    it.each([
      ["an item of another organization", () => (store.get(itemId)!.organizationId = otherOrgId)],
      ["a personal item", () => (store.get(itemId)!.organizationId = undefined as never)],
      ["an item the user cannot assign", () => (store.get(itemId)!.edit = false)],
      ["an item in the trash", () => (store.get(itemId)!.deletedDate = new Date())],
      ["an archived item", () => (store.get(itemId)!.archivedDate = new Date())],
      [
        "a collection of another organization",
        () => (collections[1] = collection(collectionB, "Ops", otherOrgId)),
      ],
      [
        "a collection the user cannot add items to",
        () => (collections[1] = collection(collectionB, "Ops", orgId, false)),
      ],
      ["a disabled organization", () => (organizations[0].enabled = false)],
      [
        "removing a collection the user cannot edit",
        () => (collections[0] = collection(collectionA, "Finance", orgId, false)),
      ],
    ])("refuses %s, before asking", async (_, change) => {
      change();

      await expect(run("edit_item_collections", args)).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );
      expect(approvals).toHaveLength(0);
      expect(cipherService.saveCollectionsWithServer).not.toHaveBeenCalled();
    });

    it("changes nothing when the item changed during the dialog or the user denied", async () => {
      onApprove = () =>
        put(Object.assign(orgItem([collectionA]), { revisionDate: new Date("2026-07-01") }));
      await expect(run("edit_item_collections", args)).rejects.toBeInstanceOf(
        AgentOperationRefusedError,
      );

      onApprove = undefined;
      approveError = new AgentOperationDeniedError("no");
      await expect(run("edit_item_collections", args)).rejects.toBeInstanceOf(
        AgentOperationDeniedError,
      );
      expect(cipherService.saveCollectionsWithServer).not.toHaveBeenCalled();
    });
  });

  describe("results and dialogs carry no secret the vault holds", () => {
    it("holds for every operation", async () => {
      const personal = login();
      personal.organizationId = undefined as never;
      put(personal);
      cipherService.shareWithServer.mockResolvedValue({} as Cipher);
      cipherService.restoreWithServer.mockResolvedValue(undefined as never);
      const results = [
        await run("create_item", {
          type: "login",
          name: "Bank",
          login: { username: "jane", password: NEW_PASSWORD },
        }),
        await run("edit_item", { id: itemId, name: "Webmail", login: { username: "x" } }),
        await run("delete", { object: "item", id: itemId }),
      ];
      store.get(itemId)!.deletedDate = new Date("2026-01-02T00:00:00.000Z");
      results.push(await run("restore", { object: "item", id: itemId }));
      store.get(itemId)!.deletedDate = undefined as never;
      results.push(
        await run("move", { itemId, organizationId: orgId, collectionIds: [collectionA] }),
      );

      const shared = login();
      shared.organizationId = orgId;
      shared.collectionIds = [collectionA];
      put(shared);
      cipherService.get.mockResolvedValue({ id: itemId, collectionIds: [collectionA] } as Cipher);
      cipherService.saveCollectionsWithServer.mockImplementation(async (cipher) => cipher);
      cipherService.decrypt.mockImplementation(async () => store.get(itemId)!);
      results.push(
        await run("edit_item_collections", {
          itemId,
          organizationId: orgId,
          collectionIds: [collectionB],
        }),
      );

      const everything = JSON.stringify([results, approvals]);
      for (const secret of [OLD_PASSWORD, NOTES, "SENTINEL-totp-seed", "SENTINEL-hidden-pin"]) {
        expect(everything).not.toContain(secret);
      }
      expect(JSON.stringify(results)).not.toContain(NEW_PASSWORD);
    });
  });
});
