import type AutofillField from "../models/autofill-field";
import type AutofillForm from "../models/autofill-form";

import { fieldWith, formWith, pageWith } from "./field-scoring.spec-util";
import { extractSignals, groupFields, toWords } from "./signals";
import { FieldRole, FieldSignal, FormSignal } from "./types";

/** The roles one signal speaks for, on the first of the given fields. */
function rolesOf(signal: FieldSignal, ...fields: Partial<AutofillField>[]): FieldRole[] {
  const [group] = groupFields(pageWith(fields));
  return [...extractSignals(group).fields.get(group.fields[0])![signal]].sort();
}

function formSignals(fields: Partial<AutofillField>[], form?: Partial<AutofillForm>): FormSignal[] {
  const [group] = groupFields(pageWith(fields, [formWith(form)]));
  return [...extractSignals(group).form];
}

describe("toWords", () => {
  it.each([
    ["First Name", ["first", "name"]],
    ["firstName", ["first", "name"]],
    ["first_name", ["first", "name"]],
    ["billing[first-name]", ["billing", "first", "name"]],
    ["CVVCode", ["cvv", "code"]],
    ["address1", ["address", "1"]],
    ["Mother's maiden name?", ["mother", "s", "maiden", "name"]],
    ["Straße", ["strasse"]],
    ["Kennwort ändern", ["kennwort", "andern"]],
    ["Имя пользователя", ["имя", "пользователя"]],
    ["  ", []],
  ])("splits %j", (text, words) => {
    expect(toWords(text)).toEqual(words);
  });
});

describe("extractSignals", () => {
  describe("words of a field", () => {
    it.each<[string, Partial<AutofillField>]>([
      ["label tag", { "label-tag": "First name" }],
      ["aria label", { "label-aria": "First name" }],
      ["data label", { "label-data": "First name" }],
    ])("reads the %s as a label", (_, field) => {
      expect(rolesOf("label", field)).toContain("firstName");
    });

    it.each<[string, Partial<AutofillField>]>([
      ["to the left", { "label-left": "First name" }],
      ["above", { "label-top": "First name" }],
    ])("reads the text %s when there is no label", (_, field) => {
      expect(rolesOf("label", field)).toContain("firstName");
    });

    it("ignores the text around a field that has a label", () => {
      const field = { "label-tag": "City", "label-left": "Phone" };

      expect(rolesOf("label", field)).toEqual(["addressLevel2"]);
    });

    it("ignores the text to the right, which usually belongs to the next field", () => {
      expect(rolesOf("label", { "label-right": "First name" })).toEqual([]);
    });

    it("reads the name and the id", () => {
      const field = { htmlName: "fname", htmlID: "customer_postcode" };

      expect(rolesOf("nameOrId", field)).toEqual(["firstName", "postalCode"]);
    });

    it("reads the placeholder and the title", () => {
      const field = { placeholder: "Your city", title: "Phone" };

      expect(rolesOf("placeholderOrTitle", field)).toEqual(["addressLevel2", "phone"]);
    });

    it.each(["first name", "firstname", "FirstName", "first-name", "FIRST_NAME", "first.name"])(
      "matches a phrase written as %j",
      (htmlName) => {
        expect(rolesOf("nameOrId", { htmlName })).toContain("firstName");
      },
    );

    it("does not match a word inside an unrelated one", () => {
      expect(rolesOf("label", { "label-tag": "Import island passport" })).toEqual([]);
    });

    it.each<[string, FieldRole]>([
      ["Privatadresse", "addressLine1"],
      ["Benutzerpasswort", "password"],
      ["Mobiltelefon", "phone"],
    ])("finds a word inside the joined word %s", (label, role) => {
      expect(rolesOf("label", { "label-tag": label })).toContain(role);
    });

    it.each<[string, FieldRole]>([
      ["loginpassword", "password"],
      ["customeremail", "email"],
      ["loginusername", "username"],
    ])("finds a word inside the attribute %s", (htmlName, role) => {
      expect(rolesOf("nameOrId", { htmlName })).toContain(role);
    });
  });

  describe("short words", () => {
    it("does not put a short word together from pieces", () => {
      expect(rolesOf("nameOrId", { htmlName: "size__c-c41" })).toEqual([]);
      expect(rolesOf("label", { "label-tag": "Do B" })).toEqual([]);
    });

    it.each<[string, FieldRole]>([
      ["cc", "cardNumber"],
      ["billingZIP", "postalCode"],
      ["dob", "birthdate"],
      ["cc-m", "cardExpirationMonth"],
      ["2fa", "oneTimeCode"],
    ])("still matches %j", (htmlName, role) => {
      // The card number beside it keeps a card word from being ruled out.
      const cardNumber = { "label-tag": "Card number" };

      expect(rolesOf("nameOrId", { htmlName }, cardNumber)).toContain(role);
    });
  });

  describe("the word number on its own", () => {
    it.each(["Number", "Order number", "Account Number", "Number of guests"])(
      "says nothing in %j without a card field in the group",
      (label) => {
        const field = { "label-tag": label };

        expect(rolesOf("label", field)).not.toContain("cardNumber");
        expect(rolesOf("longestMatch", field)).not.toContain("cardNumber");
      },
    );

    it("leaves the longest match to the other words of the field", () => {
      const field = { "label-tag": "Number or name" };

      expect(rolesOf("longestMatch", field)).toEqual(["cardholderName", "fullName"]);
    });

    it("means the card number beside another card field", () => {
      expect(rolesOf("label", { "label-tag": "Number" }, { "label-tag": "CVV" })).toEqual([
        "cardNumber",
      ]);
    });

    it("counts when autocomplete says that it is a card number", () => {
      const field = { "label-tag": "Number", autoCompleteType: "cc-number" };

      expect(rolesOf("label", field)).toEqual(["cardNumber"]);
    });
  });

  describe("longest match", () => {
    it.each<[string, FieldRole[]]>([
      ["Company name", ["organization"]],
      ["Email address", ["email"]],
      ["Confirm password", ["newPassword"]],
      ["Phone number", ["phone"]],
      ["Postal code", ["postalCode"]],
      ["What was the name of your first pet?", ["none"]],
      ["Name", ["cardholderName", "fullName"]],
    ])("goes to the role with the longest words in %j", (label, roles) => {
      expect(rolesOf("longestMatch", { "label-tag": label })).toEqual(roles);
    });

    it("compares all sources with each other", () => {
      const field = { "label-tag": "Name", htmlName: "company_name" };

      expect(rolesOf("longestMatch", field)).toEqual(["organization"]);
    });

    it("goes to no role when nothing matches", () => {
      expect(rolesOf("longestMatch", { "label-tag": "Xyzzy" })).toEqual([]);
    });
  });

  describe("autocomplete", () => {
    it.each<[string, FieldRole]>([
      ["username", "username"],
      ["email", "email"],
      ["current-password", "password"],
      ["new-password", "newPassword"],
      ["one-time-code", "oneTimeCode"],
      ["name", "fullName"],
      ["given-name", "firstName"],
      ["family-name", "lastName"],
      ["tel", "phone"],
      ["tel-national", "phone"],
      ["organization", "organization"],
      ["street-address", "streetAddress"],
      ["address-level2", "addressLevel2"],
      ["country-name", "country"],
      ["bday", "birthdate"],
      ["cc-number", "cardNumber"],
      ["cc-family-name", "cardholderName"],
      ["cc-csc", "cardCvv"],
      ["organization-title", "none"],
    ])("reads %s as %s", (autoCompleteType, role) => {
      expect(rolesOf("autocomplete", { autoCompleteType })).toEqual([role]);
    });

    it.each<[string, FieldRole]>([
      ["section-login current-password", "password"],
      ["billing postal-code", "postalCode"],
      ["section-a shipping street-address", "streetAddress"],
      ["home tel", "phone"],
      ["username webauthn", "username"],
      ["  CC-Number ", "cardNumber"],
    ])("finds the field name in %j", (autoCompleteType, role) => {
      expect(rolesOf("autocomplete", { autoCompleteType })).toEqual([role]);
    });

    it.each(["off", "on", "", "section-email", "billing", "toString", null])(
      "takes nothing from %j",
      (autoCompleteType) => {
        expect(rolesOf("autocomplete", { autoCompleteType })).toEqual([]);
      },
    );
  });

  describe("input type", () => {
    it("reads a password input as a current or a new password", () => {
      expect(rolesOf("passwordType", { type: "password" })).toEqual(["newPassword", "password"]);
      expect(rolesOf("passwordType", { type: "text" })).toEqual([]);
    });

    it.each<[string, FieldRole[]]>([
      ["email", ["email"]],
      ["tel", ["phone"]],
      ["text", []],
      ["password", []],
    ])("reads the type %s", (type, roles) => {
      expect(rolesOf("inputType", { type })).toEqual(roles);
    });
  });

  describe("card number nearby", () => {
    it.each<[string, Partial<AutofillField>]>([
      ["by its label", { "label-tag": "Card number" }],
      ["by autocomplete", { autoCompleteType: "cc-number" }],
    ])("speaks for the card roles a field names beside a card number known %s", (_, cardNumber) => {
      expect(rolesOf("cardNumberNearby", { "label-tag": "Name" }, cardNumber)).toEqual([
        "cardholderName",
      ]);
    });

    it("speaks for a card role that only autocomplete names", () => {
      const field = { autoCompleteType: "cc-csc" };

      expect(rolesOf("cardNumberNearby", field, { "label-tag": "Card number" })).toEqual([
        "cardCvv",
      ]);
    });

    it.each(["", "Position", "Phone"])("says nothing about a field labelled %j", (label) => {
      const fields = [{ "label-tag": label }, { "label-tag": "Card number" }];

      expect(rolesOf("cardNumberNearby", ...fields)).toEqual([]);
    });

    it("accepts a plain number beside another card field", () => {
      const fields = [{ "label-tag": "Name" }, { "label-tag": "Number" }, { "label-tag": "CVV" }];

      expect(rolesOf("cardNumberNearby", ...fields)).toEqual(["cardholderName"]);
    });

    it.each(["Number", "Phone number", "Customer number", "Gift card number"])(
      "does not take %j for a card number",
      (label) => {
        expect(
          rolesOf("cardNumberNearby", { "label-tag": "Name" }, { "label-tag": label }),
        ).toEqual([]);
      },
    );

    it("ignores a card number in another form", () => {
      const other = { "label-tag": "Card number", form: "other" };

      expect(rolesOf("cardNumberNearby", { "label-tag": "Name" }, other)).toEqual([]);
    });
  });

  describe("a group's fields", () => {
    const password = { type: "password" };

    it.each<[FormSignal, Partial<AutofillField>[]]>([
      ["noPassword", [{}]],
      ["onePassword", [{}, password]],
      ["severalPasswords", [password, password]],
    ])("counts passwords: %s", (signal, fields) => {
      const counts = ["noPassword", "onePassword", "severalPasswords"];

      expect(formSignals(fields).filter((s) => counts.includes(s))).toEqual([signal]);
    });

    it("tells a single text field from many", () => {
      expect(formSignals([{}, password])).toContain("singleTextField");
      expect(formSignals([{}, {}])).not.toContain("singleTextField");
      expect(formSignals([{}, {}, {}, {}])).not.toContain("manyTextFields");
      expect(formSignals([{}, {}, {}, {}, {}])).toContain("manyTextFields");
    });

    it("does not count checkboxes, lists and text areas as text fields", () => {
      const others = [
        { type: "checkbox" },
        { type: "select-one", tagName: "select" },
        { type: "textarea", tagName: "textarea" },
      ];

      expect(formSignals([{}, ...others])).toContain("singleTextField");
    });

    it.each<[FormSignal, Partial<AutofillField>]>([
      ["hasUsernameField", { "label-tag": "Username" }],
      ["hasCodeField", { "label-tag": "Verification code" }],
      ["hasNameFields", { "label-tag": "Last name" }],
      ["hasAddressFields", { "label-tag": "Postcode" }],
      ["hasCardFields", { "label-tag": "Card number" }],
      ["hasSearchField", { placeholder: "Search" }],
      ["hasTextArea", { type: "textarea", tagName: "textarea" }],
      ["declaresNewPassword", { type: "password", autoCompleteType: "new-password" }],
      ["declaresCurrentPassword", { type: "password", autoCompleteType: "current-password" }],
    ])("sees %s", (signal, field) => {
      expect(formSignals([field])).toContain(signal);
      expect(formSignals([{ "label-tag": "Xyzzy" }])).not.toContain(signal);
    });

    it.each([
      { "label-tag": "Current password" },
      { "label-tag": "Aktuelles Passwort" },
      { htmlName: "oldPassword" },
      { placeholder: "Existing password" },
    ])("sees declaresCurrentPassword in the words of %j", (field) => {
      expect(formSignals([{ type: "password", ...field }])).toContain("declaresCurrentPassword");
    });

    it.each(["Password", "New password", "Change password"])(
      "does not take %s for the current password",
      (label) => {
        const field = { type: "password", "label-tag": label };

        expect(formSignals([field])).not.toContain("declaresCurrentPassword");
      },
    );

    it("trusts what a field says over a contradicting autocomplete", () => {
      const field = { "label-tag": "Email", autoCompleteType: "username" };

      expect(formSignals([field])).not.toContain("hasUsernameField");
    });

    it("does not take the security code of a card for a verification code", () => {
      const fields = [{ "label-tag": "Card number" }, { "label-tag": "Security code" }];

      expect(formSignals(fields)).not.toContain("hasCodeField");
    });

    it("sees an email only when it stands alone", () => {
      const email = { "label-tag": "Email" };

      expect(formSignals([email])).toContain("hasLoneEmail");
      expect(formSignals([{ type: "email" }])).toContain("hasLoneEmail");
      expect(formSignals([email, {}])).not.toContain("hasLoneEmail");
      expect(formSignals([email, password])).not.toContain("hasLoneEmail");
    });
  });

  describe("a form's words", () => {
    it.each<[string, Partial<AutofillForm>]>([
      ["id", { htmlID: "loginForm" }],
      ["name", { htmlName: "login" }],
      ["class", { htmlClass: "form form--login" }],
      ["action", { htmlAction: "https://example.com/account/login" }],
    ])("reads the %s", (_, form) => {
      expect(formSignals([{}], form)).toContain("loginWordsInForm");
    });

    it("leaves out the site and the query of the action", () => {
      const htmlAction = "https://login.example.com/go?next=register#newsletter";

      expect(formSignals([{}], { htmlAction }).filter((s) => s.endsWith("WordsInForm"))).toEqual(
        [],
      );
    });

    it.each<[string, FormSignal]>([
      ["Log in", "loginWordsInHeading"],
      ["Create an account", "signUpWordsInHeading"],
      ["Subscribe to our newsletter", "newsletterWordsInHeading"],
      ["Search", "searchWordsInHeading"],
      ["Contact us", "contactWordsInHeading"],
      ["Payment", "paymentWordsInHeading"],
      ["Forgot your password?", "recoveryWordsInHeading"],
    ])("reads the heading %j", (heading, signal) => {
      expect(formSignals([{}], { htmlAncestorHeadings: [heading] })).toContain(signal);
    });

    it("uses the nearest heading that says something", () => {
      const htmlAncestorHeadings = ["Welcome", "Log in", "Subscribe to our newsletter"];
      const signals = formSignals([{}], { htmlAncestorHeadings });

      expect(signals).toContain("loginWordsInHeading");
      expect(signals).not.toContain("newsletterWordsInHeading");
    });
  });
});

describe("groupFields", () => {
  const opids = (page: ReturnType<typeof pageWith>) =>
    groupFields(page).map(({ fields }) => fields.map(({ opid }) => opid));

  it("groups the fields that share a form", () => {
    const page = pageWith([{ form: "a" }, { form: "b" }, { form: "a" }]);

    expect(opids(page)).toEqual([["field-0", "field-2"], ["field-1"]]);
  });

  it("groups all fields outside a form together", () => {
    const page = pageWith([{ form: null }, { form: "a" }, { form: undefined }, { form: "" }]);

    expect(opids(page)).toEqual([["field-0", "field-2", "field-3"], ["field-1"]]);
  });

  it("reads the signals of formless fields and of fields whose form is unknown", () => {
    for (const form of [null, "unknown"]) {
      const [group] = groupFields(pageWith([{ "label-tag": "Username", form }]));

      expect(group.form).toBeUndefined();
      expect([...extractSignals(group).form]).toContain("hasUsernameField");
    }
  });

  it("copes with a field that has nothing but an opid", () => {
    const field = { opid: "bare" } as AutofillField;

    expect(() => extractSignals({ fields: [field, fieldWith()] })).not.toThrow();
  });
});
