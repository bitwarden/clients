import { FieldType } from "@bitwarden/common/vault/enums";
import { isGuid } from "@bitwarden/guid";

import { allowOnly, asObject, plainText } from "./agent-arguments";
import { AgentOperationArgumentError } from "./agent-operation";
import { hasUnsafeMaskedText, stripUnsafeText } from "./agent-text";
import { GenerateArgs, validateGenerate } from "./vault-read.operations";

export const ITEM_TYPES = ["login", "note", "card", "identity"] as const;
export type ItemTypeName = (typeof ITEM_TYPES)[number];
export const isItemTypeName = (value: unknown): value is ItemTypeName =>
  ITEM_TYPES.some((itemType) => itemType === value);

export type ItemSection = "login" | "card" | "identity";

export type ItemFieldSpec = {
  section: ItemSection;
  key: string;
  /** i18n key of the row label in the dialog. */
  label: string;
  /** Shown as dots in the dialog and never echoed back. */
  secret: boolean;
};

/**
 * Every field of a login, card or identity an agent may set. A field that is not listed here
 * cannot be set, so a field added to a view later stays out of reach until someone adds it.
 */
export const ITEM_FIELD_SPECS: readonly ItemFieldSpec[] = [
  { section: "login", key: "username", label: "username", secret: false },
  { section: "login", key: "password", label: "password", secret: true },
  { section: "login", key: "totp", label: "authenticatorKey", secret: true },
  { section: "card", key: "cardholderName", label: "cardholderName", secret: false },
  { section: "card", key: "brand", label: "brand", secret: false },
  { section: "card", key: "number", label: "number", secret: true },
  { section: "card", key: "expMonth", label: "expirationMonth", secret: false },
  { section: "card", key: "expYear", label: "expirationYear", secret: false },
  { section: "card", key: "code", label: "securityCode", secret: true },
  { section: "identity", key: "title", label: "title", secret: false },
  { section: "identity", key: "firstName", label: "firstName", secret: false },
  { section: "identity", key: "middleName", label: "middleName", secret: false },
  { section: "identity", key: "lastName", label: "lastName", secret: false },
  { section: "identity", key: "username", label: "username", secret: false },
  { section: "identity", key: "company", label: "company", secret: false },
  { section: "identity", key: "ssn", label: "ssn", secret: true },
  { section: "identity", key: "passportNumber", label: "passportNumber", secret: true },
  { section: "identity", key: "licenseNumber", label: "licenseNumber", secret: true },
  { section: "identity", key: "email", label: "email", secret: false },
  { section: "identity", key: "phone", label: "phone", secret: false },
  { section: "identity", key: "address1", label: "address1", secret: false },
  { section: "identity", key: "address2", label: "address2", secret: false },
  { section: "identity", key: "address3", label: "address3", secret: false },
  { section: "identity", key: "city", label: "cityTown", secret: false },
  { section: "identity", key: "state", label: "stateProvince", secret: false },
  { section: "identity", key: "postalCode", label: "zipPostalCodeLabel", secret: false },
  { section: "identity", key: "country", label: "country", secret: false },
];

/*
 * The limits below, with the Send limits, keep the largest call of any tool within one request
 * line of 64 KiB at four bytes a character. They match the schemas in `bw_access/src/mcp.rs`.
 */
export const MAX_ITEM_NAME_LENGTH = 100;
export const MAX_FIELD_LENGTH = 150;
/** The dialog shows a non-secret value whole up to this length, so a longer one is refused. */
export const MAX_SHOWN_VALUE_LENGTH = 512;
export const MAX_NOTES_LENGTH = 2000;
export const MAX_URIS = 10;
export const MAX_CUSTOM_FIELDS = 20;
export const MAX_CUSTOM_FIELD_VALUE_LENGTH = 250;
export const MAX_COLLECTIONS = 50;

export const CUSTOM_FIELD_TYPES = {
  text: FieldType.Text,
  hidden: FieldType.Hidden,
  boolean: FieldType.Boolean,
};

export type CustomFieldInput = { name: string; value: string; type: FieldType };

/** What an agent asked to set. A null clears a value, which only an edit may ask for. */
export type ItemChanges = {
  name?: string;
  notes?: string | null;
  favorite?: boolean;
  /** Null moves the item out of its folder. */
  folderId?: string | null;
  reprompt?: boolean;
  /** Keyed by `section.key`, one entry per field of {@link ITEM_FIELD_SPECS}. */
  values: Record<string, string | null>;
  uris?: string[];
  /** Each entry replaces the custom field with the same name, or is added when there is none. */
  fields?: CustomFieldInput[];
  generatePassword?: GenerateArgs;
};

export type CreateItemArgs = { type: ItemTypeName; changes: ItemChanges };
export type EditItemArgs = { id: string; changes: ItemChanges };

export const fieldPath = (spec: Pick<ItemFieldSpec, "section" | "key">) =>
  `${spec.section}.${spec.key}`;

const COMMON_KEYS = [
  "name",
  "notes",
  "favorite",
  "folderId",
  "reprompt",
  "login",
  "card",
  "identity",
  "fields",
  "generatePassword",
];

function text(value: unknown, name: string, max: number, nullable: boolean): string | null {
  if (value === null && nullable) {
    return null;
  }
  if (typeof value !== "string" || Array.from(value).length > max) {
    throw new AgentOperationArgumentError(`${name} must be a string of at most ${max} characters`);
  }
  if (hasUnsafeMaskedText(value)) {
    throw new AgentOperationArgumentError(`${name} has control or invisible characters`);
  }
  return value;
}

/**
 * A value the dialog prints as it is saved: short enough to show whole and unchanged by
 * sanitizing, so the user never approves a value that differs from the one stored.
 */
function shownText(value: unknown, name: string, nullable: boolean): string | null {
  const checked = text(value, name, MAX_SHOWN_VALUE_LENGTH, nullable);
  if (checked !== null && stripUnsafeText(checked) !== checked) {
    throw new AgentOperationArgumentError(
      `${name} has control, invisible or surrounding space characters`,
    );
  }
  return checked;
}

function boolean(value: unknown, name: string): boolean {
  if (typeof value !== "boolean") {
    throw new AgentOperationArgumentError(`${name} must be true or false`);
  }
  return value;
}

function parseUris(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_URIS) {
    throw new AgentOperationArgumentError(`login.uris must be a list of at most ${MAX_URIS}`);
  }
  const parsed = value.map((uri) => {
    const checked = text(uri, "login.uris entry", MAX_FIELD_LENGTH, false) as string;
    if (checked.trim() === "" || /[\p{Cc}\p{Cf}]/u.test(checked)) {
      throw new AgentOperationArgumentError("login.uris entries must be plain, non-empty text");
    }
    return shownText(checked.trim(), "login.uris entry", false) as string;
  });
  // The dialog shows the list as one value, which must fit whole.
  if (parsed.join(", ").length > MAX_SHOWN_VALUE_LENGTH) {
    throw new AgentOperationArgumentError(
      `login.uris must be at most ${MAX_SHOWN_VALUE_LENGTH} characters in all`,
    );
  }
  return parsed;
}

function parseCustomFields(value: unknown): CustomFieldInput[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_CUSTOM_FIELDS) {
    throw new AgentOperationArgumentError(
      `fields must be a list of 1 to ${MAX_CUSTOM_FIELDS} entries`,
    );
  }
  const parsed = value.map((entry): CustomFieldInput => {
    const field = asObject(entry, "a fields entry");
    allowOnly(field, ["name", "value", "type"], "a fields entry");
    const typeName = field["type"] ?? "text";
    if (
      typeof typeName !== "string" ||
      !Object.prototype.hasOwnProperty.call(CUSTOM_FIELD_TYPES, typeName)
    ) {
      throw new AgentOperationArgumentError("a field type must be text, hidden or boolean");
    }
    const type = CUSTOM_FIELD_TYPES[typeName as keyof typeof CUSTOM_FIELD_TYPES];
    const fieldValue =
      type === FieldType.Text
        ? shownText(field["value"], "a field value", false)
        : text(field["value"], "a field value", MAX_CUSTOM_FIELD_VALUE_LENGTH, false);
    if (type === FieldType.Boolean && fieldValue !== "true" && fieldValue !== "false") {
      throw new AgentOperationArgumentError("a boolean field's value must be true or false");
    }
    return {
      name: plainText(field["name"], "a field name", MAX_ITEM_NAME_LENGTH),
      value: fieldValue as string,
      type,
    };
  });
  if (new Set(parsed.map((field) => field.name)).size !== parsed.length) {
    throw new AgentOperationArgumentError("a field name appears twice");
  }
  return parsed;
}

function parseChanges(args: Record<string, unknown>, editing: boolean): ItemChanges {
  const changes: ItemChanges = { values: {} };
  if (args["name"] !== undefined) {
    changes.name = plainText(args["name"], "name", MAX_ITEM_NAME_LENGTH);
  }
  if (args["notes"] !== undefined) {
    changes.notes = text(args["notes"], "notes", MAX_NOTES_LENGTH, editing);
  }
  if (args["favorite"] !== undefined) {
    changes.favorite = boolean(args["favorite"], "favorite");
  }
  if (args["reprompt"] !== undefined) {
    changes.reprompt = boolean(args["reprompt"], "reprompt");
  }
  if (args["folderId"] !== undefined) {
    const folderId = args["folderId"];
    if (folderId === null && editing) {
      changes.folderId = null;
    } else if (typeof folderId === "string" && isGuid(folderId)) {
      changes.folderId = folderId;
    } else {
      throw new AgentOperationArgumentError("folderId must be a folder id");
    }
  }

  for (const section of ["login", "card", "identity"] as const) {
    if (args[section] === undefined) {
      continue;
    }
    const object = asObject(args[section], section);
    const specs = ITEM_FIELD_SPECS.filter((spec) => spec.section === section);
    allowOnly(
      object,
      [...specs.map((spec) => spec.key), ...(section === "login" ? ["uris"] : [])],
      section,
    );
    for (const spec of specs) {
      if (object[spec.key] !== undefined) {
        changes.values[fieldPath(spec)] = spec.secret
          ? text(object[spec.key], fieldPath(spec), MAX_FIELD_LENGTH, editing)
          : shownText(object[spec.key], fieldPath(spec), editing);
      }
    }
    if (object["uris"] !== undefined) {
      changes.uris = parseUris(object["uris"]);
    }
  }

  if (args["fields"] !== undefined) {
    changes.fields = parseCustomFields(args["fields"]);
  }
  if (args["generatePassword"] !== undefined) {
    if (changes.values["login.password"] !== undefined) {
      throw new AgentOperationArgumentError("give login.password or generatePassword, not both");
    }
    changes.generatePassword = validateGenerate(
      asObject(args["generatePassword"], "generatePassword"),
    );
  }
  return changes;
}

/** The sections a set of changes touches; an item takes only the section of its own type. */
export function sectionsOf(changes: ItemChanges): Set<ItemSection> {
  const sections = new Set<ItemSection>();
  for (const path of Object.keys(changes.values)) {
    sections.add(path.split(".")[0] as ItemSection);
  }
  if (changes.uris !== undefined || changes.generatePassword !== undefined) {
    sections.add("login");
  }
  return sections;
}

export const SECTION_OF_TYPE: Record<ItemTypeName, ItemSection | undefined> = {
  login: "login",
  note: undefined,
  card: "card",
  identity: "identity",
};

export function validateCreateItem(args: Record<string, unknown>): CreateItemArgs {
  allowOnly(args, ["type", ...COMMON_KEYS], "create_item");
  const type = args["type"];
  if (!isItemTypeName(type)) {
    throw new AgentOperationArgumentError(`type must be one of ${ITEM_TYPES.join(", ")}`);
  }
  if (args["name"] === undefined) {
    throw new AgentOperationArgumentError("name is required");
  }
  const changes = parseChanges(args, false);
  const own = SECTION_OF_TYPE[type];
  for (const section of sectionsOf(changes)) {
    if (section !== own) {
      throw new AgentOperationArgumentError(`${section} does not apply to a ${type} item`);
    }
  }
  return { type, changes };
}

export function validateEditItem(args: Record<string, unknown>): EditItemArgs {
  allowOnly(args, ["id", ...COMMON_KEYS], "edit_item");
  const id = args["id"];
  if (typeof id !== "string" || !isGuid(id)) {
    throw new AgentOperationArgumentError("id must be an item id");
  }
  const changes = parseChanges(args, true);
  const { values, ...rest } = changes;
  if (
    Object.keys(values).length === 0 &&
    Object.values(rest).every((value) => value === undefined)
  ) {
    throw new AgentOperationArgumentError("edit_item needs at least one field to change");
  }
  return { id, changes };
}
