import type AutofillField from "../models/autofill-field";
import type AutofillPageDetails from "../models/autofill-page-details";

import { classifyFields, explainField, mostProbable } from "./classifier";
import { formWith, pageWith } from "./field-scoring.spec-util";
import { FieldRole, FillType, FormCategories, FormCategory } from "./types";
import { WeightTable } from "./weight-table";
import { FittedWeights } from "./weights";

/** The most probable role, category and fill type of every field, in page order. */
function answers(page: AutofillPageDetails) {
  const classifications = classifyFields(page);
  return page.fields.map(({ opid }) => {
    const { roles, categories, fillTypes } = classifications.get(opid)!;
    return {
      role: mostProbable(roles),
      category: mostProbable(categories),
      fillType: mostProbable(fillTypes),
    };
  });
}
const fillTypesOf = (page: AutofillPageDetails): FillType[] =>
  answers(page).map(({ fillType }) => fillType);

const text = (label: string, more: Partial<AutofillField> = {}): Partial<AutofillField> => ({
  "label-tag": label,
  ...more,
});
const password = (label = "Password", more: Partial<AutofillField> = {}) =>
  text(label, { type: "password", ...more });
const sum = (values: Iterable<number>) => [...values].reduce((total, value) => total + value, 0);

const loginPage = pageWith([text("Username"), password()]);
const contactPage = pageWith([
  text("First name"),
  text("Last name"),
  text("Phone"),
  text("Email", { type: "email" }),
  { type: "textarea", tagName: "textarea", "label-tag": "Message" },
]);

describe("classifyFields", () => {
  describe("classification of each field", () => {
    it.each([
      ["login", loginPage],
      ["contact", contactPage],
      ["unlabelled", pageWith([{}])],
    ])("gives probabilities that add up to 1 on a %s page", (_, page) => {
      const classifications = [...classifyFields(page).values()];

      expect(classifications).toHaveLength(page.fields.length);
      for (const { roles, categories, fillTypes } of classifications) {
        for (const probabilities of [roles, categories, fillTypes]) {
          expect(sum(Object.values(probabilities))).toBeCloseTo(1, 10);
        }
      }
    });

    it("offers a login on a plain login form", () => {
      expect(fillTypesOf(loginPage)).toEqual(["Login", "Login"]);
    });

    it("offers an identity on a newsletter email", () => {
      const form = formWith({ htmlAncestorHeadings: ["Subscribe to our newsletter"] });

      expect(fillTypesOf(pageWith([text("Email", { type: "email" })], [form]))).toEqual([
        "Identity",
      ]);
    });

    it("offers nothing on a search box", () => {
      expect(fillTypesOf(pageWith([{ htmlName: "q", placeholder: "Search" }]))).toEqual(["none"]);
    });

    it("offers an identity on contact fields without autocomplete", () => {
      expect(fillTypesOf(contactPage).slice(0, 3)).toEqual(["Identity", "Identity", "Identity"]);
    });

    it("offers nothing on a field that says nothing", () => {
      expect(fillTypesOf(pageWith([{}]))).toEqual(["none"]);
    });

    it("returns nothing for a page without fields", () => {
      expect(classifyFields(pageWith([])).size).toBe(0);
    });
  });

  describe("no signal decides alone", () => {
    it("outvotes a misleading autocomplete", () => {
      const email = { "label-tag": "Email", htmlName: "email", autoCompleteType: "username" };
      const form = formWith({ htmlAncestorHeadings: ["Subscribe to our newsletter"] });

      expect(answers(pageWith([email], [form]))[0].role).toBe("email");
    });

    it("outvotes a new-password value that is there to suppress browser autofill", () => {
      const username = text("Username", { autoCompleteType: "new-password" });

      expect(answers(pageWith([username, password()]))[0]).toMatchObject({
        role: "username",
        fillType: "Login",
      });
    });

    it("accepts a correct autocomplete on an otherwise unlabelled field", () => {
      expect(fillTypesOf(pageWith([{ autoCompleteType: "cc-number" }]))).toEqual(["Card"]);
    });

    it("never rules a role, category or fill type out", () => {
      const field = password("Password", { autoCompleteType: "current-password" });
      const classification = classifyFields(pageWith([field])).get("field-0")!;

      for (const probabilities of Object.values(classification)) {
        expect(Math.min(...Object.values(probabilities))).toBeGreaterThan(0);
      }
    });
  });

  describe("strong evidence outweighs ordinary evidence", () => {
    it("takes a password input with an unhelpful name for a password", () => {
      const page = pageWith([text("Username"), { type: "password", htmlName: "xyzzy" }]);

      expect(["password", "newPassword"]).toContain(answers(page)[1].role);
    });
  });

  describe("form context", () => {
    it("tells the same email field apart in a login form and a contact form", () => {
      const email = { ...text("Email"), type: "email" };
      const page = pageWith(
        [
          { ...email, form: "login" },
          password("Password", { form: "login" }),
          { ...email, form: "contact" },
          text("First name", { form: "contact" }),
          text("Last name", { form: "contact" }),
          { type: "textarea", tagName: "textarea", "label-tag": "Message", form: "contact" },
        ],
        [formWith({ opid: "login" }), formWith({ opid: "contact" })],
      );
      const fillTypes = fillTypesOf(page);

      expect([fillTypes[0], fillTypes[2]]).toEqual(["Login", "Identity"]);
    });

    it("judges formless fields together", () => {
      const page = pageWith([
        text("Username", { form: null }),
        password("Password", { form: null }),
      ]);

      expect(answers(page).map(({ category }) => category)).toEqual([
        "account-login",
        "account-login",
      ]);
    });

    it.each([null, "form"])("offers a login on the first of two screens (form: %s)", (form) => {
      expect(fillTypesOf(pageWith([text("Username", { form })]))).toEqual(["Login"]);
    });
  });

  describe("evidence against filling", () => {
    it.each([
      "What was the name of your first pet?",
      "What is your mother's maiden name?",
      "Enter the captcha",
      "Coupon code",
      "Gift card number",
      "Order number",
      "Number of guests",
      "Job title",
      "Company size",
      "Activation code",
    ])("offers nothing on %j", (label) => {
      expect(fillTypesOf(pageWith([text(label)]))).toEqual(["none"]);
    });

    it("offers nothing on a security question beside a login", () => {
      const page = pageWith([
        text("Username"),
        password(),
        text("What was the name of your first pet?"),
      ]);

      expect(fillTypesOf(page)).toEqual(["Login", "Login", "none"]);
    });
  });

  describe("words with a second meaning", () => {
    it("offers nothing on an order number and a job title in a contact form", () => {
      const page = pageWith([
        text("First name"),
        text("Email", { type: "email" }),
        text("Order Number", { htmlName: "order_number" }),
        text("Job Title", { htmlName: "jobtitle", autoCompleteType: "organization-title" }),
      ]);

      expect(fillTypesOf(page)).toEqual(["Identity", "Identity", "none", "none"]);
    });

    it("offers nothing on an unknown field of a card form", () => {
      const page = pageWith([text("Card number"), text("CVV"), text("Position"), {}]);

      expect(fillTypesOf(page)).toEqual(["Card", "Card", "none", "none"]);
    });

    it("reads a name whose label also says that an answer is required", () => {
      const page = pageWith([
        text("Your Name Answer required"),
        text("Your Email Answer required"),
        { type: "textarea", tagName: "textarea", "label-tag": "Message" },
      ]);

      expect(fillTypesOf(page).slice(0, 2)).toEqual(["Identity", "Identity"]);
    });
  });

  describe("language coverage", () => {
    it("offers a login on a German login form", () => {
      const page = pageWith([text("Benutzername"), password("Passwort")]);

      expect(fillTypesOf(page)).toEqual(["Login", "Login"]);
    });

    it.each<[string, FieldRole]>([
      ["Vorname", "firstName"],
      ["Nachname", "lastName"],
      ["Straße", "addressLine1"],
      ["PLZ", "postalCode"],
      ["Ort", "addressLevel2"],
      ["Bundesland", "addressLevel1"],
      ["Land", "country"],
      ["Telefonnummer", "phone"],
      ["E-Mail Adresse", "email"],
      ["Firma", "organization"],
      ["Anrede", "honorificPrefix"],
    ])("reads %s as %s", (label, role) => {
      expect(answers(pageWith([text(label)]))[0].role).toBe(role);
    });
  });

  describe("common forms", () => {
    it("offers a new account on a sign-up form", () => {
      const page = pageWith(
        [text("Email", { type: "email" }), password(), password("Confirm password")],
        [formWith({ htmlAncestorHeadings: ["Create an account"] })],
      );

      expect(fillTypesOf(page)).toEqual(["AccountCreation", "AccountCreation", "AccountCreation"]);
    });

    it("tells the current password from the new ones on a change form", () => {
      const page = pageWith([
        password("Current password"),
        password("New password"),
        password("Confirm new password"),
      ]);

      expect(answers(page).map(({ role }) => role)).toEqual([
        "password",
        "newPassword",
        "newPassword",
      ]);
    });

    it("offers a card on every field of a card form", () => {
      const page = pageWith([
        text("Name on card"),
        text("Card number"),
        text("Expiry date"),
        text("Security code"),
      ]);

      expect(answers(page).map(({ role }) => role)).toEqual([
        "cardholderName",
        "cardNumber",
        "cardExpirationDate",
        "cardCvv",
      ]);
      expect(new Set(fillTypesOf(page))).toEqual(new Set(["Card"]));
    });

    it("reads a security code without a card as a verification code", () => {
      const page = pageWith([text("Verification code")]);

      expect(answers(page)[0]).toMatchObject({ role: "oneTimeCode", fillType: "Login" });
    });
  });

  describe("what a field contains", () => {
    it("changes neither the result nor the reasons", () => {
      const empty = pageWith([text("Email"), password()]);
      const filled = pageWith([
        text("Email", { value: "card number 4111", checked: true }),
        password("Password", { value: "username" }),
      ]);

      expect(classifyFields(filled)).toEqual(classifyFields(empty));
      expect(explainField(filled, "field-0")).toEqual(explainField(empty, "field-0"));
    });

    it("is never read", () => {
      const page = pageWith([text("Email"), password()]);
      const read = jest.fn();
      for (const field of page.fields) {
        Object.defineProperty(field, "value", { get: read, enumerable: true });
      }

      classifyFields(page);
      explainField(page, "field-0");

      expect(read).not.toHaveBeenCalled();
    });
  });

  describe("same input, same answer", () => {
    const page = pageWith(
      [
        text("Email", { form: "a" }),
        password("Password", { form: "a" }),
        text("Card number", { form: "b" }),
        text("City", { form: null }),
      ],
      [formWith({ opid: "a", htmlID: "login" }), formWith({ opid: "b", htmlID: "checkout" })],
    );

    it("gives the same result for a page that went through a message", () => {
      expect(classifyFields(JSON.parse(JSON.stringify(page)))).toEqual(classifyFields(page));
    });

    it("gives the same result for a form when the page is narrowed down to it", () => {
      const whole = classifyFields(page);

      for (const form of ["a", "b", null]) {
        const fields = page.fields.filter((field) => field.form === form);
        const narrowed = classifyFields({ ...page, fields });

        expect([...narrowed.keys()]).toEqual(fields.map(({ opid }) => opid));
        for (const [opid, classification] of narrowed) {
          expect(classification).toEqual(whole.get(opid));
        }
      }
    });
  });

  it("does not overflow on very large scores", () => {
    const huge: WeightTable = {
      ...FittedWeights,
      sources: { ...FittedWeights.sources, label: 1e5 },
      forms: {
        ...FittedWeights.forms,
        search: { ...FittedWeights.forms.search, onePassword: -1e5 },
        "account-login": { ...FittedWeights.forms["account-login"], onePassword: 1e5 },
      },
    };
    const { roles, categories, fillTypes } = classifyFields(loginPage, huge).get("field-0")!;

    for (const probabilities of [roles, categories, fillTypes]) {
      expect(Object.values(probabilities).every(Number.isFinite)).toBe(true);
      expect(sum(Object.values(probabilities))).toBeCloseTo(1, 10);
    }
    expect(categories["account-login"]).toBeCloseTo(1, 10);
  });
});

describe("explainField", () => {
  const page = pageWith(
    [text("Email", { type: "email", htmlName: "email" }), password()],
    [formWith({ htmlID: "login" })],
  );

  it("lists each signal behind a role with its contribution", () => {
    const { sources, roleStart } = FittedWeights;

    expect(explainField(page, "field-0")!.roles.email).toEqual({
      score: expect.closeTo(
        roleStart.email +
          sources.label +
          sources.nameOrId +
          sources.inputType +
          sources.longestMatch,
      ),
      contributions: [
        { signal: "start", contribution: roleStart.email },
        { signal: "label", contribution: sources.label },
        { signal: "nameOrId", contribution: sources.nameOrId },
        { signal: "inputType", contribution: sources.inputType },
        { signal: "longestMatch", contribution: sources.longestMatch },
      ],
    });
  });

  it("lists each signal behind a form category with its contribution", () => {
    const login = FittedWeights.forms["account-login"];

    expect(explainField(page, "field-0")!.categories["account-login"].contributions).toEqual(
      expect.arrayContaining([
        { signal: "onePassword", contribution: login.onePassword },
        { signal: "loginWordsInForm", contribution: login.loginWordsInForm },
      ]),
    );
  });

  it("gives contributions that add up to the score, and scores that give the probabilities", () => {
    for (const { opid } of page.fields) {
      const explanation = explainField(page, opid)!;
      const classification = classifyFields(page).get(opid)!;

      for (const [scores, probabilities] of [
        [explanation.roles, classification.roles],
        [explanation.categories, classification.categories],
      ] as [
        Record<string, { score: number; contributions: { contribution: number }[] }>,
        Record<string, number>,
      ][]) {
        const total = sum(Object.values(scores).map(({ score }) => Math.exp(score)));
        for (const [name, { score, contributions }] of Object.entries(scores)) {
          expect(sum(contributions.map(({ contribution }) => contribution))).toBeCloseTo(score, 10);
          expect(Math.exp(score) / total).toBeCloseTo(probabilities[name], 10);
        }
      }
    }
  });

  it("knows nothing of a field that is not on the page", () => {
    expect(explainField(page, "elsewhere")).toBeUndefined();
  });
});

describe("mostProbable", () => {
  const even = Object.fromEntries(
    Object.values(FormCategories).map((category) => [category, 0.1]),
  ) as Record<FormCategory, number>;

  it("returns the name with the highest probability", () => {
    expect(mostProbable({ ...even, address: 0.2 })).toBe("address");
  });

  it("returns the first on a tie", () => {
    expect(mostProbable(even)).toBe(Object.keys(even)[0]);
  });
});
