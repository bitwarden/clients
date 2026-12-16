import { firstValueFrom } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { AuditService } from "@bitwarden/common/abstractions/audit.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { isGuid } from "@bitwarden/guid";

import { FingerprintPhraseService } from "../../../app/accounts/settings-account/security-and-danger";
import { AgentOperationRow } from "../../models/agent-operation-summary";

import { allowOnly } from "./agent-arguments";
import {
  AgentOperation,
  AgentOperationArgumentError,
  AgentOperationContext,
  AgentOperationNotFoundError,
  AgentOperationRefusedError,
  requireUser,
  READ_UNLOCK_MESSAGES as unlockMessages,
} from "./agent-operation";
import { projectCipherDetail, projectCipherSummary, projectFolder } from "./agent-projections";
import { AgentSecretLeakError, assertNoSecrets, cipherSecrets } from "./agent-secret-scan";
import { sanitizeAgentText } from "./agent-text";

export type VaultReadOperationDeps = {
  cipherService: CipherService;
  folderService: FolderService;
  collectionService: CollectionService;
  organizationService: OrganizationService;
  auditService: AuditService;
  fingerprintPhraseService: FingerprintPhraseService;
  i18nService: I18nService;
};

/** Items per page of `list`. An agent asks for the next page with `offset`. */
export const LIST_PAGE_SIZE = 25;

const MAX_TEXT_ARGUMENT = 256;
const MAX_OFFSET = 100_000;
const MAX_PASSWORD_LENGTH = 128;
const MAX_WORDS = 20;
const MAX_SEPARATOR_LENGTH = 10;
/** Size of the EFF word list the passphrase generator draws from. */
const WORD_LIST_SIZE = 7776;
const POOL_SIZES = { lowercase: 26, uppercase: 26, number: 10, special: 8 } as const;

/** Shown to the agent in place of a value that is never returned. */
export const GENERATE_NOTE =
  "No value is returned: secrets never come back to the agent. Ask for a generated password " +
  "when creating or editing an item, and the app generates and stores it.";

const LIST_TYPES = ["items", "folders", "collections", "organizations"] as const;
type ListType = (typeof LIST_TYPES)[number];
const isListType = (value: unknown): value is ListType =>
  LIST_TYPES.some((listType) => listType === value);

const GET_OBJECTS = [
  "item",
  "username",
  "uri",
  "exposed",
  "folder",
  "collection",
  "organization",
  "fingerprint",
] as const;
type GetObject = (typeof GET_OBJECTS)[number];
const isGetObject = (value: unknown): value is GetObject =>
  GET_OBJECTS.some((getObject) => getObject === value);
const SECRET_OBJECTS = ["password", "totp", "notes"];

type ListItemsArgs = {
  type: "items";
  search?: string;
  url?: string;
  folderid?: string;
  collectionid?: string;
  organizationid?: string;
  trash: boolean;
  offset: number;
};
type ListArgs =
  ListItemsArgs | { type: "folders" } | { type: "collections" } | { type: "organizations" };
type GetArgs = { object: GetObject; id: string };

export type GenerateArgs = {
  passphrase: boolean;
  length: number;
  uppercase: number;
  lowercase: number;
  number: number;
  special: number;
  words: number;
  separator: string;
  capitalize: boolean;
};

function optionalText(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (value == null) {
    return undefined;
  }
  if (typeof value !== "string" || value.length > MAX_TEXT_ARGUMENT) {
    throw new AgentOperationArgumentError(`${key} must be a short string`);
  }
  return value.trim() === "" ? undefined : value.trim();
}

function optionalGuid(args: Record<string, unknown>, key: string): string | undefined {
  const value = optionalText(args, key);
  if (value != null && !isGuid(value)) {
    throw new AgentOperationArgumentError(`${key} must be an id`);
  }
  return value;
}

function integer(
  args: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  fallback: number,
): number {
  const value = args[key];
  if (value == null) {
    return fallback;
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new AgentOperationArgumentError(`${key} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

function flag(args: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const value = args[key];
  if (value == null) {
    return fallback;
  }
  if (typeof value !== "boolean") {
    throw new AgentOperationArgumentError(`${key} must be true or false`);
  }
  return value;
}

export function validateList(args: Record<string, unknown>): ListArgs {
  const type = args["type"];
  if (!isListType(type)) {
    throw new AgentOperationArgumentError(`type must be one of ${LIST_TYPES.join(", ")}`);
  }
  if (type !== "items") {
    allowOnly(args, ["type"], `list ${type}`);
    return { type };
  }
  allowOnly(
    args,
    ["type", "search", "url", "folderid", "collectionid", "organizationid", "trash", "offset"],
    "list",
  );
  return {
    type,
    search: optionalText(args, "search"),
    url: optionalText(args, "url"),
    folderid: optionalGuid(args, "folderid"),
    collectionid: optionalGuid(args, "collectionid"),
    organizationid: optionalGuid(args, "organizationid"),
    trash: flag(args, "trash", false),
    offset: integer(args, "offset", 0, MAX_OFFSET, 0),
  };
}

/** A name search would let an agent probe item names before the user is asked anything. */
const ITEM_ID_REQUIRED = "get needs the item's id; use list to find it";

export function validateGet(args: Record<string, unknown>): GetArgs {
  allowOnly(args, ["object", "id"], "get");
  const object = args["object"];
  if (typeof object === "string" && SECRET_OBJECTS.includes(object)) {
    throw new AgentOperationArgumentError(`get ${object} is never answered`);
  }
  if (!isGetObject(object)) {
    throw new AgentOperationArgumentError(`object must be one of ${GET_OBJECTS.join(", ")}`);
  }
  const id = optionalText(args, "id");
  if (id == null) {
    throw new AgentOperationArgumentError("id is required");
  }
  if (["folder", "collection", "organization"].includes(object) && !isGuid(id)) {
    throw new AgentOperationArgumentError(`${object} needs an id`);
  }
  if (["item", "username", "uri", "exposed"].includes(object) && !isGuid(id)) {
    throw new AgentOperationArgumentError(ITEM_ID_REQUIRED);
  }
  if (object === "fingerprint" && id !== "me") {
    throw new AgentOperationArgumentError("fingerprint is only available for me");
  }
  return { object, id };
}

export function validateGenerate(args: Record<string, unknown>): GenerateArgs {
  allowOnly(
    args,
    [
      "length",
      "uppercase",
      "lowercase",
      "number",
      "special",
      "passphrase",
      "words",
      "separator",
      "capitalize",
    ],
    "generate",
  );
  const separator = args["separator"] ?? "-";
  if (typeof separator !== "string" || separator.length > MAX_SEPARATOR_LENGTH) {
    throw new AgentOperationArgumentError("separator must be a short string");
  }
  const parsed: GenerateArgs = {
    passphrase: flag(args, "passphrase", false),
    length: integer(args, "length", 5, MAX_PASSWORD_LENGTH, 14),
    uppercase: integer(args, "uppercase", 0, MAX_PASSWORD_LENGTH, 1),
    lowercase: integer(args, "lowercase", 0, MAX_PASSWORD_LENGTH, 1),
    number: integer(args, "number", 0, MAX_PASSWORD_LENGTH, 1),
    special: integer(args, "special", 0, MAX_PASSWORD_LENGTH, 1),
    words: integer(args, "words", 3, MAX_WORDS, 3),
    separator,
    capitalize: flag(args, "capitalize", false),
  };
  const minimum = parsed.uppercase + parsed.lowercase + parsed.number + parsed.special;
  if (!parsed.passphrase && minimum > parsed.length) {
    throw new AgentOperationArgumentError("the minimum counts add up to more than length");
  }
  return parsed;
}

/** What a generator with these settings would produce, as bits of entropy. */
export function describeGeneration(args: GenerateArgs) {
  if (args.passphrase) {
    const bits = Math.round(args.words * Math.log2(WORD_LIST_SIZE));
    return {
      kind: "passphrase" as const,
      words: args.words,
      separator: args.separator,
      capitalize: args.capitalize,
      entropyBits: bits,
      strength: strengthOf(bits),
    };
  }
  const sets = (["lowercase", "uppercase", "number", "special"] as const).filter(
    (set) => args[set] > 0,
  );
  const pool = sets.reduce((total, set) => total + POOL_SIZES[set], 0);
  const bits = pool === 0 ? 0 : Math.round(args.length * Math.log2(pool));
  return {
    kind: "password" as const,
    length: args.length,
    characterSets: sets,
    entropyBits: bits,
    strength: strengthOf(bits),
  };
}

function strengthOf(bits: number): "weak" | "fair" | "strong" | "very strong" {
  if (bits < 40) {
    return "weak";
  }
  if (bits < 60) {
    return "fair";
  }
  return bits < 80 ? "strong" : "very strong";
}

export function vaultReadOperations(deps: VaultReadOperationDeps): AgentOperation[] {
  const { cipherService, folderService, collectionService, organizationService, i18nService } =
    deps;
  const t = (key: string, ...args: string[]) => i18nService.t(key, ...args);

  const nameOf = async (
    kind: "folder" | "collection" | "organization",
    id: string,
    userId: UserId,
  ): Promise<string | undefined> => {
    if (kind === "folder") {
      const folders = await firstValueFrom(folderService.folderViews$(userId));
      return folders.find((folder) => folder.id === id)?.name;
    }
    if (kind === "collection") {
      const collections = await firstValueFrom(collectionService.decryptedCollections$(userId));
      return collections.find((collection) => collection.id === id)?.name;
    }
    const organizations = await firstValueFrom(organizationService.organizations$(userId));
    return organizations.find((organization) => organization.id === id)?.name;
  };

  const lookupName = async (
    kind: "folder" | "collection" | "organization",
    id: string,
    userId: UserId,
  ): Promise<string> => {
    const name = await nameOf(kind, id, userId);
    return name ?? id;
  };

  const row = (label: string, value: string, fromAgent = false): AgentOperationRow => ({
    label,
    value: sanitizeAgentText(value),
    fromAgent,
  });

  /** Decrypts only the items named, and fails closed when a result holds any of their secrets. */
  const decryptIds = async (userId: UserId, ids: string[]): Promise<CipherView[]> => {
    if (ids.length === 0) {
      return [];
    }
    const decrypted = await cipherService.getAllDecryptedForIds(userId, ids);
    const byId = new Map(decrypted.map((cipher) => [cipher.id, cipher]));
    return ids.map((id) => byId.get(id)).filter((cipher): cipher is CipherView => cipher != null);
  };

  const scanned = <T>(result: T, looked: CipherView[]): T => {
    assertNoSecrets(JSON.stringify(result), looked.flatMap(cipherSecrets));
    return result;
  };

  /**
   * Scans each item of a page on its own and withholds only the one that trips, so a coincidence
   * of text in one item does not turn the whole page into an error.
   */
  const scannedPage = (
    ciphers: CipherView[],
  ): { items: ReturnType<typeof projectCipherSummary>[]; withheld: number } => {
    const items: ReturnType<typeof projectCipherSummary>[] = [];
    let withheld = 0;
    for (const cipher of ciphers) {
      const summary = projectCipherSummary(cipher);
      try {
        assertNoSecrets(JSON.stringify(summary), cipherSecrets(cipher));
        items.push(summary);
      } catch (error) {
        if (!(error instanceof AgentSecretLeakError)) {
          throw error;
        }
        withheld++;
      }
    }
    return { items, withheld };
  };

  const listViews = async (userId: UserId): Promise<CipherViewLike[]> => {
    const views: CipherViewLike[] = await firstValueFrom(cipherService.cipherListViews$(userId));
    return views;
  };

  const matchingItems = async (args: ListItemsArgs, userId: UserId): Promise<CipherViewLike[]> => {
    let views = await listViews(userId);
    if (args.url != null) {
      const url = args.url.includes("://") ? args.url : `https://${args.url}`;
      views = await cipherService.filterCiphersForUrl(views, url);
    }
    const search = args.search?.toLowerCase();
    return views
      .filter((view) => CipherViewLikeUtils.isDeleted(view) === args.trash)
      .filter((view) => search == null || (view.name ?? "").toLowerCase().includes(search))
      .filter((view) => args.folderid == null || view.folderId === args.folderid)
      .filter(
        (view) =>
          args.collectionid == null ||
          (view.collectionIds ?? []).some((id) => id === args.collectionid),
      )
      .filter((view) => args.organizationid == null || view.organizationId === args.organizationid)
      .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
  };

  const filterRows = async (args: ListItemsArgs, userId: UserId) => {
    const rows: AgentOperationRow[] = [];
    if (args.search != null) {
      rows.push(row(t("search"), args.search, true));
    }
    if (args.url != null) {
      rows.push(row(t("website"), args.url, true));
    }
    if (args.folderid != null) {
      rows.push(row(t("folder"), await lookupName("folder", args.folderid, userId)));
    }
    if (args.collectionid != null) {
      rows.push(row(t("collection"), await lookupName("collection", args.collectionid, userId)));
    }
    if (args.organizationid != null) {
      rows.push(
        row(t("organization"), await lookupName("organization", args.organizationid, userId)),
      );
    }
    if (args.trash) {
      rows.push(row(t("agentAccessRowTrash"), t("yes")));
    }
    return rows;
  };

  const NAMED_COPY = {
    folders: {
      list: "agentAccessListFoldersTitle",
      get: "agentAccessGetFolderTitle",
      gets: { list: "agentAccessGetsFolderList", get: "agentAccessGetsFolder" },
      withholds: "agentAccessWithholdsFolder",
    },
    collections: {
      list: "agentAccessListCollectionsTitle",
      get: "agentAccessGetCollectionTitle",
      gets: { list: "agentAccessGetsCollectionList", get: "agentAccessGetsCollection" },
      withholds: "agentAccessWithholdsCollection",
    },
    organizations: {
      list: "agentAccessListOrganizationsTitle",
      get: "agentAccessGetOrganizationTitle",
      gets: { list: "agentAccessGetsOrganizationList", get: "agentAccessGetsOrganization" },
      withholds: "agentAccessWithholdsOrganization",
    },
  } as const;

  /** Asks to share names the vault holds outside any item: folders, collections, organizations. */
  const approveNamed = (
    context: AgentOperationContext,
    kind: keyof typeof NAMED_COPY,
    mode: "list" | "get",
    name?: string,
    id?: string,
  ) =>
    context.approve({
      summary: {
        severity: "info",
        title: t(NAMED_COPY[kind][mode]),
        rows: [
          ...(name == null ? [] : [row(t("name"), name)]),
          {
            kind: "consequence",
            label: t("agentAccessRowShares"),
            value: t(NAMED_COPY[kind].gets[mode]),
          },
          {
            kind: "withheld",
            label: t("agentAccessRowWithheld"),
            value: t(NAMED_COPY[kind].withholds),
          },
        ],
      },
      rememberScope: JSON.stringify(["named", kind, mode, id]),
    });

  const list: AgentOperation<ListArgs> = {
    name: "list",
    tier: "read",
    requiresUnlock: true,
    unlockMessages,
    validate: validateList,
    execute: async (args, context) => {
      const userId = requireUser(context.userId);
      if (args.type !== "items") {
        await approveNamed(context, args.type, "list");
        if (args.type === "folders") {
          const folders = await firstValueFrom(folderService.folderViews$(userId));
          return { folders: folders.map(projectFolder) };
        }
        if (args.type === "collections") {
          const collections = await firstValueFrom(collectionService.decryptedCollections$(userId));
          return {
            collections: collections.map((collection) => ({
              id: collection.id,
              name: sanitizeAgentText(collection.name),
              organizationId: collection.organizationId,
            })),
          };
        }
        const organizations = await firstValueFrom(organizationService.organizations$(userId));
        return {
          organizations: organizations.map((organization) => ({
            id: organization.id,
            name: sanitizeAgentText(organization.name),
          })),
        };
      }

      const matches = await matchingItems(args, userId);
      await context.approve({
        summary: {
          severity: "info",
          title: t("agentAccessListItemsTitle"),
          rows: [
            ...(await filterRows(args, userId)),
            row(t("agentAccessRowItemsFound"), String(matches.length)),
            {
              kind: "consequence",
              label: t("agentAccessRowShares"),
              value: t("agentAccessGetsItemList"),
            },
            {
              kind: "withheld",
              label: t("agentAccessRowWithheld"),
              value: t("agentAccessWithholdsItemList"),
            },
          ],
        },
        rememberScope: JSON.stringify([
          "list",
          args.search,
          args.url,
          args.folderid,
          args.collectionid,
          args.organizationid,
          args.trash,
          args.offset,
        ]),
      });
      await context.assertTierOn();
      const page = matches.slice(args.offset, args.offset + LIST_PAGE_SIZE);
      const ciphers = await decryptIds(
        userId,
        page.map((view) => String(CipherViewLikeUtils.getId(view))),
      );
      const { items, withheld } = scannedPage(ciphers);
      return {
        items,
        total: matches.length,
        offset: args.offset,
        hasMore: args.offset + LIST_PAGE_SIZE < matches.length,
        ...(withheld > 0 ? { withheld } : {}),
      };
    },
  };

  const findItem = async (id: string, userId: UserId): Promise<CipherView> => {
    const [cipher] = await decryptIds(userId, [id]);
    if (cipher == null) {
      throw new AgentOperationNotFoundError("no such item");
    }
    return cipher;
  };

  const exposed = async (cipher: CipherView) => {
    const password = cipher.type === CipherType.Login ? cipher.login?.password : undefined;
    if (password == null || password === "") {
      return { checked: false };
    }
    return { checked: true, exposedCount: await deps.auditService.passwordLeakedStrict(password) };
  };

  const getNamed = async (
    object: "folder" | "collection" | "organization",
    id: string,
    userId: UserId,
    context: AgentOperationContext,
  ) => {
    const name = await nameOf(object, id, userId);
    if (name == null) {
      throw new AgentOperationNotFoundError(`no such ${object}`);
    }
    await approveNamed(context, `${object}s` as const, "get", name, id);
    if (object === "folder") {
      const folders = await firstValueFrom(folderService.folderViews$(userId));
      const folder = folders.find((candidate) => candidate.id === id);
      if (folder == null) {
        throw new AgentOperationNotFoundError("no such folder");
      }
      return { folder: projectFolder(folder) };
    }
    return { [object]: { id, name: sanitizeAgentText(name) } };
  };

  const ITEM_TITLES: Record<"item" | "username" | "uri" | "exposed", string> = {
    item: "agentAccessGetItemTitle",
    username: "agentAccessGetUsernameTitle",
    uri: "agentAccessGetUriTitle",
    exposed: "agentAccessGetExposedTitle",
  };
  const ITEM_SHARES: Record<
    "item" | "username" | "uri" | "exposed",
    { gets: string; withholds: string }
  > = {
    item: { gets: "agentAccessGetsItem", withholds: "agentAccessWithholdsItem" },
    username: { gets: "agentAccessGetsUsername", withholds: "agentAccessWithholdsUsername" },
    uri: { gets: "agentAccessGetsUri", withholds: "agentAccessWithholdsUri" },
    exposed: { gets: "agentAccessGetsExposed", withholds: "agentAccessWithholdsExposed" },
  };

  const get: AgentOperation<GetArgs> = {
    name: "get",
    tier: "read",
    requiresUnlock: true,
    unlockMessages,
    validate: validateGet,
    execute: async ({ object, id }, context) => {
      const userId = requireUser(context.userId);
      if (object === "folder" || object === "collection" || object === "organization") {
        return getNamed(object, id, userId, context);
      }
      if (object === "fingerprint") {
        await context.approve({
          summary: {
            severity: "info",
            title: t("agentAccessGetFingerprintTitle"),
            rows: [
              {
                kind: "consequence",
                label: t("agentAccessRowShares"),
                value: t("agentAccessGetsFingerprint"),
              },
              {
                kind: "withheld",
                label: t("agentAccessRowWithheld"),
                value: t("agentAccessWithholdsFingerprint"),
              },
            ],
          },
          rememberScope: JSON.stringify(["get", "fingerprint"]),
        });
        const phrase = await deps.fingerprintPhraseService.phrase(userId);
        if (phrase == null) {
          throw new AgentOperationNotFoundError("the account has no public key");
        }
        return { fingerprint: phrase.join("-") };
      }

      const cipher = await findItem(id, userId);
      if (object === "exposed" && !cipher.viewPassword) {
        throw new AgentOperationRefusedError("the user cannot view this item's password");
      }
      const rows: AgentOperationRow[] = [
        row(t("name"), cipher.name),
        row(t("type"), sanitizeAgentText(projectCipherSummary(cipher).type)),
        ...(object === "exposed" ? [row(t("agentAccessRowService"), "haveibeenpwned.com")] : []),
        {
          kind: "consequence",
          label: t("agentAccessRowShares"),
          value: t(ITEM_SHARES[object].gets),
        },
        {
          kind: "withheld",
          label: t("agentAccessRowWithheld"),
          value: t(ITEM_SHARES[object].withholds),
        },
      ];
      const reprompts = cipher.reprompt !== CipherRepromptType.None;
      await context.approve({
        summary: { severity: "info", title: t(ITEM_TITLES[object]), rows, reprompts },
        rememberScope: JSON.stringify(["get", object, cipher.id]),
        reprompt: reprompts ? cipher : undefined,
      });
      await context.assertTierOn();

      if (object === "exposed") {
        return scanned(await exposed(cipher), [cipher]);
      }
      if (object === "username") {
        return scanned({ username: projectCipherDetail(cipher).username ?? null }, [cipher]);
      }
      if (object === "uri") {
        return scanned({ hostnames: projectCipherSummary(cipher).hostnames }, [cipher]);
      }
      return scanned({ item: projectCipherDetail(cipher) }, [cipher]);
    },
  };

  const generate: AgentOperation<GenerateArgs> = {
    name: "generate",
    tier: "read",
    requiresUnlock: false,
    validate: validateGenerate,
    execute: async (args) => ({
      generated: false,
      ...describeGeneration(args),
      note: GENERATE_NOTE,
    }),
  };

  return [list as AgentOperation, get as AgentOperation, generate as AgentOperation];
}
