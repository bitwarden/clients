import { FormPurposeCategories } from "../constants";
import { FormContent, TargetingRulesByDomain } from "../types";

import {
  getApplicableUserTargetingRules,
  matchLayeredTargetingRulesForUrl,
  matchTargetingRulesForUrl,
} from "./targeting-rules";

const userForms: FormContent[] = [
  { category: FormPurposeCategories.AccountLogin, fields: { username: ["input#user-rule"] } },
];
const curatedForms: FormContent[] = [
  { category: FormPurposeCategories.AccountLogin, fields: { username: ["input#curated-rule"] } },
];

describe("matchLayeredTargetingRulesForUrl", () => {
  it("uses the higher-precedence layer when both layers have an entry for the host", () => {
    const result = matchLayeredTargetingRulesForUrl(
      [{ "example.com": { forms: userForms } }, { "example.com": { forms: curatedForms } }],
      "https://example.com/login",
    );

    expect(result).toBe(userForms);
  });

  it("does not merge entries for the same host across layers", () => {
    // The user entry has no rule for `/login`; the curated entry does. The user entry owns the
    // host, so the curated pathname is not consulted.
    const result = matchLayeredTargetingRulesForUrl(
      [
        { "example.com": { pathnames: { "/account": { forms: userForms } } } },
        { "example.com": { pathnames: { "/login": { forms: curatedForms } } } },
      ],
      "https://example.com/login",
    );

    expect(result).toBeNull();
  });

  it("falls through to a lower layer when a higher layer has no entry for the host", () => {
    const result = matchLayeredTargetingRulesForUrl(
      [{ "other.example": { forms: userForms } }, { "example.com": { forms: curatedForms } }],
      "https://example.com/login",
    );

    expect(result).toBe(curatedForms);
  });

  it("lets a null host entry in a higher layer blocklist the host", () => {
    const result = matchLayeredTargetingRulesForUrl(
      [{ "example.com": null }, { "example.com": { forms: curatedForms } }],
      "https://example.com/login",
    );

    expect(result).toEqual([]);
  });

  it("treats a higher-layer non-www entry as owning the www host over a lower-layer www entry", () => {
    const result = matchLayeredTargetingRulesForUrl(
      [{ "example.com": { forms: userForms } }, { "www.example.com": { forms: curatedForms } }],
      "https://www.example.com/login",
    );

    expect(result).toBe(userForms);
  });

  it("treats a higher-layer unicode entry as owning the punycode host", () => {
    const result = matchLayeredTargetingRulesForUrl(
      [{ "münchen.de": { forms: userForms } }, { "xn--mnchen-3ya.de": { forms: curatedForms } }],
      "https://xn--mnchen-3ya.de/login",
    );

    expect(result).toBe(userForms);
  });

  it("skips null layers", () => {
    const result = matchLayeredTargetingRulesForUrl(
      [null, { "example.com": { forms: curatedForms } }],
      "https://example.com/",
    );

    expect(result).toBe(curatedForms);
  });

  it("returns null when no layer has an entry for the host", () => {
    expect(
      matchLayeredTargetingRulesForUrl([null, { "other.example": null }], "https://example.com/"),
    ).toBeNull();
  });

  it("returns null for an unparseable URL", () => {
    expect(matchLayeredTargetingRulesForUrl([{ "example.com": null }], "not a url")).toBeNull();
  });
});

describe("matchTargetingRulesForUrl", () => {
  it("matches a single rule set", () => {
    const rules: TargetingRulesByDomain = { "example.com": { forms: curatedForms } };

    expect(matchTargetingRulesForUrl(rules, "https://www.example.com/")).toBe(curatedForms);
  });
});

describe("getApplicableUserTargetingRules", () => {
  const hosts: TargetingRulesByDomain = { "example.com": { forms: userForms } };

  it("returns the hosts of rules validated against the supported schema version", () => {
    expect(getApplicableUserTargetingRules({ validatedSchemaVersion: "v1", hosts })).toBe(hosts);
  });

  it("returns null for rules validated against a different schema version", () => {
    expect(getApplicableUserTargetingRules({ validatedSchemaVersion: "v2", hosts })).toBeNull();
  });

  it.each([null, undefined])("returns null when there are no user rules (%s)", (value) => {
    expect(getApplicableUserTargetingRules(value)).toBeNull();
  });
});
