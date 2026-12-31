import type AutofillField from "../models/autofill-field";
import type AutofillPageDetails from "../models/autofill-page-details";

import { classifyFields, explainField, explainFields, mostProbable } from "./classifier";
import { formWith, optionsOf, pageWith } from "./field-scoring.spec-util";
import { fillTypeFor } from "./fill-type-table";
import { FieldRole, FillType, FillTypes, FormCategories, FormCategory } from "./types";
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
const list = (label: string, options: string[], more: Partial<AutofillField> = {}) =>
  text(label, {
    type: "select-one",
    tagName: "select",
    selectInfo: optionsOf(options),
    ...more,
  });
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

    it("judges a form with a visible password by the fields that can be seen", () => {
      const page = pageWith([
        text("Email", { type: "email" }),
        password(),
        password("New password", { viewable: false }),
        password("Confirm password", { viewable: false }),
      ]);

      expect(fillTypesOf(page).slice(0, 2)).toEqual(["Login", "Login"]);
      expect(answers(page)[0].category).toBe("account-login");
    });

    it("counts a hidden password on the first of two screens", () => {
      const page = pageWith([
        text("Email", { type: "email" }),
        password("Password", { viewable: false }),
      ]);

      expect(fillTypesOf(page)[0]).toBe("Login");
    });

    it("judges a search box outside any form on its own", () => {
      const newsletter = text("Email", { type: "email", form: null });
      const page = pageWith([text("Search", { form: null }), newsletter]);

      const [search, email] = [...classifyFields(page).values()];

      expect(mostProbable(search.fillTypes)).toBe("none");
      expect(email).toEqual(classifyFields(pageWith([newsletter])).get("field-0"));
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

    it("offers nothing on the nickname of a card", () => {
      const page = pageWith([
        text("Card number"),
        text("CVV"),
        text("Nickname", { htmlName: "nickname" }),
        text("Email", { type: "email" }),
        text("Zip code"),
      ]);

      expect(fillTypesOf(page)).toEqual(["Card", "Card", "none", "Identity", "Identity"]);
    });

    it.each(["Card Customer Service Phone", "Customer support email"])(
      "offers nothing on %j, but an identity on the user's own phone",
      (label) => {
        const page = pageWith([text("Card number"), text("CVV"), text(label), text("Phone")]);

        expect(fillTypesOf(page)).toEqual(["Card", "Card", "none", "Identity"]);
      },
    );

    it.each(["Org Name", "School/District ID", "Company"])(
      "takes %j on a login for an organization, and the form still for a login",
      (label) => {
        const page = pageWith([text("Email"), text(label), password()]);

        expect(answers(page).map(({ role, fillType }) => [role, fillType])).toEqual([
          ["email", "Login"],
          ["organization", "Identity"],
          ["password", "Login"],
        ]);
      },
    );

    it("takes a district without a school for a part of an address", () => {
      const page = pageWith([text("Street address"), text("District"), text("City")]);

      expect(answers(page)[1].role).toBe("addressLevel3");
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

  describe("rows of a list", () => {
    const person = [text("Name"), text("Street address"), text("Email", { type: "email" })];
    const offersOnRow = (labels: string[], htmlName: string) => {
      const row = labels.map((label) => text(label, { htmlName }));
      return fillTypesOf(pageWith([...person, ...row])).slice(person.length);
    };

    it("offers nothing on fields that share the name of a list", () => {
      const labels = ["Name, Row 1", "Address, Row 1", "Email, Row 1"];

      expect(offersOnRow(labels, "input_11[]")).toEqual(["none", "none", "none"]);
    });

    it("keeps the offers on the form's other fields", () => {
      const row = ["Name", "Address", "Email"].map((label) => text(label, { htmlName: "rows[]" }));

      expect(fillTypesOf(pageWith([...person, ...row])).slice(0, 3)).toEqual([
        "Identity",
        "Identity",
        "Identity",
      ]);
    });

    it.each<[string, string[], string]>([
      ["only two fields share the name", ["Address", "Email"], "input_11[]"],
      ["the name is of no list", ["Name", "Address", "Email"], "field"],
      ["the name says what they hold", ["Email", "Work email", "Other email"], "email[]"],
    ])("offers identities where %s", (_, labels, htmlName) => {
      expect(new Set(offersOnRow(labels, htmlName))).toEqual(new Set(["Identity"]));
    });

    it("offers an identity where autocomplete says what the fields hold", () => {
      const row = ["name", "street-address", "email"].map((autoCompleteType) =>
        text("", { htmlName: "rows[]", autoCompleteType }),
      );

      expect(fillTypesOf(pageWith(row))).toEqual(["Identity", "Identity", "Identity"]);
    });

    it.each(["code[]", "digits[]"])(
      "offers a login on a code split over inputs named %s",
      (name) => {
        const digits = Array.from({ length: 6 }, () => text("One-time code", { htmlName: name }));

        expect(new Set(fillTypesOf(pageWith(digits)))).toEqual(new Set(["Login"]));
      },
    );
  });

  describe("words read in context", () => {
    const rolesOn = (page: AutofillPageDetails) => answers(page).map(({ role }) => role);

    it("takes the month from the longer of two phrases", () => {
      const month = list("Expiration date", [], { htmlName: "cardExpirationMonth" });

      expect(rolesOn(pageWith([text("Card number"), month, text("CVV")]))[1]).toBe(
        "cardExpirationMonth",
      );
    });

    it("takes an email address for an email, whatever its name says", () => {
      const email = text("Email address", { htmlName: "copyAddress" });

      expect(rolesOn(pageWith([text("First name"), email]))[1]).toBe("email");
    });

    it("tells the security code from the card it belongs to", () => {
      const code = text("CVV", { htmlName: "payment[credit_card][cvv]" });

      expect(rolesOn(pageWith([text("Card number"), code]))[1]).toBe("cardCvv");
    });

    it("takes a plain credit card field for the number", () => {
      expect(rolesOn(pageWith([text("Credit card"), text("CVV")]))[0]).toBe("cardNumber");
    });

    it("offers nothing on a field that asks to search for an address", () => {
      expect(fillTypesOf(pageWith([text("Search address or ID")]))).toEqual(["none"]);
    });

    it("offers nothing on a box in a checkout that only looks up an address", () => {
      const lookup = text("Start typing your address or postcode", {
        htmlName: "address-search-input",
        autoCompleteType: "off",
      });

      expect(fillTypesOf(pageWith([text("First name"), text("Last name"), lookup]))[2]).toBe(
        "none",
      );
    });

    it("still fills an address lookup in a checkout", () => {
      const lookup = text("Search for your address", {
        htmlName: "address1",
        autoCompleteType: "address-line1",
      });

      expect(rolesOn(pageWith([text("First name"), lookup, text("City")]))[1]).toBe("addressLine1");
    });

    it("does not take the start date of a policy for the expiry date of a card", () => {
      const start = text("Policy start date (MM-DD-YYYY)MM-DD-YYYY", { type: "tel" });
      const page = pageWith([text("First name"), text("Last name"), start]);

      expect(answers(page)[2].role).not.toMatch(/^card/);
      expect(fillTypesOf(page)[2]).not.toBe("Card");
    });

    it("takes a month and a year for the expiry date of a card", () => {
      const page = pageWith([text("Card number"), { placeholder: "MM / YY" }, text("CVV")]);

      expect(rolesOn(page)[1]).toBe("cardExpirationDate");
    });

    it("offers nothing on a text field that uses new-password to keep suggestions away", () => {
      const language = text("Language", { autoCompleteType: "new-password" });

      expect(fillTypesOf(pageWith([language]))).toEqual(["none"]);
    });
  });

  describe("codes", () => {
    const signUp = [
      text("Email", { type: "email" }),
      password("Password", { autoCompleteType: "new-password" }),
      password("Confirm password", { autoCompleteType: "new-password" }),
    ];
    const createAccount = formWith({ htmlAncestorHeadings: ["Create account"] });

    describe.each([null, "form"])("on a second login step (form: %s)", (form) => {
      it.each(["Verification code", "Security code", "One-time code", "Enter your code"])(
        "offers a login on %j",
        (label) => {
          expect(answers(pageWith([text(label, { form })]))[0]).toMatchObject({
            role: "oneTimeCode",
            fillType: "Login",
          });
        },
      );
    });

    it("offers a login on a code that is split over six fields", () => {
      const digits = Array.from({ length: 6 }, (_, i) =>
        text(`Digit ${i + 1}`, { htmlName: "code", maxLength: 1 }),
      );

      expect(new Set(fillTypesOf(pageWith(digits)))).toEqual(new Set(["Login"]));
    });

    it.each([
      "Class code",
      "Enter the class code that your teacher gave you at the start of the school year",
    ])("offers nothing on %j", (label) => {
      expect(fillTypesOf(pageWith([text(label)]))).toEqual(["none"]);
    });

    it.each<[string, Partial<AutofillField>]>([
      ["the email", text("Email", { type: "email" })],
      ["a hidden email", text("Email", { type: "email", viewable: false })],
      ["the phone number", text("Phone", { type: "tel" })],
    ])("offers a login on a second step that also shows %s", (_, field) => {
      expect(fillTypesOf(pageWith([field, text("Verification code")]))[1]).toBe("Login");
    });

    it("offers a login on a code beside a username and password", () => {
      const page = pageWith([text("Username"), password(), text("Verification code")]);

      expect(fillTypesOf(page)).toEqual(["Login", "Login", "Login"]);
    });

    it("does not take a sign-up form for a login because of its code", () => {
      const email = text("Email", { type: "email" });
      const page = pageWith([email, password("Create a password"), text("Verification code")]);

      expect(fillTypesOf(page)).toEqual(["AccountCreation", "AccountCreation", "none"]);
    });

    it("does not take a contact form for a login because of its code", () => {
      const message = { type: "textarea", tagName: "textarea", "label-tag": "Message" };
      const page = pageWith([text("Email", { type: "email" }), message, text("Verification code")]);

      expect(fillTypesOf(page)).toEqual(["Identity", "none", "none"]);
    });

    it.each<[string, AutofillPageDetails]>([
      [
        "contact form",
        pageWith([
          text("Your name"),
          text("Your email", { type: "email" }),
          { type: "textarea", tagName: "textarea", "label-tag": "Message" },
          text("Verification code"),
        ]),
      ],
      [
        "address form",
        pageWith([
          text("First name"),
          text("Last name"),
          text("Street address"),
          text("City"),
          text("Verification code"),
        ]),
      ],
      ["sign-up form", pageWith([...signUp, text("Verification code")], [createAccount])],
    ])("offers nothing on the code of a %s", (_, page) => {
      expect(fillTypesOf(page).at(-1)).toBe("none");
    });

    it("offers nothing on a code of something else with a plain name", () => {
      const field = { htmlName: "code", placeholder: "Enter Access Code" };

      expect(fillTypesOf(pageWith([field]))).toEqual(["none"]);
    });

    it("takes a code from an app for a one-time code", () => {
      const code = text("Enter the code from Google Authenticator", { htmlName: "code" });

      expect(answers(pageWith([code]))[0].role).toBe("oneTimeCode");
    });

    it("offers nothing on a password input for a code", () => {
      expect(fillTypesOf(pageWith([password("Verification code")]))).toEqual(["none"]);
    });

    it.each(["PIN", "Access PIN", "One-time PIN", "PIN code"])(
      "offers a login on a password input labelled %j",
      (label) => {
        const page = pageWith([text("Customer number"), password(label)]);

        expect(fillTypesOf(page)).toEqual(["Login", "Login"]);
        expect(answers(page)[1].role).toBe("password");
      },
    );

    it("offers a card on a password input for the code of a card", () => {
      const page = pageWith([text("Card number"), text("Expiry date"), password("Security code")]);

      expect(fillTypesOf(page)).toEqual(["Card", "Card", "Card"]);
    });

    it("keeps a password whose name only holds the word code", () => {
      const page = pageWith([text("Username"), password("Password", { htmlName: "code" })]);

      expect(answers(page)[1]).toMatchObject({ role: "password", fillType: "Login" });
    });
  });

  describe("the only text field beside a password", () => {
    it.each(["Student ID", "Registration number", "Customer code"])(
      "is a username when it is labelled %j",
      (label) => {
        expect(fillTypesOf(pageWith([text(label), password()]))).toEqual(["Login", "Login"]);
      },
    );

    it("is found beside a captcha", () => {
      const page = pageWith([text("Registration number"), password(), text("Enter the captcha")]);

      expect(fillTypesOf(page)).toEqual(["Login", "Login", "none"]);
    });
  });

  describe("wording of a new account", () => {
    it.each(["Create a password", "Create password", "Choose a password"])(
      "takes a form that asks to %j for a sign-up",
      (label) => {
        const page = pageWith([text("Email", { type: "email" }), password(label)]);

        expect(fillTypesOf(page)).toEqual(["AccountCreation", "AccountCreation"]);
      },
    );

    it("leaves a checkout that also offers an account a checkout", () => {
      const checkout = [text("First name"), text("Street address"), text("City"), text("Zip code")];
      const offersAccount = text("Create an account", { type: "checkbox" });

      expect(fillTypesOf(pageWith([...checkout, offersAccount])).slice(0, 4)).toEqual(
        fillTypesOf(pageWith(checkout)),
      );
    });
  });

  describe("a heading that says find", () => {
    const under = (heading: string, field: Partial<AutofillField>) =>
      answers(pageWith([field], [formWith({ htmlAncestorHeadings: [heading] })]))[0];

    it("offers a login where it is about an account", () => {
      expect(under("Let's find your account", text("Recovery email address")).fillType).toBe(
        "Login",
      );
    });

    it("stands for a search where it is about something else", () => {
      expect(under("Find a store", {}).category).toBe("search");
    });
  });

  describe("a password that is asked for twice", () => {
    const email = text("Email", { type: "email" });
    const twice = [password(), password("Password Confirm")];
    const categoriesUnder = (heading: string, fields: Partial<AutofillField>[]) =>
      new Set(
        answers(pageWith(fields, [formWith({ htmlAncestorHeadings: [heading] })])).map(
          ({ category }) => category,
        ),
      );

    it("offers a new account on a membership that is paid for", () => {
      const page = pageWith(
        [
          ...[text("First name"), text("Last name"), email, ...twice],
          ...[list("Country", []), text("State")],
        ],
        [formWith({ htmlAncestorHeadings: ["Payment"] })],
      );

      expect(fillTypesOf(page)).toEqual([
        ...["Identity", "Identity"],
        ...["AccountCreation", "AccountCreation", "AccountCreation"],
        ...["Identity", "Identity"],
      ]);
    });

    it("stands for a recovery where the heading speaks of a reset", () => {
      const fields = [password("New password"), password("Confirm password")];

      expect(categoriesUnder("Reset your password", fields)).toEqual(new Set(["account-recovery"]));
    });

    it("stands for a change where the current password is asked for as well", () => {
      const fields = [password("Current password"), ...twice];

      expect(categoriesUnder("Password", fields)).toEqual(new Set(["account-update"]));
    });
  });

  describe("recovery wording beside a field", () => {
    const beside = { "label-left": "Forgot your password?" };

    it("offers a login on a lone email", () => {
      const email = { type: "email", placeholder: "Email" };

      expect(answers(pageWith([{ ...email, ...beside }]))[0]).toMatchObject({
        category: "account-recovery",
        fillType: "Login",
      });
      expect(fillTypesOf(pageWith([email]))).toEqual(["Identity"]);
    });

    it("changes nothing on a login", () => {
      const login = (more: Partial<AutofillField>) =>
        classifyFields(pageWith([text("Username"), password("Password", more)]));

      expect(login(beside)).toEqual(login({}));
    });
  });

  describe("a new account without a password", () => {
    const names = [text("First name"), text("Last name")];
    const email = text("Email", { type: "email" });

    it("is offered on the email where the address names it", () => {
      const form = formWith({ htmlAction: "https://example.com/account/registration" });
      const fields = [...names, email, text("Phone number"), text("Zip code")];

      expect(fillTypesOf(pageWith(fields, [form]))).toEqual([
        ...["Identity", "Identity", "AccountCreation", "Identity", "Identity"],
      ]);
    });

    it("is offered on the email where the heading names it, whatever it is for", () => {
      const form = formWith({
        htmlAncestorHeadings: ["Create your account to find and book care"],
      });

      expect(fillTypesOf(pageWith([email, ...names], [form]))).toEqual([
        ...["AccountCreation", "Identity", "Identity"],
      ]);
    });

    it("is not offered on the registration for an event", () => {
      const form = formWith({ htmlAction: "https://example.com/event/registration" });

      expect(fillTypesOf(pageWith([...names, email], [form]))[2]).toBe("Identity");
    });
  });

  describe("the address of a form", () => {
    const offersAt = (path: string, fields: Partial<AutofillField>[]) =>
      fillTypesOf(pageWith(fields, [formWith({ htmlAction: `https://example.com${path}` })]));
    const email = text("Email", { type: "email" });

    it("tells a sign-up by the route of a single-page app", () => {
      const fields = [email, password()];

      expect(offersAt("/?locale=en#/sign-up", fields)).toEqual([
        "AccountCreation",
        "AccountCreation",
      ]);
      expect(offersAt("/?locale=en#sign-up", fields)).toEqual(["Login", "Login"]);
    });

    it.each(["/register", "/signup/", "/account/registration"])(
      "takes a lone email on %s for the first step of a new account",
      (path) => {
        expect(offersAt(path, [email])).toEqual(["AccountCreation"]);
      },
    );

    it.each(["/newsletter/signup", "/", "/create"])(
      "offers an identity on a lone email on %s",
      (path) => {
        expect(offersAt(path, [email])).toEqual(["Identity"]);
      },
    );

    it.each(["", "login-form"])(
      "tells a sign-up that declares a current password (id: %j)",
      (htmlID) => {
        const form = formWith({ htmlID, htmlAction: "https://example.com/signup" });
        const fields = [
          text("Email", { type: "email", htmlID: "new-account-email" }),
          text("Username", { htmlID: "new-account-username" }),
          password("Password", {
            htmlID: "new-account-password",
            autoCompleteType: "current-password",
          }),
        ];

        expect(fillTypesOf(pageWith(fields, [form]))).toEqual([
          "AccountCreation",
          "AccountCreation",
          "AccountCreation",
        ]);
      },
    );

    it("leaves a login whose heading also names signing up a login", () => {
      const form = formWith({
        htmlAction: "https://example.com/login",
        htmlAncestorHeadings: ["Log in or sign up"],
      });
      const declared = password("Password", { autoCompleteType: "current-password" });

      expect(fillTypesOf(pageWith([email, declared], [form]))).toEqual(["Login", "Login"]);
    });

    it("offers an identity on a newsletter that only its class calls a sign-up", () => {
      const form = formWith({
        htmlAction: "https://example.com/",
        htmlClass: "signup-form",
        htmlAncestorHeadings: ["Subscribe to our newsletter"],
      });

      expect(fillTypesOf(pageWith([email], [form]))).toEqual(["Identity"]);
    });
  });

  describe("the page address", () => {
    const at = (path: string, fields: Partial<AutofillField>[]): AutofillPageDetails => ({
      ...pageWith(fields.map((field): Partial<AutofillField> => ({ form: null, ...field }))),
      documentUrl: `https://example.com${path}`,
    });

    it("tells a formless login step", () => {
      expect(fillTypesOf(at("/login", [text("Email", { type: "email" })]))).toEqual(["Login"]);
    });

    it("does not count with several formless text fields", () => {
      const fields = [text("Email", { type: "email" }), text("First name")];

      expect(classifyFields(at("/login", fields))).toEqual(classifyFields(at("/", fields)));
    });
  });

  describe("dropdowns", () => {
    const numbersTo = (last: number) => Array.from({ length: last }, (_, i) => String(i + 1));

    it("takes a list of months for the month, although the label names the whole date", () => {
      const month = list("Card expiration date", numbersTo(12), { htmlName: "cc_exp_mm" });
      const page = pageWith([text("Card number"), month, text("CVV")]);

      expect(answers(page)[1]).toMatchObject({ role: "cardExpirationMonth", fillType: "Card" });
    });

    it.each<[string, Partial<AutofillField>]>([
      ["months without any text", list("", numbersTo(12))],
      ["days", list("Day", numbersTo(31))],
      ["repeat intervals", list("Repeat every", numbersTo(12))],
    ])("offers nothing on %s", (_, field) => {
      expect(fillTypesOf(pageWith([field]))).toEqual(["none"]);
    });

    it("offers nothing on a language picker that is named after countries", () => {
      const languages = ["English", "Deutsch", "Dansk", "Polski", "Svenska", "Suomi"];
      const picker = list("Select your language", languages, { htmlName: "countrySelect" });

      expect(fillTypesOf(pageWith([picker]))).toEqual(["none"]);
    });

    it("takes a list of countries in another language for the country", () => {
      const countries = [
        "Deutschland",
        "Österreich",
        "Schweiz",
        "Frankreich",
        "Italien",
        "Spanien",
      ];
      const page = pageWith([text("Straße"), text("Ort"), list("Land", countries)]);

      expect(answers(page)[2]).toMatchObject({ role: "country", fillType: "Identity" });
    });

    it("offers nothing on a question whose name says that it is in a newsletter form", () => {
      const question = list("Grower Type", [], { htmlName: "emailsignup_bestDescribesYou" });
      const page = pageWith([text("Email", { type: "email" }), question]);

      expect(fillTypesOf(page)).toEqual(["Identity", "none"]);
    });

    describe("that declare the same autocomplete value", () => {
      const declared = (label: string) => list(label, [], { autoCompleteType: "address-level1" });

      it("offers an identity on the state only, not on unrelated questions", () => {
        const page = pageWith([
          ...[text("First name"), text("Last name"), text("Street address"), text("City")],
          declared("State"),
          declared("Choose what best describes you"),
          declared("Primary growing method"),
        ]);

        const [state, ...questions] = answers(page).slice(4);
        expect(state).toMatchObject({ role: "addressLevel1", fillType: "Identity" });
        expect(questions.map(({ fillType }) => fillType)).toEqual(["none", "none"]);
      });

      it("takes both for a state if both say so", () => {
        const page = pageWith([declared("State"), declared("State")]);

        expect(answers(page).map(({ role }) => role)).toEqual(["addressLevel1", "addressLevel1"]);
      });

      it("believes the value on the only one, whatever its label", () => {
        const page = pageWith([text("City"), declared("Please choose")]);

        expect(answers(page)[1].role).toBe("addressLevel1");
      });
    });

    it("believes autocomplete about a list it does not know", () => {
      const countries = ["Tir A", "Tir B", "Tir C", "Tir D", "Tir E"];
      const field = list("Country", countries, { autoCompleteType: "country" });

      expect(answers(pageWith([text("City"), field]))[1].role).toBe("country");
    });
  });

  describe("language coverage", () => {
    it("offers a login on a login form in a language without vocabulary", () => {
      const page = pageWith([text("Användarnamn"), password("Lösenord")]);

      expect(fillTypesOf(page)).toEqual(["Login", "Login"]);
    });

    it("offers a new password on a lone field for one", () => {
      expect(fillTypesOf(pageWith([password("New password")]))).toEqual(["AccountCreation"]);
    });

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
        text("Search", { form: null }),
        password("New password", { form: "a", viewable: false }),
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

  // classifyFields takes a shorter way than explainFields. Both have to arrive at the same answer.
  describe("agrees with explainFields", () => {
    const signUpFields = [
      text("Email", { type: "email" }),
      password(),
      password("Confirm password"),
    ];
    const cardFields = [text("Card number"), text("Expiry date"), text("Security code")];

    it.each<[string, AutofillPageDetails]>([
      ["login", loginPage],
      ["sign-up", pageWith(signUpFields, [formWith({ htmlAncestorHeadings: ["Create account"] })])],
      ["card", pageWith(cardFields)],
      ["contact", contactPage],
      [
        "mixed",
        pageWith(
          [
            text("Search", { form: null }),
            ...signUpFields.map((field) => ({ ...field, form: "signUp" })),
            ...cardFields.map((field) => ({ ...field, form: "card" })),
            { form: "card" },
          ],
          [formWith({ opid: "signUp" }), formWith({ opid: "card", htmlID: "checkout" })],
        ),
      ],
    ])("on a %s page", (_, page) => {
      const classifications = classifyFields(page);
      const explanations = explainFields(page);

      expect([...classifications.keys()]).toEqual([...explanations.keys()]);
      for (const [opid, explanation] of explanations) {
        const roles = softmaxOf(explanation.roles);
        const categories = softmaxOf(explanation.categories);
        const classification = classifications.get(opid)!;

        expectClose(classification.roles, roles);
        expectClose(classification.categories, categories);
        expectClose(
          classification.fillTypes,
          Object.fromEntries(
            Object.values(FillTypes).map((fillType) => [
              fillType,
              sum(
                Object.entries(categories).flatMap(([category, ofCategory]) =>
                  Object.entries(roles)
                    .filter(
                      ([role]) =>
                        fillTypeFor(category as FormCategory, role as FieldRole) === fillType,
                    )
                    .map(([, ofRole]) => ofCategory * ofRole),
                ),
              ),
            ]),
          ),
        );
      }
    });

    function softmaxOf(scores: Record<string, { score: number }>): Record<string, number> {
      const total = sum(Object.values(scores).map(({ score }) => Math.exp(score)));
      return Object.fromEntries(
        Object.entries(scores).map(([name, { score }]) => [name, Math.exp(score) / total]),
      );
    }

    function expectClose(actual: Record<string, number>, expected: Record<string, number>) {
      expect(Object.keys(actual).sort()).toEqual(Object.keys(expected).sort());
      for (const [name, value] of Object.entries(expected)) {
        expect(actual[name]).toBeCloseTo(value, 10);
      }
    }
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
