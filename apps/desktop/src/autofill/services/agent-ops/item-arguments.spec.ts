import { AgentOperationArgumentError } from "./agent-operation";
import {
  ITEM_FIELD_SPECS,
  MAX_CUSTOM_FIELD_VALUE_LENGTH,
  MAX_CUSTOM_FIELDS,
  MAX_FIELD_LENGTH,
  MAX_ITEM_NAME_LENGTH,
  MAX_NOTES_LENGTH,
  MAX_URIS,
  validateCreateItem,
  validateEditItem,
} from "./item-arguments";

const itemId = "11111111-1111-4111-8111-111111111111";
const folderId = "22222222-2222-4222-8222-222222222222";

describe("create_item arguments", () => {
  it("accepts a login with every login field", () => {
    const parsed = validateCreateItem({
      type: "login",
      name: " Mail ",
      notes: "n",
      favorite: true,
      reprompt: true,
      folderId,
      login: { username: "jane", password: "pw", totp: "seed", uris: [" https://a.test "] },
      fields: [
        { name: "pin", value: "1", type: "hidden" },
        { name: "flag", value: "true", type: "boolean" },
      ],
    });

    expect(parsed.type).toBe("login");
    expect(parsed.changes).toMatchObject({
      name: "Mail",
      notes: "n",
      favorite: true,
      reprompt: true,
      folderId,
      uris: ["https://a.test"],
      values: { "login.username": "jane", "login.password": "pw", "login.totp": "seed" },
    });
    expect(parsed.changes.fields).toHaveLength(2);
  });

  it("accepts a note, a card and an identity", () => {
    expect(validateCreateItem({ type: "note", name: "n", notes: "text" }).type).toBe("note");
    expect(
      validateCreateItem({ type: "card", name: "c", card: { number: "4111", code: "123" } }).changes
        .values,
    ).toEqual({ "card.number": "4111", "card.code": "123" });
    expect(
      validateCreateItem({ type: "identity", name: "i", identity: { ssn: "1", city: "Oslo" } })
        .changes.values,
    ).toEqual({ "identity.ssn": "1", "identity.city": "Oslo" });
  });

  it("takes generatePassword with the generator's own validation", () => {
    const parsed = validateCreateItem({
      type: "login",
      name: "x",
      generatePassword: { length: 20, special: 0 },
    });

    expect(parsed.changes.generatePassword).toMatchObject({ length: 20, special: 0 });
    expect(() =>
      validateCreateItem({ type: "login", name: "x", generatePassword: { length: 1000 } }),
    ).toThrow(AgentOperationArgumentError);
  });

  it.each([
    ["no type", { name: "x" }],
    ["an unknown type", { type: "sshKey", name: "x" }],
    ["no name", { type: "note" }],
    ["a name with a control character", { type: "note", name: "a\u0000b" }],
    ["a name that is too long", { type: "note", name: "a".repeat(101) }],
    ["an unknown argument", { type: "note", name: "x", organizationId: itemId }],
    ["an id", { type: "note", name: "x", id: itemId }],
    ["a null note", { type: "note", name: "x", notes: null }],
    ["a null login value", { type: "login", name: "x", login: { username: null } }],
    ["a null folder", { type: "note", name: "x", folderId: null }],
    ["a folder that is not an id", { type: "note", name: "x", folderId: "../x" }],
    ["a section of another type", { type: "login", name: "x", card: { number: "1" } }],
    ["a login section on a note", { type: "note", name: "x", login: { username: "u" } }],
    ["an unknown login field", { type: "login", name: "x", login: { fido2: "x" } }],
    [
      "a field that is too long",
      { type: "login", name: "x", login: { password: "a".repeat(MAX_FIELD_LENGTH + 1) } },
    ],
    ["a number as a value", { type: "login", name: "x", login: { username: 1 } }],
    [
      "a password and generatePassword",
      { type: "login", name: "x", login: { password: "a" }, generatePassword: {} },
    ],
    ["generatePassword on a card", { type: "card", name: "x", generatePassword: {} }],
    [
      "too many uris",
      { type: "login", name: "x", login: { uris: Array(MAX_URIS + 1).fill("https://a.test") } },
    ],
    ["a blank uri", { type: "login", name: "x", login: { uris: [" "] } }],
    [
      "a uri with a line break",
      { type: "login", name: "x", login: { uris: ["https://a.test\nb"] } },
    ],
    ["no custom fields in the list", { type: "note", name: "x", fields: [] }],
    [
      "too many custom fields",
      {
        type: "note",
        name: "x",
        fields: Array.from({ length: MAX_CUSTOM_FIELDS + 1 }, (_, i) => ({
          name: `f${i}`,
          value: "v",
        })),
      },
    ],
    [
      "a linked custom field",
      { type: "note", name: "x", fields: [{ name: "f", value: "v", type: "linked" }] },
    ],
    ...["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"].map((type) => [
      `the Object.prototype name ${type} as a custom field type`,
      { type: "note", name: "x", fields: [{ name: "f", value: "v", type }] },
    ]),
    [
      "a boolean field with another value",
      { type: "note", name: "x", fields: [{ name: "f", value: "yes", type: "boolean" }] },
    ],
    [
      "a repeated field name",
      {
        type: "note",
        name: "x",
        fields: [
          { name: "f", value: "1" },
          { name: "f", value: "2" },
        ],
      },
    ],
    [
      "an extra property on a custom field",
      { type: "note", name: "x", fields: [{ name: "f", value: "1", linkedId: 1 }] },
    ],
    ["a non-boolean favorite", { type: "note", name: "x", favorite: "yes" }],
  ])("rejects %s", (_, args) => {
    expect(() => validateCreateItem(args as Record<string, unknown>)).toThrow(
      AgentOperationArgumentError,
    );
  });
});

describe("edit_item arguments", () => {
  it("lets a patch clear a value with null and move an item out of its folder", () => {
    const { changes } = validateEditItem({
      id: itemId,
      notes: null,
      folderId: null,
      login: { totp: null, uris: [] },
      card: undefined,
    });

    expect(changes.notes).toBeNull();
    expect(changes.folderId).toBeNull();
    expect(changes.values).toEqual({ "login.totp": null });
    expect(changes.uris).toEqual([]);
  });

  it("does not take a type, so an item keeps the type it has", () => {
    expect(() => validateEditItem({ id: itemId, type: "card", name: "x" })).toThrow(
      AgentOperationArgumentError,
    );
  });

  it.each([
    ["no id", { name: "x" }],
    ["an id that is not a guid", { id: "../x", name: "x" }],
    ["nothing to change", { id: itemId }],
    ["an empty login section", { id: itemId, login: {} }],
    ["a null name", { id: itemId, name: null }],
    ["a name with an invisible character", { id: itemId, name: "a​b" }],
    [
      "a password and generatePassword",
      { id: itemId, login: { password: "x" }, generatePassword: {} },
    ],
    ["an unknown argument", { id: itemId, permanent: true }],
  ])("rejects %s", (_, args) => {
    expect(() => validateEditItem(args as Record<string, unknown>)).toThrow(
      AgentOperationArgumentError,
    );
  });

  it("accepts a name change alone", () => {
    expect(validateEditItem({ id: itemId, name: "New" })).toEqual({
      id: itemId,
      changes: { name: "New", values: {} },
    });
  });
});

describe("the largest item call", () => {
  // The transport reads one line of at most 64 KiB; the envelope and key names need some room.
  const MAX_REQUEST_BYTES = 64 * 1024;
  const ENVELOPE_ROOM = 1024;
  const wide = (length: number) => "\u{1F600}".repeat(length);

  const customFields = () =>
    Array.from({ length: MAX_CUSTOM_FIELDS }, (_, i) => ({
      name: `${String(i).padStart(2, "0")}${wide(MAX_ITEM_NAME_LENGTH - 2)}`,
      value: wide(MAX_CUSTOM_FIELD_VALUE_LENGTH),
      type: "hidden",
    }));

  test.each(["login", "card", "identity"] as const)(
    "a %s at every limit, in four-byte characters, is accepted and fits one request line",
    (type) => {
      const section = Object.fromEntries(
        ITEM_FIELD_SPECS.filter((spec) => spec.section === type).map((spec) => [
          spec.key,
          wide(MAX_FIELD_LENGTH),
        ]),
      );
      const args = {
        type,
        name: wide(MAX_ITEM_NAME_LENGTH),
        notes: wide(MAX_NOTES_LENGTH),
        [type]: type === "login" ? { ...section, uris: [wide(MAX_FIELD_LENGTH)] } : section,
        fields: customFields(),
      };

      expect(() => validateCreateItem(args)).not.toThrow();
      const bytes = Buffer.byteLength(JSON.stringify({ op: "create_item", args }));
      expect(bytes + ENVELOPE_ROOM).toBeLessThanOrEqual(MAX_REQUEST_BYTES);
    },
  );

  it("refuses a custom field value or notes one character over its limit", () => {
    expect(() =>
      validateCreateItem({
        type: "note",
        name: "n",
        fields: [
          { name: "a", value: "x".repeat(MAX_CUSTOM_FIELD_VALUE_LENGTH + 1), type: "hidden" },
        ],
      }),
    ).toThrow(AgentOperationArgumentError);
    expect(() =>
      validateCreateItem({ type: "note", name: "n", notes: "x".repeat(MAX_NOTES_LENGTH + 1) }),
    ).toThrow(AgentOperationArgumentError);
  });
});
