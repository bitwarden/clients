import { parseFormsMapResource } from "./forms-map-validation";

const validForm = {
  category: "account-login",
  container: ["form#login"],
  fields: {
    username: ["input#username"],
    password: ["input#password"],
    oneTimeCode: ["input#otp", ["input#otp-0", "input#otp-1"]],
  },
  actions: {
    submit: ["button[type='submit']"],
  },
};

function parse(document: unknown, isValidSelector?: (selector: string) => boolean) {
  return parseFormsMapResource(JSON.stringify(document), { isValidSelector });
}

describe("parseFormsMapResource", () => {
  it("accepts a well-formed Forms Map document and returns its hosts", () => {
    const document: { schemaVersion: string; hosts: Record<string, unknown> } = {
      schemaVersion: "1.1.0",
      hosts: {
        "example.com": {
          forms: [validForm],
          fragments: { "#login": { forms: [validForm] }, "#help": null },
          pathnames: {
            "/account": {
              forms: [validForm],
              fragments: { "#/recover": { forms: [validForm] } },
            },
            "/legal": null,
          },
        },
        "example.com:8443": null,
        "münchen.example": { forms: [validForm] },
      },
    };

    const result = parse(document);

    expect(result).toEqual({ valid: true, rules: document.hosts });
  });

  it("accepts a document without a schemaVersion", () => {
    expect(parse({ hosts: {} })).toEqual({ valid: true, rules: {} });
  });

  it("tolerates unrecognized categories, field keys, and action keys", () => {
    const result = parse({
      hosts: {
        "example.com": {
          forms: [
            {
              category: "future-category",
              fields: { futureField: ["input#future"] },
              actions: { futureAction: ["button#future"] },
            },
          ],
        },
      },
    });

    expect(result.valid).toBe(true);
  });

  it.each([
    ["is not JSON", "{ hosts: "],
    ["is JSON but not an object", "[]"],
  ])("rejects input that %s", (_, text) => {
    expect(parseFormsMapResource(text).valid).toBe(false);
  });

  it.each([
    ["a missing hosts object", {}],
    ["a null hosts value", { hosts: null }],
    ["an array hosts value", { hosts: [] }],
    ["a non-string schemaVersion", { schemaVersion: 1, hosts: {} }],
    ["an unsupported major schemaVersion", { schemaVersion: "2.0.0", hosts: {} }],
    ["a malformed schemaVersion", { schemaVersion: "v1", hosts: {} }],
    ["a host key with a scheme", { hosts: { "https://example.com": null } }],
    ["a host key with a path", { hosts: { "example.com/login": null } }],
    ["a host key with uppercase characters", { hosts: { "Example.com": null } }],
    ["an empty host key", { hosts: { "": null } }],
    ["a host entry that is not an object", { hosts: { "example.com": [] } }],
    ["an empty host entry", { hosts: { "example.com": {} } }],
    ["an empty forms array", { hosts: { "example.com": { forms: [] } } }],
    [
      "a form without a category",
      { hosts: { "example.com": { forms: [{ fields: { username: ["input"] } }] } } },
    ],
    [
      "a form without fields",
      { hosts: { "example.com": { forms: [{ category: "account-login", fields: {} }] } } },
    ],
    [
      "a field with an empty selector array",
      {
        hosts: {
          "example.com": { forms: [{ category: "account-login", fields: { username: [] } }] },
        },
      },
    ],
    [
      "a field with an empty selector sequence",
      {
        hosts: {
          "example.com": { forms: [{ category: "account-login", fields: { username: [[]] } }] },
        },
      },
    ],
    [
      "a field with a non-string selector",
      {
        hosts: {
          "example.com": { forms: [{ category: "account-login", fields: { username: [1] } }] },
        },
      },
    ],
    [
      "an action with a selector sequence",
      {
        hosts: {
          "example.com": {
            forms: [{ ...validForm, actions: { submit: [["button#a", "button#b"]] } }],
          },
        },
      },
    ],
    [
      "a container with a selector sequence",
      {
        hosts: {
          "example.com": { forms: [{ ...validForm, container: [["form#a", "form#b"]] }] },
        },
      },
    ],
    [
      "a selector with a naked boundary combinator",
      {
        hosts: {
          "example.com": {
            forms: [{ category: "account-login", fields: { username: ["div#host >>> "] } }],
          },
        },
      },
    ],
    [
      "a pathname key without a leading slash",
      { hosts: { "example.com": { pathnames: { login: null } } } },
    ],
    ["an empty pathname entry", { hosts: { "example.com": { pathnames: { "/login": {} } } } }],
    [
      "a fragment key without a leading hash",
      { hosts: { "example.com": { fragments: { login: null } } } },
    ],
    [
      "a fragment key with whitespace",
      { hosts: { "example.com": { fragments: { "#log in": null } } } },
    ],
    [
      "a fragment entry without forms",
      { hosts: { "example.com": { fragments: { "#login": {} } } } },
    ],
  ])("rejects a document with %s", (_, document) => {
    expect(parse(document).valid).toBe(false);
  });

  describe("with a selector syntax checker", () => {
    it("checks each boundary-crossing segment independently", () => {
      const isValidSelector = jest.fn().mockReturnValue(true);

      const result = parse(
        {
          hosts: {
            "example.com": {
              forms: [
                {
                  category: "account-login",
                  fields: { username: ["iframe#frame >>> div#host >>> input#user"] },
                },
              ],
            },
          },
        },
        isValidSelector,
      );

      expect(result.valid).toBe(true);
      expect(isValidSelector.mock.calls).toEqual([["iframe#frame"], ["div#host"], ["input#user"]]);
    });

    it("rejects the document when the checker rejects a selector", () => {
      const result = parse(
        { hosts: { "example.com": { forms: [validForm] } } },
        (selector) => selector !== "input#password",
      );

      expect(result.valid).toBe(false);
    });
  });
});
