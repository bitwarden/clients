import { firstValueFrom } from "rxjs";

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
import { CardView } from "@bitwarden/common/vault/models/view/card.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";
import { IdentityView } from "@bitwarden/common/vault/models/view/identity.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { SecureNoteView } from "@bitwarden/common/vault/models/view/secure-note.view";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { PasswordGenerationServiceAbstraction } from "@bitwarden/generator-legacy";

import { AgentOperationRow } from "../../models/agent-operation-summary";

import { allowOnly, guidList, requiredGuid } from "./agent-arguments";
import {
  AgentOperation,
  AgentOperationArgumentError,
  AgentOperationNotFoundError,
  AgentOperationRefusedError,
  requireUser,
  approveOnce,
  untilCancelled,
  WRITE_UNLOCK_MESSAGES as unlockMessages,
} from "./agent-operation";
import { projectCipherSummary } from "./agent-projections";
import { AgentSecretLeakError, assertNoSecrets, cipherSecrets } from "./agent-secret-scan";
import { sanitizeAgentText, stripUnsafeText } from "./agent-text";
import { describeUri } from "./agent-uri";
import {
  CreateItemArgs,
  EditItemArgs,
  ITEM_FIELD_SPECS,
  ItemChanges,
  ItemTypeName,
  MAX_COLLECTIONS,
  SECTION_OF_TYPE,
  fieldPath,
  sectionsOf,
  validateCreateItem,
  validateEditItem,
} from "./item-arguments";
import { describeGeneration, GenerateArgs } from "./vault-read.operations";

export type ItemOperationDeps = {
  cipherService: CipherService;
  cipherAuthorizationService: CipherAuthorizationService;
  folderService: FolderService;
  folderApiService: FolderApiServiceAbstraction;
  collectionService: CollectionService;
  organizationService: OrganizationService;
  apiService: ApiService;
  restrictedItemTypesService: RestrictedItemTypesService;
  policyService: PolicyService;
  passwordGenerationService: PasswordGenerationServiceAbstraction;
  i18nService: I18nService;
};

const TYPE_NAMES: Partial<Record<CipherType, ItemTypeName>> = {
  [CipherType.Login]: "login",
  [CipherType.SecureNote]: "note",
  [CipherType.Card]: "card",
  [CipherType.Identity]: "identity",
};

const TYPE_CIPHER: Record<ItemTypeName, CipherType> = {
  login: CipherType.Login,
  note: CipherType.SecureNote,
  card: CipherType.Card,
  identity: CipherType.Identity,
};

const TYPE_LABELS: Record<ItemTypeName, string> = {
  login: "typeLogin",
  note: "typeSecureNote",
  card: "typeCard",
  identity: "typeIdentity",
};

const SAVED_WITHOUT_NAME_NOTE =
  "the change was saved; the item's name is left out because it matches a secret value";

const DELETE_OBJECTS = ["item", "folder"] as const;
type DeleteObject = (typeof DELETE_OBJECTS)[number];
const isDeleteObject = (value: unknown): value is DeleteObject =>
  DELETE_OBJECTS.some((deleteObject) => deleteObject === value);

type DeleteArgs = { object: DeleteObject; id: string };
type RestoreArgs = { id: string };
type MoveArgs = { itemId: string; organizationId: string; collectionIds: string[] };

export function validateDelete(args: Record<string, unknown>): DeleteArgs {
  allowOnly(args, ["object", "id", "permanent"], "delete");
  if (args["permanent"] !== undefined && args["permanent"] !== false) {
    throw new AgentOperationArgumentError("delete only moves an item to the trash");
  }
  const object = args["object"];
  if (!isDeleteObject(object)) {
    throw new AgentOperationArgumentError(`object must be one of ${DELETE_OBJECTS.join(", ")}`);
  }
  return { object, id: requiredGuid(args, "id") };
}

export function validateRestore(args: Record<string, unknown>): RestoreArgs {
  allowOnly(args, ["object", "id"], "restore");
  if (args["object"] !== undefined && args["object"] !== "item") {
    throw new AgentOperationArgumentError("object must be item");
  }
  return { id: requiredGuid(args, "id") };
}

export function validateMove(args: Record<string, unknown>): MoveArgs {
  allowOnly(args, ["itemId", "organizationId", "collectionIds"], "move");
  return {
    itemId: requiredGuid(args, "itemId"),
    organizationId: requiredGuid(args, "organizationId"),
    collectionIds: guidList(args, "collectionIds", { min: 1, max: MAX_COLLECTIONS }),
  };
}

export function validateEditItemCollections(args: Record<string, unknown>): MoveArgs {
  allowOnly(args, ["itemId", "organizationId", "collectionIds"], "edit_item_collections");
  return validateMove(args);
}

export function itemWriteOperations(deps: ItemOperationDeps): AgentOperation[] {
  const {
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
  } = deps;
  const t = (key: string, ...args: string[]) => i18nService.t(key, ...args);

  const shown = (value: string | null | undefined) => sanitizeAgentText(value);

  const loadItem = async (id: string, userId: UserId): Promise<CipherView> => {
    const [cipher] = await cipherService.getAllDecryptedForIds(userId, [id]);
    if (cipher == null || cipher.id !== id) {
      throw new AgentOperationNotFoundError("no such item");
    }
    return cipher;
  };

  const revisionOf = (cipher: CipherView) => cipher.revisionDate?.getTime();

  /** The dialog can stay open for a minute; the user approved the item as it was shown. */
  const reload = async (approved: CipherView, userId: UserId): Promise<CipherView> => {
    const latest = await loadItem(approved.id, userId);
    if (revisionOf(latest) !== revisionOf(approved)) {
      throw new AgentOperationRefusedError("the item changed while the request waited");
    }
    return latest;
  };

  /** Archived items are kept out of the way on purpose, so an agent does not change them. */
  const refuseArchived = (cipher: CipherView) => {
    if (cipher.isArchived) {
      throw new AgentOperationRefusedError("the item is archived; unarchive it first");
    }
  };

  const reprompts = (cipher: CipherView) => cipher.reprompt !== CipherRepromptType.None;

  const folderName = async (id: string | null | undefined, userId: UserId): Promise<string> => {
    if (id == null || id === "") {
      return t("agentAccessNoFolder");
    }
    const folders = await firstValueFrom(folderService.folderViews$(userId));
    const folder = folders.find((candidate) => candidate.id === id);
    if (folder == null) {
      throw new AgentOperationNotFoundError("no such folder");
    }
    return shown(folder.name);
  };

  /** Who owns the item, where it sits and which item it is, so two items with one name can be told apart. */
  const contextRows = async (cipher: CipherView, userId: UserId): Promise<AgentOperationRow[]> => {
    let owner = t("myVault");
    if (cipher.organizationId != null) {
      const organizations = await firstValueFrom(organizationService.organizations$(userId));
      const organization = organizations.find(
        (candidate) => candidate.id === cipher.organizationId,
      );
      owner = shown(organization?.name) || cipher.organizationId;
    }
    return [
      row(t("owner"), owner),
      row(t("folder"), await folderName(cipher.folderId, userId)),
      row(t("agentAccessRowItemId"), cipher.id),
    ];
  };

  const restrictedTypes = () => firstValueFrom(restrictedItemTypesService.restricted$);

  const organizationFor = async (id: string, userId: UserId): Promise<Organization> => {
    const organizations = await firstValueFrom(organizationService.organizations$(userId));
    const organization = organizations.find((candidate) => candidate.id === id);
    if (organization == null) {
      throw new AgentOperationNotFoundError("no such organization");
    }
    if (!organization.enabled) {
      throw new AgentOperationRefusedError("the organization is disabled");
    }
    return organization;
  };

  /** Every collection must be in the organization and let the user add items to it. */
  const targetCollections = async (
    ids: string[],
    organization: Organization,
    userId: UserId,
  ): Promise<CollectionView[]> => {
    const all = await firstValueFrom(collectionService.decryptedCollections$(userId));
    return ids.map((id) => {
      const collection = all.find((candidate) => candidate.id === id);
      if (collection == null) {
        throw new AgentOperationNotFoundError("no such collection");
      }
      if (collection.organizationId !== organization.id) {
        throw new AgentOperationRefusedError("a collection belongs to another organization");
      }
      if (!collection.canEditItems(organization)) {
        throw new AgentOperationRefusedError("the user cannot add items to a collection");
      }
      return collection;
    });
  };

  const row = (label: string, value: string, fromAgent = false): AgentOperationRow => ({
    label,
    // Values from the agent were checked to survive this unchanged and are never cut.
    value: fromAgent ? stripUnsafeText(value) : shown(value),
    fromAgent,
  });

  /** One row holding every collection in full, so a long list is never joined into a string that gets cut. */
  const collectionRows = (
    label: string,
    ids: string[],
    all: CollectionView[],
  ): AgentOperationRow[] => [
    {
      label,
      values: ids.map(
        (id) => stripUnsafeText(all.find((collection) => collection.id === id)?.name ?? "") || id,
      ),
    },
  ];

  const generate = async (args: GenerateArgs): Promise<string> => {
    const [options] = await passwordGenerationService.enforcePasswordGeneratorPoliciesOnOptions(
      args.passphrase
        ? {
            type: "passphrase",
            numWords: args.words,
            wordSeparator: args.separator,
            capitalize: args.capitalize,
            includeNumber: false,
          }
        : {
            type: "password",
            length: args.length,
            uppercase: args.uppercase > 0,
            minUppercase: args.uppercase,
            lowercase: args.lowercase > 0,
            minLowercase: args.lowercase,
            number: args.number > 0,
            minNumber: args.number,
            special: args.special > 0,
            minSpecial: args.special,
          },
    );
    return passwordGenerationService.generatePassword(options);
  };

  const generationLabel = (args: GenerateArgs) => {
    const description = describeGeneration(args);
    return description.kind === "passphrase"
      ? t("agentAccessGeneratedPassphrase", String(description.words))
      : t("agentAccessGeneratedPassword", String(description.length));
  };

  /** Sets only what was asked for. A generated password is passed in, never part of `changes`. */
  const applyChanges = (view: CipherView, changes: ItemChanges, generated?: string) => {
    if (changes.name !== undefined) {
      view.name = changes.name;
    }
    if (changes.notes !== undefined) {
      view.notes = changes.notes ?? undefined;
    }
    if (changes.favorite !== undefined) {
      view.favorite = changes.favorite;
    }
    if (changes.folderId !== undefined) {
      view.folderId = changes.folderId ?? undefined;
    }
    if (changes.reprompt !== undefined) {
      view.reprompt = changes.reprompt ? CipherRepromptType.Password : CipherRepromptType.None;
    }
    for (const spec of ITEM_FIELD_SPECS) {
      const value = changes.values[fieldPath(spec)];
      if (value !== undefined) {
        const target = view[spec.section] as unknown as Record<string, unknown>;
        target[spec.key] = value ?? undefined;
      }
    }
    if (generated !== undefined && view.login != null) {
      view.login.password = generated;
    }
    if (changes.uris !== undefined && view.login != null) {
      const existing = view.login.uris ?? [];
      view.login.uris = changes.uris.map((uri) => {
        const kept = existing.find((candidate) => candidate.uri === uri);
        const next = new LoginUriView();
        next.uri = uri;
        next.match = kept?.match;
        return next;
      });
    }
    for (const input of changes.fields ?? []) {
      view.fields ??= [];
      const current = view.fields.find(
        (field) => field.name === input.name && field.type !== FieldType.Linked,
      );
      const field = current ?? new FieldView();
      field.name = input.name;
      field.value = input.value;
      field.type = input.type;
      if (current == null) {
        view.fields.push(field);
      }
    }
  };

  /**
   * One row per change. A secret is only ever the value the agent supplied, masked; what the item
   * holds now is never read out. Non-secret fields show what they were and what they become.
   */
  const changeRows = async (
    changes: ItemChanges,
    current: CipherView | undefined,
    userId: UserId,
  ): Promise<AgentOperationRow[]> => {
    const rows: AgentOperationRow[] = [];
    const before = (value: string | undefined | null) => shown(value) || t("agentAccessValueEmpty");
    const change = (label: string, was: string | undefined | null, now: string | null) => {
      const next = now == null || now === "" ? t("agentAccessValueCleared") : stripUnsafeText(now);
      rows.push(
        current == null
          ? { label, value: next, fromAgent: true }
          : { label, before: before(was), after: next, fromAgent: true },
      );
    };
    const secret = (label: string, value: string | null) => {
      rows.push(
        value == null || value === ""
          ? { label, value: t("agentAccessValueCleared") }
          : { label, value, masked: true, fromAgent: true },
      );
    };

    if (changes.name !== undefined) {
      change(t("name"), current?.name, changes.name);
    }
    for (const spec of ITEM_FIELD_SPECS) {
      const value = changes.values[fieldPath(spec)];
      if (value === undefined) {
        continue;
      }
      if (spec.secret) {
        secret(t(spec.label), value);
      } else {
        const old = (current?.[spec.section] as unknown as Record<string, string> | undefined)?.[
          spec.key
        ];
        change(t(spec.label), old, value);
      }
    }
    if (changes.generatePassword !== undefined) {
      rows.push({ label: t("password"), value: generationLabel(changes.generatePassword) });
    }
    if (changes.uris !== undefined) {
      const describe = (uri: string) =>
        describeUri(uri, {
          nonAscii: t("agentAccessUriNonAscii"),
          userinfo: t("agentAccessUriUserinfo"),
        });
      const list = (uris: string[]) =>
        uris.length > 0 ? uris.map(describe) : [t("agentAccessValueCleared")];
      if (current != null) {
        const old = (current.login?.uris ?? []).map((uri) => uri.uri ?? "");
        rows.push({
          label: `${t("website")} (${t("agentAccessValueCurrent")})`,
          values: old.length > 0 ? old.map(describe) : [t("agentAccessValueEmpty")],
        });
      }
      rows.push({
        label: current == null ? t("website") : `${t("website")} (${t("agentAccessValueNew")})`,
        values: list(changes.uris),
        fromAgent: true,
      });
    }
    if (changes.notes !== undefined) {
      secret(t("notes"), changes.notes);
    }
    for (const field of changes.fields ?? []) {
      const exists = current?.fields?.some((candidate) => candidate.name === field.name) ?? false;
      rows.push(
        row(
          t(exists ? "agentAccessRowFieldUpdated" : "agentAccessRowFieldAdded"),
          field.name,
          true,
        ),
        field.type === FieldType.Hidden
          ? {
              label: t("agentAccessRowFieldValue"),
              value: field.value,
              masked: true,
              fromAgent: true,
            }
          : row(t("agentAccessRowFieldValue"), field.value, true),
      );
    }
    if (changes.folderId !== undefined) {
      change(
        t("folder"),
        current == null ? undefined : await folderName(current.folderId, userId),
        changes.folderId == null ? null : await folderName(changes.folderId, userId),
      );
    }
    if (changes.favorite !== undefined) {
      change(
        t("favorite"),
        current == null ? undefined : t(current.favorite ? "yes" : "no"),
        t(changes.favorite ? "yes" : "no"),
      );
    }
    if (changes.reprompt !== undefined) {
      change(
        t("passwordPrompt"),
        current == null ? undefined : t(reprompts(current) ? "yes" : "no"),
        t(changes.reprompt ? "yes" : "no"),
      );
    }
    return rows;
  };

  /**
   * Called after the write is committed. A scan hit here is a coincidence of text, such as a name
   * that equals a custom field value, so the result drops the name instead of reporting an error
   * for a change that was saved.
   */
  const committed = (result: object, minimal: object, secrets: Iterable<string>): object => {
    try {
      assertNoSecrets(JSON.stringify(result), secrets);
      return result;
    } catch (error) {
      if (error instanceof AgentSecretLeakError) {
        return { ...minimal, note: SAVED_WITHOUT_NAME_NOTE };
      }
      throw error;
    }
  };

  const resultOf = (cipher: CipherView, extraSecrets: string[] = []) => {
    const summary = projectCipherSummary(cipher);
    return committed(
      {
        item: {
          id: cipher.id,
          name: shown(cipher.name),
          type: summary.type,
          revisionDate: summary.revisionDate,
        },
      },
      { item: { id: cipher.id, revisionDate: summary.revisionDate } },
      [...cipherSecrets(cipher), ...extraSecrets],
    );
  };

  /** What the agent sent that the result must never repeat. */
  const suppliedSecrets = (changes: ItemChanges): string[] => {
    const values: (string | null | undefined)[] = [changes.notes];
    for (const spec of ITEM_FIELD_SPECS) {
      if (spec.secret) {
        values.push(changes.values[fieldPath(spec)]);
      }
    }
    for (const field of changes.fields ?? []) {
      values.push(field.value);
    }
    return values.filter((value): value is string => value != null);
  };

  /** The result names the item, so refuse a name that would trip the scan before anything is saved. */
  const assertNameIsNotASecret = (changes: ItemChanges) => {
    if (changes.name !== undefined) {
      try {
        assertNoSecrets(JSON.stringify({ name: shown(changes.name) }), suppliedSecrets(changes));
      } catch (error) {
        if (error instanceof AgentSecretLeakError) {
          throw new AgentOperationRefusedError(
            "the name matches a value sent with it; use a different name",
          );
        }
        throw error;
      }
    }
  };

  /** Personal items are not allowed under this policy, as in the vault form and the command line. */
  const assertPersonalOwnershipAllowed = async (userId: UserId) => {
    if (
      await firstValueFrom(
        policyService.policyAppliesToUser$(PolicyType.OrganizationDataOwnership, userId),
      )
    ) {
      throw new AgentOperationRefusedError(
        "an organization policy requires items to belong to the organization",
      );
    }
  };

  const createItem: AgentOperation<CreateItemArgs> = {
    name: "create_item",
    tier: "write",
    requiresUnlock: true,
    unlockMessages,
    validate: validateCreateItem,
    execute: async ({ type, changes }, context) => {
      const userId = requireUser(context.userId);
      if ((await restrictedTypes()).some((entry) => entry.cipherType === TYPE_CIPHER[type])) {
        throw new AgentOperationRefusedError("an organization policy blocks this item type");
      }
      await assertPersonalOwnershipAllowed(userId);
      assertNameIsNotASecret(changes);
      const rows: AgentOperationRow[] = [
        { label: t("type"), value: t(TYPE_LABELS[type]) },
        ...(await changeRows(changes, undefined, userId)),
        {
          kind: "consequence",
          label: t("agentAccessRowChange"),
          value: t("agentAccessChangeCreateItem"),
        },
      ];
      await approveOnce(context, {
        summary: { severity: "info", title: t("agentAccessCreateItemTitle"), rows },
      });

      const view = new CipherView();
      view.type = TYPE_CIPHER[type];
      view.name = changes.name as string;
      view.login = type === "login" ? new LoginView() : (undefined as never);
      view.card = type === "card" ? new CardView() : (undefined as never);
      view.identity = type === "identity" ? new IdentityView() : (undefined as never);
      view.secureNote = type === "note" ? new SecureNoteView() : (undefined as never);
      const generated =
        changes.generatePassword === undefined
          ? undefined
          : await generate(changes.generatePassword);
      applyChanges(view, changes, generated);
      const created = await untilCancelled(cipherService.createWithServer(view, userId), context);
      return resultOf(created, generated == null ? [] : [generated]);
    },
  };

  /** Throws unless the item can be edited by an agent. */
  const assertEditable = async (cipher: CipherView, changes: ItemChanges, userId: UserId) => {
    if (cipher.isDeleted) {
      throw new AgentOperationRefusedError("the item is in the trash");
    }
    refuseArchived(cipher);
    const type = TYPE_NAMES[cipher.type];
    if (type == null) {
      throw new AgentOperationRefusedError("this item type cannot be edited by an agent");
    }
    if (
      !cipher.viewPassword ||
      !(await firstValueFrom(cipherAuthorizationService.canEditCipher$(cipher)))
    ) {
      throw new AgentOperationRefusedError("the user cannot edit this item");
    }
    if (cipher.organizationId == null) {
      await assertPersonalOwnershipAllowed(userId);
    }
    for (const section of sectionsOf(changes)) {
      if (section !== SECTION_OF_TYPE[type]) {
        throw new AgentOperationArgumentError(`${section} does not apply to a ${type} item`);
      }
    }
  };

  const editItem: AgentOperation<EditItemArgs> = {
    name: "edit_item",
    tier: "write",
    requiresUnlock: true,
    unlockMessages,
    validate: validateEditItem,
    execute: async ({ id, changes }, context) => {
      const userId = requireUser(context.userId);
      const current = await loadItem(id, userId);
      await assertEditable(current, changes, userId);
      assertNameIsNotASecret(changes);
      const needsPrompt = reprompts(current);
      await approveOnce(context, {
        summary: {
          severity: "info",
          title: t("agentAccessEditItemTitle"),
          reprompts: needsPrompt,
          rows: [
            row(t("name"), current.name),
            { label: t("type"), value: t(TYPE_LABELS[TYPE_NAMES[current.type] as ItemTypeName]) },
            ...(await contextRows(current, userId)),
            ...(await changeRows(changes, current, userId)),
            {
              kind: "consequence",
              label: t("agentAccessRowChange"),
              value: t("agentAccessChangeEditItem"),
            },
          ],
        },
        reprompt: needsPrompt ? current : undefined,
      });

      const latest = await reload(current, userId);
      await assertEditable(latest, changes, userId);
      const generated =
        changes.generatePassword === undefined
          ? undefined
          : await generate(changes.generatePassword);
      const edited = CipherView.fromJSON(JSON.parse(JSON.stringify(latest))) as CipherView;
      applyChanges(edited, changes, generated);
      const saved = await untilCancelled(
        cipherService.updateWithServer(edited, userId, latest),
        context,
      );
      return resultOf(saved, generated == null ? [] : [generated]);
    },
  };

  const deleteOperation: AgentOperation<DeleteArgs> = {
    name: "delete",
    tier: "delete",
    requiresUnlock: true,
    unlockMessages,
    validate: validateDelete,
    execute: async ({ object, id }, context) => {
      const userId = requireUser(context.userId);
      if (object === "folder") {
        const folders = await firstValueFrom(folderService.folderViews$(userId));
        const folder = folders.find((candidate) => candidate.id === id);
        if (folder == null) {
          throw new AgentOperationNotFoundError("no such folder");
        }
        const revision = folder.revisionDate?.getTime();
        const inside = (await firstValueFrom(cipherService.cipherListViews$(userId))).filter(
          (view) => view.folderId === id,
        ).length;
        await approveOnce(context, {
          summary: {
            severity: "danger",
            title: t("agentAccessDeleteFolderTitle"),
            rows: [
              row(t("agentAccessRowFolderName"), folder.name),
              row(t("agentAccessRowItemsFound"), String(inside)),
              {
                kind: "consequence",
                label: t("agentAccessRowChange"),
                value: t("agentAccessChangeDeleteFolder"),
              },
            ],
          },
        });
        const latest = (await firstValueFrom(folderService.folderViews$(userId))).find(
          (candidate) => candidate.id === id,
        );
        if (latest == null || latest.revisionDate?.getTime() !== revision) {
          throw new AgentOperationRefusedError("the folder changed while the request waited");
        }
        await untilCancelled(folderApiService.delete(id, userId), context);
        return { deleted: { object: "folder", id, name: shown(folder.name) } };
      }

      const cipher = await loadItem(id, userId);
      if (cipher.isDeleted) {
        throw new AgentOperationRefusedError("the item is already in the trash");
      }
      refuseArchived(cipher);
      if (!(await firstValueFrom(cipherAuthorizationService.canDeleteCipher$(cipher)))) {
        throw new AgentOperationRefusedError("the user cannot delete this item");
      }
      const needsPrompt = reprompts(cipher);
      await approveOnce(context, {
        summary: {
          severity: "danger",
          title: t("agentAccessDeleteItemTitle"),
          reprompts: needsPrompt,
          rows: [
            row(t("name"), cipher.name),
            { label: t("type"), value: projectCipherSummary(cipher).type },
            ...(await contextRows(cipher, userId)),
            {
              kind: "consequence",
              label: t("agentAccessRowChange"),
              value: t("agentAccessChangeDeleteItem"),
            },
          ],
        },
        reprompt: needsPrompt ? cipher : undefined,
      });
      await reload(cipher, userId);
      await untilCancelled(cipherService.softDeleteWithServer(id, userId), context);
      return committed(
        { deleted: { object: "item", id, name: shown(cipher.name), trashed: true } },
        { deleted: { object: "item", id, trashed: true } },
        cipherSecrets(cipher),
      );
    },
  };

  const restore: AgentOperation<RestoreArgs> = {
    name: "restore",
    tier: "write",
    requiresUnlock: true,
    unlockMessages,
    validate: validateRestore,
    execute: async ({ id }, context) => {
      const userId = requireUser(context.userId);
      const cipher = await loadItem(id, userId);
      if (!cipher.isDeleted) {
        throw new AgentOperationRefusedError("the item is not in the trash");
      }
      if (!(await firstValueFrom(cipherAuthorizationService.canRestoreCipher$(cipher)))) {
        throw new AgentOperationRefusedError("the user cannot restore this item");
      }
      await approveOnce(context, {
        summary: {
          severity: "info",
          title: t("agentAccessRestoreItemTitle"),
          rows: [
            row(t("name"), cipher.name),
            { label: t("type"), value: projectCipherSummary(cipher).type },
            ...(await contextRows(cipher, userId)),
            {
              kind: "consequence",
              label: t("agentAccessRowChange"),
              value: t("agentAccessChangeRestoreItem"),
            },
          ],
        },
      });
      await reload(cipher, userId);
      await untilCancelled(cipherService.restoreWithServer(id, userId), context);
      return resultOf(await loadItem(id, userId));
    },
  };

  /** Everything that must hold for a move, checked again after the approval. */
  const checkMove = async ({ itemId, organizationId, collectionIds }: MoveArgs, userId: UserId) => {
    const cipher = await loadItem(itemId, userId);
    if (cipher.isDeleted) {
      throw new AgentOperationRefusedError("the item is in the trash");
    }
    refuseArchived(cipher);
    if (cipher.organizationId != null) {
      throw new AgentOperationRefusedError("the item already belongs to an organization");
    }
    if (!(await firstValueFrom(cipherAuthorizationService.canEditCipher$(cipher)))) {
      throw new AgentOperationRefusedError("the user cannot move this item");
    }
    const organization = await organizationFor(organizationId, userId);
    const blocked = (await restrictedTypes()).find((entry) => entry.cipherType === cipher.type);
    if (blocked != null && !blocked.allowViewOrgIds.includes(organization.id)) {
      throw new AgentOperationRefusedError("an organization policy blocks this item type");
    }
    const collections = await targetCollections(collectionIds, organization, userId);
    return { cipher, organization, collections };
  };

  /** Members and groups that reach any of the collections, counted once each. */
  const accessLabel = async (
    organization: Organization,
    collections: CollectionView[],
  ): Promise<string> => {
    if (!organization.canViewAllCollections) {
      return t("agentAccessAccessUnknown");
    }
    const details = await apiService.getManyCollectionsWithAccessDetails(organization.id);
    const ids = new Set(collections.map((collection) => collection.id));
    const members = new Set<string>();
    const groups = new Set<string>();
    const found = details.data.filter((candidate) => ids.has(candidate.id));
    if (found.length !== ids.size) {
      return t("agentAccessAccessUnknown");
    }
    for (const entry of found) {
      entry.users.forEach((user) => members.add(user.id));
      entry.groups.forEach((group) => groups.add(group.id));
    }
    return t("agentAccessAccessCounts", String(members.size), String(groups.size));
  };

  const move: AgentOperation<MoveArgs> = {
    name: "move",
    tier: "write",
    requiresUnlock: true,
    unlockMessages,
    validate: validateMove,
    execute: async (args, context) => {
      const userId = requireUser(context.userId);
      const { cipher, organization, collections } = await checkMove(args, userId);
      const needsPrompt = reprompts(cipher);
      const organizationName = shown(organization.name) || organization.id;
      await approveOnce(context, {
        summary: {
          severity: "warn",
          title: t("agentAccessMoveItemTitle"),
          reprompts: needsPrompt,
          confirmText: organizationName,
          rows: [
            row(t("name"), cipher.name),
            row(t("organization"), organizationName),
            ...collectionRows(
              t("collections"),
              collections.map((collection) => collection.id),
              collections,
            ),
            row(t("agentAccessRowAccess"), await accessLabel(organization, collections)),
            {
              kind: "consequence",
              label: t("agentAccessRowChange"),
              value: t("agentAccessChangeMove"),
            },
          ],
        },
        reprompt: needsPrompt ? cipher : undefined,
      });

      const latest = await checkMove(args, userId);
      if (revisionOf(latest.cipher) !== revisionOf(cipher)) {
        throw new AgentOperationRefusedError("the item changed while the request waited");
      }
      await untilCancelled(
        cipherService.shareWithServer(
          latest.cipher,
          organization.id,
          args.collectionIds,
          userId,
          latest.cipher,
        ),
        context,
      );
      return resultOf(await loadItem(args.itemId, userId));
    },
  };

  const checkCollections = async (
    { itemId, organizationId, collectionIds }: MoveArgs,
    userId: UserId,
  ) => {
    const cipher = await loadItem(itemId, userId);
    if (cipher.isDeleted) {
      throw new AgentOperationRefusedError("the item is in the trash");
    }
    refuseArchived(cipher);
    if (cipher.organizationId !== organizationId) {
      throw new AgentOperationRefusedError("the item does not belong to that organization");
    }
    if (!cipher.canAssignToCollections) {
      throw new AgentOperationRefusedError("the user cannot change this item's collections");
    }
    const organization = await organizationFor(organizationId, userId);
    const collections = await targetCollections(collectionIds, organization, userId);
    return { cipher, organization, collections };
  };

  const editItemCollections: AgentOperation<MoveArgs> = {
    name: "edit_item_collections",
    tier: "write",
    requiresUnlock: true,
    unlockMessages,
    validate: validateEditItemCollections,
    execute: async (args, context) => {
      const userId = requireUser(context.userId);
      const { cipher, organization } = await checkCollections(args, userId);
      const before = cipher.collectionIds ?? [];
      const all = await firstValueFrom(collectionService.decryptedCollections$(userId));
      // Collections the user cannot see stay as they are, so a change never drops them.
      const unseen = before.filter((id) => !all.some((collection) => collection.id === id));
      const finalIds = [...args.collectionIds, ...unseen];
      const added = args.collectionIds.filter((id) => !before.includes(id));
      const removed = before.filter((id) => !finalIds.includes(id));
      if (added.length === 0 && removed.length === 0) {
        throw new AgentOperationArgumentError("the item is already in exactly these collections");
      }
      for (const id of removed) {
        if (!all.find((collection) => collection.id === id)?.canEditItems(organization)) {
          throw new AgentOperationRefusedError("the user cannot remove a collection from the item");
        }
      }
      const kept = args.collectionIds.filter((id) => before.includes(id));
      const organizationName = shown(organization.name) || organization.id;
      const rows: AgentOperationRow[] = [
        row(t("name"), cipher.name),
        row(t("organization"), organizationName),
        row(t("folder"), await folderName(cipher.folderId, userId)),
        row(t("agentAccessRowItemId"), cipher.id),
      ];
      if (added.length > 0) {
        rows.push(...collectionRows(t("agentAccessRowCollectionsAdded"), added, all));
      }
      if (removed.length > 0) {
        rows.push(...collectionRows(t("agentAccessRowCollectionsRemoved"), removed, all));
      }
      if (kept.length > 0) {
        rows.push(...collectionRows(t("agentAccessRowCollectionsKept"), kept, all));
      }
      rows.push({
        kind: "consequence",
        label: t("agentAccessRowChange"),
        value: t("agentAccessChangeCollections"),
      });
      const needsPrompt = reprompts(cipher);
      await approveOnce(context, {
        summary: {
          severity: added.length > 0 ? "warn" : "info",
          title: t("agentAccessEditCollectionsTitle"),
          reprompts: needsPrompt,
          rows,
        },
        reprompt: needsPrompt ? cipher : undefined,
      });

      const latest = await checkCollections(args, userId);
      if (revisionOf(latest.cipher) !== revisionOf(cipher)) {
        throw new AgentOperationRefusedError("the item changed while the request waited");
      }
      const sameIds = (a: string[], b: string[]) =>
        a.length === b.length && a.every((id) => b.includes(id));
      if (!sameIds(latest.cipher.collectionIds ?? [], before)) {
        throw new AgentOperationRefusedError(
          "the item's collections changed while the request waited",
        );
      }
      const stored = await cipherService.get(args.itemId, userId);
      stored.collectionIds = [
        ...args.collectionIds,
        ...(stored.collectionIds ?? []).filter(
          (id) => !all.some((collection) => collection.id === id),
        ),
      ];
      // An unassigned item is reachable only through the administrator route.
      const saved = await untilCancelled(
        latest.cipher.isUnassigned && latest.organization.canEditUnassignedCiphers
          ? cipherService.saveCollectionsWithServerAdmin(stored)
          : cipherService.saveCollectionsWithServer(stored, userId),
        context,
      );
      if (saved == null) {
        return { item: { id: args.itemId, accessLost: true } };
      }
      return resultOf(await cipherService.decrypt(saved, userId));
    },
  };

  return [
    createItem as AgentOperation,
    editItem as AgentOperation,
    deleteOperation as AgentOperation,
    restore as AgentOperation,
    move as AgentOperation,
    editItemCollections as AgentOperation,
  ];
}
