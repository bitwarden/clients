import type AutofillField from "../models/autofill-field";
import type AutofillForm from "../models/autofill-form";
import type AutofillPageDetails from "../models/autofill-page-details";

import { fieldWith, formWith, optionsOf, pageWith } from "./field-scoring.spec-util";
import { extractSignals, groupFields } from "./signals";
import { FieldRole, FieldSignal, FormSignal } from "./types";
import { toWords } from "./words";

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

  describe("words inside a longer match", () => {
    it.each<[string, FieldRole[]]>([
      ["cardExpirationMonth", ["cardExpirationMonth"]],
      ["emailAddress", ["email"]],
      ["company name", ["organization"]],
    ])("counts only the longer match in %j", (htmlName, roles) => {
      expect(rolesOf("nameOrId", { htmlName }, { "label-tag": "Card number" })).toEqual(roles);
    });

    it("still counts a word that also stands on its own", () => {
      const field = { "label-tag": "Email address or your address" };

      expect(rolesOf("label", field)).toEqual(["addressLine1", "email"]);
    });

    it("keeps every role that shares the longest words", () => {
      expect(rolesOf("label", { "label-tag": "Name" })).toEqual(["cardholderName", "fullName"]);
    });
  });

  describe("general card words", () => {
    const cardNumber = { "label-tag": "Card number" };

    it.each<[string, Partial<AutofillField>]>([
      ["in the same text", { htmlName: "payment[credit_card][cvv]" }],
      ["in another text", { htmlName: "credit_card", "label-tag": "CVV" }],
      ["in autocomplete", { htmlName: "credit_card", autoCompleteType: "cc-csc" }],
    ])("say nothing about the card number beside another card value %s", (_, field) => {
      expect(rolesOf("nameOrId", field, cardNumber)).not.toContain("cardNumber");
    });

    it.each(["Credit card", "CC"])("name the card number when %j stands alone", (label) => {
      expect(rolesOf("label", { "label-tag": label }, cardNumber)).toEqual(["cardNumber"]);
    });

    it("name the card number beside a word that only may be a cardholder", () => {
      const field = { "label-tag": "Credit card", htmlName: "name" };

      expect(rolesOf("label", field, cardNumber)).toEqual(["cardNumber"]);
    });
  });

  describe("a label that asks to search", () => {
    it.each<[FieldSignal, Partial<AutofillField>]>([
      ["label", { "label-tag": "Search address or ID" }],
      ["label", { "label-tag": "Find a city" }],
      ["label", { "label-tag": "Start typing your address or postcode" }],
      ["placeholderOrTitle", { placeholder: "Search by name or email" }],
      ["placeholderOrTitle", { placeholder: "Stadt suchen, Name", title: "Suche nach Stadt" }],
    ])("speaks for a search box (%s, %j)", (signal, field) => {
      expect(rolesOf(signal, field)).toContain("searchTerm");
    });

    it.each(["Search address or ID", "Find a city", "Suche nach Stadt", "Start typing your city"])(
      "speaks for nothing else in %j",
      (label) => {
        expect(rolesOf("label", { "label-tag": label })).toEqual(["searchTerm"]);
      },
    );

    it.each(["Start address", "City (start typing)"])("is not %j", (label) => {
      expect(rolesOf("label", { "label-tag": label })).not.toContain("searchTerm");
    });

    it("needs the word to come first", () => {
      const field = { "label-tag": "Email (used to search for you)" };

      expect(rolesOf("label", field)).toContain("email");
    });

    it.each<[string, Partial<AutofillField>]>([
      ["label", { "label-tag": "Search for your address" }],
      ["placeholder", { placeholder: "Start typing your address" }],
    ])("takes a name that says search for nothing else beside such a %s", (_, field) => {
      expect(rolesOf("nameOrId", { ...field, htmlName: "search_address1" })).toEqual([
        "searchTerm",
      ]);
    });

    it("leaves a name that does not say search alone", () => {
      const field = { "label-tag": "Search for your address", htmlName: "address1" };

      expect(rolesOf("nameOrId", field)).toEqual(["addressLine1"]);
    });

    it("judges the name and the id apart", () => {
      const field = { "label-tag": "Find your address", htmlName: "address1", htmlID: "search" };

      expect(rolesOf("nameOrId", field)).toEqual(["addressLine1", "searchTerm"]);
    });

    it("leaves a name that says search alone beside another label", () => {
      const field = { "label-tag": "Address", htmlName: "search_address1" };

      expect(rolesOf("nameOrId", field)).toContain("addressLine1");
    });
  });

  describe("a date format", () => {
    it.each(["MM / YY", "MM/YYYY", "Valid until (YYYY-MM)", "MMYY", "MM/YY MM/YY"])(
      "is an expiry date in %j",
      (label) => {
        expect(rolesOf("label", { "label-tag": label })).toEqual(["cardExpirationDate"]);
      },
    );

    it.each([
      "DD/MM/YYYY",
      "YYYY-MM-DD",
      "Policy start date (MM-DD-YYYY)MM-DD-YYYY",
      "Start date DD.MM.YY",
    ])("is none with a day in %j", (label) => {
      expect(rolesOf("label", { "label-tag": label })).toEqual([]);
    });

    it("leaves the other words for an expiry date alone", () => {
      const field = { "label-tag": "Expiration date (DD/MM/YYYY)" };

      expect(rolesOf("label", field)).toEqual(["cardExpirationDate"]);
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

    it("reads new-password on a password input only", () => {
      const autoCompleteType = "new-password";

      expect(rolesOf("autocomplete", { autoCompleteType, type: "password" })).toEqual([
        "newPassword",
      ]);
      expect(rolesOf("autocomplete", { autoCompleteType, type: "text" })).toEqual([]);
    });

    it.each(["off", "on", "", "section-email", "billing", "toString", null])(
      "takes nothing from %j",
      (autoCompleteType) => {
        expect(rolesOf("autocomplete", { autoCompleteType })).toEqual([]);
      },
    );
  });

  describe("an autocomplete value on several dropdowns", () => {
    const dropdown = (label: string, more: Partial<AutofillField> = {}) => ({
      ...{ type: "select-one", tagName: "select", autoCompleteType: "address-level1" },
      ...{ "label-tag": label, ...more },
    });

    it("counts only on those whose own words name its role", () => {
      expect(rolesOf("autocomplete", dropdown("Grower type"), dropdown("State"))).toEqual([]);
      expect(rolesOf("autocomplete", dropdown("State"), dropdown("Grower type"))).toEqual([
        "addressLevel1",
      ]);
    });

    it("counts on every one of them if none names its role", () => {
      const fields = [dropdown("Grower type"), dropdown("Growing method")];

      expect(rolesOf("autocomplete", ...fields)).toEqual(["addressLevel1"]);
    });

    it.each<[string, Partial<AutofillField>]>([
      ["a text field", { "label-tag": "State", autoCompleteType: "address-level1" }],
      ["a dropdown with another value", dropdown("State", { autoCompleteType: "off" })],
      [
        "a dropdown for another address",
        dropdown("State", { autoCompleteType: "billing address-level1" }),
      ],
    ])("counts beside %s that names its role", (_, other) => {
      expect(rolesOf("autocomplete", dropdown("Grower type"), other)).toEqual(["addressLevel1"]);
    });

    it("is the same value in another case", () => {
      const state = dropdown("State", { autoCompleteType: " Address-Level1" });

      expect(rolesOf("autocomplete", dropdown("Grower type"), state)).toEqual([]);
    });
  });

  describe("input type", () => {
    it("reads a password input that says which it is as a current or a new password", () => {
      const field = { type: "password", "label-tag": "Password" };

      expect(rolesOf("passwordType", field)).toEqual(["newPassword", "password"]);
      expect(rolesOf("passwordType", { type: "text" })).toEqual([]);
    });

    it("reads the only visible password as a current one if its words say nothing", () => {
      const password = { type: "password", "label-tag": "Lösenord" };

      expect(rolesOf("passwordType", password)).toEqual(["password"]);
      expect(rolesOf("passwordType", password, { type: "password", viewable: false })).toEqual([
        "password",
      ]);
    });

    it("reads one of several passwords as either if its words say nothing", () => {
      const password = { type: "password", "label-tag": "Lösenord" };

      expect(rolesOf("passwordType", password, password)).toEqual(["newPassword", "password"]);
    });

    it.each<[string, Partial<AutofillField>]>([
      ["a code", { "label-tag": "Verification code" }],
      ["a one-time password", { "label-tag": "One-time password" }],
      ["a code in its name", { "label-tag": "PIN", htmlName: "verification_code" }],
      ["a code in autocomplete", { "label-tag": "PIN", autoCompleteType: "one-time-code" }],
    ])("reads a password input that names %s as wanting nothing", (_, field) => {
      expect(rolesOf("passwordType", { type: "password", ...field })).toEqual(["none"]);
    });

    it.each<[string, Partial<AutofillField>]>([
      ["its label", { "label-tag": "Password", htmlName: "security_code" }],
      ["its name", { "label-tag": "PIN", htmlName: "password" }],
      ["a longer phrase", { "label-tag": "New password", htmlName: "code" }],
      ["autocomplete", { "label-tag": "PIN", autoCompleteType: "current-password" }],
    ])("keeps a password that %s names, whatever else names a code", (_, field) => {
      expect(rolesOf("passwordType", { type: "password", ...field })).toEqual([
        "newPassword",
        "password",
      ]);
    });

    it.each(["PIN", "Enter your PIN", "Access PIN", "One-time PIN", "PIN code"])(
      "reads a password input labelled %j as a password",
      (label) => {
        const field = { type: "password", "label-tag": label };

        expect(rolesOf("passwordType", field)).toEqual(["newPassword", "password"]);
        expect(rolesOf("label", field)).toEqual(["password"]);
        expect(formSignals([field])).not.toContain("hasCodeField");
      },
    );

    it("keeps a password input for the security code of a card", () => {
      const code = { type: "password", "label-tag": "Security code" };

      expect(rolesOf("passwordType", code, { "label-tag": "Card number" })).not.toContain("none");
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

  describe("a code of something else", () => {
    it.each(["Class code", "Customer code", "Code of conduct", "Zip or pin"])(
      "is no one-time code in %j",
      (label) => {
        expect(rolesOf("label", { "label-tag": label })).not.toContain("oneTimeCode");
      },
    );

    it.each(["Code", "Enter your code", "Enter the 6-digit code we sent to your phone", "PIN"])(
      "is not meant by %j",
      (label) => {
        expect(rolesOf("label", { "label-tag": label })).toContain("oneTimeCode");
      },
    );

    it.each(["code", "txtCode", "code_1", "pin-input"])(
      "is not meant by the name %j",
      (htmlName) => {
        expect(rolesOf("nameOrId", { htmlName })).toContain("oneTimeCode");
      },
    );

    // Few words of a long text are about the code, so only the one before it counts there.
    it.each<[string, boolean]>([
      ["Enter the class code that your teacher gave you at the start of the school year", false],
      ["To keep your account safe we have sent a code to the address ending in 42", true],
      ["We have just sent a 6-digit code to the address that belongs to your account", true],
    ])("is judged by the word before it in %j", (label, isOneTimeCode) => {
      expect(rolesOf("label", { "label-tag": label }).includes("oneTimeCode")).toBe(isOneTimeCode);
    });

    it.each<[string, Partial<AutofillField>]>([
      ["label", { "label-tag": "Class code" }],
      ["label around it", { "label-left": "Class code" }],
      ["placeholder", { placeholder: "Enter Access Code" }],
    ])("takes the word code in the name for the same if its %s says so", (_, field) => {
      expect(rolesOf("nameOrId", { ...field, htmlName: "code" })).toEqual([]);
      expect(rolesOf("longestMatch", { ...field, htmlName: "code" })).toEqual([]);
    });

    it.each([
      "Enter the code from Google Authenticator",
      "Code for your class",
      "Verification code",
      "Enter your 6-digit code",
      "Class",
    ])("leaves the word code in the name alone beside %j", (label) => {
      const field = { "label-tag": label, htmlName: "code" };

      expect(rolesOf("nameOrId", field)).toEqual(["oneTimeCode"]);
    });

    it("leaves a longer phrase for a code in the name alone", () => {
      const field = { "label-tag": "Access code", htmlName: "otp_code" };

      expect(rolesOf("nameOrId", field)).toEqual(["oneTimeCode"]);
    });
  });

  describe("a text field beside a password", () => {
    const password = { type: "password", "label-tag": "Password" };

    it.each<[string, Partial<AutofillField>]>([
      ["a label", { "label-tag": "Student ID" }],
      ["a placeholder", { placeholder: "Student ID" }],
      ["a text beside it", { "label-left": "Student ID" }],
    ])("speaks for a username with %s", (_, field) => {
      expect(rolesOf("besidePassword", field, password)).toEqual(["username"]);
    });

    it("says nothing without a label or placeholder", () => {
      expect(rolesOf("besidePassword", { htmlName: "student_id" }, password)).toEqual([]);
    });

    it("overlooks a hidden text field, a captcha and a checkbox", () => {
      const others = [
        { "label-tag": "Region", viewable: false },
        { "label-tag": "Enter the captcha" },
        { "label-tag": "Enter the security code shown above", htmlName: "txtCaptcha" },
        { type: "checkbox", "label-tag": "Remember me" },
      ];

      expect(rolesOf("besidePassword", { "label-tag": "Student ID" }, password, ...others)).toEqual(
        ["username"],
      );
    });

    it.each<[string, Partial<AutofillField>[]]>([
      ["another text field", [password, { "label-tag": "Region" }]],
      ["two passwords", [password, password]],
      ["no password", []],
      ["a hidden password", [{ ...password, viewable: false }]],
      ["a password in another form", [{ ...password, form: "other" }]],
    ])("says nothing beside %s", (_, others) => {
      expect(rolesOf("besidePassword", { "label-tag": "Student ID" }, ...others)).toEqual([]);
    });

    it("says nothing about the captcha, the password or a hidden field", () => {
      const field = { "label-tag": "Student ID" };

      expect(rolesOf("besidePassword", { "label-tag": "Captcha" }, password)).toEqual([]);
      expect(rolesOf("besidePassword", password, field)).toEqual([]);
      expect(rolesOf("besidePassword", { ...field, viewable: false }, password)).toEqual([]);
    });
  });

  describe("words for an email on a dropdown", () => {
    const dropdown = { type: "select-one", tagName: "select" };

    it.each<[FieldSignal, Partial<AutofillField>]>([
      ["label", { "label-tag": "Email" }],
      ["nameOrId", { htmlName: "emailsignup_bestDescribesYou" }],
      ["placeholderOrTitle", { title: "Email address" }],
    ])("say nothing (%s, %j)", (signal, field) => {
      expect(rolesOf(signal, { ...dropdown, ...field })).toEqual([]);
      expect(rolesOf("longestMatch", { ...dropdown, ...field })).toEqual([]);
      expect(rolesOf(signal, field)).toEqual(["email"]);
    });

    it("leave its other words and autocomplete alone", () => {
      const field = { ...dropdown, "label-tag": "Country", htmlName: "email_country" };

      expect(rolesOf("nameOrId", field)).toEqual(["country"]);
      expect(rolesOf("autocomplete", { ...field, autoCompleteType: "email" })).toEqual(["email"]);
    });
  });

  describe("dropdown options", () => {
    const months = Array.from({ length: 12 }, (_, index) => String(index + 1));
    const dropdown = { type: "select-one", tagName: "select", selectInfo: optionsOf(months) };

    it.each<[string, Partial<AutofillField>]>([
      ["its label", { "label-tag": "Expiry month" }],
      ["its name", { htmlName: "exp_month" }],
      ["autocomplete", { autoCompleteType: "cc-exp-month" }],
    ])("speak for a role that the field names in %s", (_, field) => {
      expect(rolesOf("dropdownOptions", { ...dropdown, ...field })).toEqual([
        "cardExpirationMonth",
      ]);
    });

    it("say nothing about a role that the field does not name", () => {
      expect(rolesOf("dropdownOptions", dropdown)).toEqual([]);
      expect(rolesOf("dropdownOptions", { ...dropdown, "label-tag": "Guests" })).toEqual([]);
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

    it("counts a code that is split over several fields once", () => {
      const digits = Array.from({ length: 6 }, () => ({ htmlName: "code" }));

      expect(formSignals(digits)).toContain("singleTextField");
      expect(formSignals(digits)).not.toContain("manyTextFields");
      expect(formSignals([...digits, {}])).not.toContain("singleTextField");
    });

    describe("with hidden fields", () => {
      const hidden = { viewable: false };

      it("counts only visible fields when a password is visible", () => {
        const fields = [
          { "label-tag": "Email" },
          password,
          { ...password, ...hidden },
          { "label-tag": "Last name", ...hidden },
          { "label-tag": "Card number", ...hidden },
        ];
        const signals = formSignals(fields);

        expect(signals).toEqual(expect.arrayContaining(["onePassword", "singleTextField"]));
        expect(signals).not.toContain("hasNameFields");
        expect(signals).not.toContain("hasCardFields");
      });

      it("counts all fields when no password is visible", () => {
        const signals = formSignals([
          { "label-tag": "Email" },
          { ...password, ...hidden },
          { "label-tag": "Last name", ...hidden },
        ]);

        expect(signals).toEqual(expect.arrayContaining(["onePassword", "hasNameFields"]));
        expect(signals).not.toContain("singleTextField");
      });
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

    it("does not see declaresNewPassword on a text field", () => {
      const field = { "label-tag": "Email", autoCompleteType: "new-password" };

      expect(formSignals([field, password])).not.toContain("declaresNewPassword");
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

    describe("a code as the step of a login", () => {
      const code = { "label-tag": "Verification code" };
      const hidden = { viewable: false };

      it.each<[string, Partial<AutofillField>[]]>([
        ["alone", [code]],
        ["split over several fields", [{ htmlName: "code" }, { htmlName: "code" }]],
        ["beside the email it belongs to", [{ "label-tag": "Email" }, code]],
        ["beside a hidden password", [{ ...password, ...hidden }, code]],
        ["beside a hidden text area", [{ type: "textarea", tagName: "textarea", ...hidden }, code]],
      ])("is seen %s", (_, fields) => {
        expect(formSignals(fields)).toContain("hasCodeStep");
      });

      it.each<[string, Partial<AutofillField>[]]>([
        ["beside a visible password", [password, code]],
        ["beside a text area", [{ type: "textarea", tagName: "textarea" }, code]],
        ["on a card form", [{ "label-tag": "Card number" }, code]],
        ["without a code", [{ "label-tag": "Email" }]],
      ])("is not seen %s", (_, fields) => {
        expect(formSignals(fields)).not.toContain("hasCodeStep");
      });
    });

    it("sees an email only when it stands alone", () => {
      const email = { "label-tag": "Email" };

      expect(formSignals([email])).toContain("hasLoneEmail");
      expect(formSignals([{ type: "email" }])).toContain("hasLoneEmail");
      expect(formSignals([email, {}])).not.toContain("hasLoneEmail");
      expect(formSignals([email, password])).not.toContain("hasLoneEmail");
    });
  });

  describe("wording of a new account", () => {
    it.each<Partial<AutofillField>>([
      { type: "password", "label-tag": "Create a password" },
      { type: "password", placeholder: "Choose a password" },
      { type: "password", htmlName: "createPassword" },
      { type: "email", "label-aria": "Email for your new account" },
      { "label-tag": "Create your account with an email address" },
    ])("is seen in the words of %j", (field) => {
      expect(formSignals([field])).toContain("asksForNewAccount");
    });

    it.each<Partial<AutofillField>>([
      { type: "password", "label-tag": "Password" },
      // Also asked for when a password is changed or reset.
      { type: "password", "label-tag": "New password" },
      { type: "password", "label-tag": "Confirm password" },
      { type: "password", "label-tag": "Create a new password" },
      // An option on a checkout form.
      { type: "checkbox", "label-tag": "Create an account" },
    ])("is not seen in the words of %j", (field) => {
      expect(formSignals([field])).not.toContain("asksForNewAccount");
    });
  });

  describe("the page address", () => {
    const signalsAt = (address: Partial<AutofillPageDetails>, fields: Partial<AutofillField>[]) =>
      groupFields({ ...pageWith(fields), ...address }).map((group) => [
        ...extractSignals(group).form,
      ]);
    const login = { url: "https://example.com/login", documentUrl: "https://example.com/login" };
    const formless: Partial<AutofillField> = { "label-tag": "Email", form: null };

    it("counts for a formless group with one visible text field", () => {
      const fields = [formless, { ...formless, viewable: false }, { type: "checkbox", form: null }];

      expect(signalsAt(login, fields)[0]).toContain("loginWordsInForm");
    });

    it("is the one of the frame", () => {
      const frame = { ...login, url: "https://example.com/checkout" };

      expect(signalsAt(frame, [formless])[0]).toContain("loginWordsInForm");
    });

    it("counts by its path only", () => {
      const address = { url: "", documentUrl: "https://login.example.com/account?next=/login" };

      expect(signalsAt(address, [formless])[0]).not.toContain("loginWordsInForm");
    });

    it.each<[string, Partial<AutofillField>[]]>([
      ["with several visible text fields", [formless, formless]],
      ["without a visible text field", [{ ...formless, viewable: false }]],
      ["in a form", [{ "label-tag": "Email" }]],
    ])("does not count for fields %s", (_, fields) => {
      expect(signalsAt(login, fields)[0]).not.toContain("loginWordsInForm");
    });
  });

  describe("a password that is confirmed", () => {
    const password = { type: "password", "label-tag": "Password" };

    it.each<Partial<AutofillField>>([
      { "label-tag": "Confirm password" },
      { "label-tag": "Password Confirm" },
      { "label-tag": "Passwort wiederholen" },
      { htmlName: "new_password_confirm" },
      { placeholder: "Re-enter password" },
    ])("is seen in the words of %j", (field) => {
      expect(formSignals([password, { type: "password", ...field }])).toContain(
        "confirmsNewPassword",
      );
    });

    it.each<[string, Partial<AutofillField>[]]>([
      ["in a login beside a sign-up", [password, password]],
      ["without a first one", [{ type: "password", "label-tag": "Confirm password" }]],
      [
        "beside a text field that asks for it",
        [password, password, { "label-tag": "Confirm password" }],
      ],
      [
        "beside the current one",
        [
          { type: "password", "label-tag": "Current password" },
          password,
          { type: "password", "label-tag": "Confirm password" },
        ],
      ],
    ])("is not seen %s", (_, fields) => {
      expect(formSignals(fields)).not.toContain("confirmsNewPassword");
    });
  });

  describe("recovery wording beside a field", () => {
    const beside: Partial<AutofillField> = {
      "label-tag": "Email",
      "label-left": "Forgot your password?",
    };
    const password = { type: "password" };
    const hidden = { viewable: false };

    it.each<Partial<AutofillField>>([
      { "label-left": "Forgot your password?" },
      { "label-top": "Lost password" },
      { "label-right": "Recovery email address" },
    ])("is seen in %j", (field) => {
      expect(formSignals([field])).toContain("recoveryWordsInForm");
    });

    it.each<[string, Partial<AutofillField>[]]>([
      ["hidden text fields", [beside, { "label-tag": "Name", ...hidden }]],
      ["a hidden password", [beside, { ...password, ...hidden }]],
      ["a checkbox", [beside, { type: "checkbox" }]],
    ])("counts beside %s", (_, fields) => {
      expect(formSignals(fields)).toContain("recoveryWordsInForm");
    });

    it.each<[string, Partial<AutofillField>[]]>([
      ["a visible password", [beside, password]],
      ["another text field", [beside, { "label-tag": "Name" }]],
    ])("does not count beside %s", (_, fields) => {
      expect(formSignals(fields)).not.toContain("recoveryWordsInForm");
    });

    it.each(["Forgot your password?", "Lost password", "Passwort vergessen?"])(
      "is not the label of the field: %j",
      (question) => {
        expect(rolesOf("label", { "label-left": question })).toEqual([]);
        expect(rolesOf("label", { "label-top": question })).toEqual([]);
      },
    );

    it("is still a label if it names what the field holds", () => {
      expect(rolesOf("label", { "label-left": "Recovery email address" })).toEqual(["email"]);
      expect(rolesOf("label", { "label-left": "Recovery code" })).toEqual(["none"]);
      expect(rolesOf("label", { "label-left": "Email Forgot password?" })).toContain("email");
    });

    it("is the only wording that counts there", () => {
      const field = { "label-left": "Log in or subscribe to our newsletter" };

      expect(formSignals([field]).filter((s) => s.endsWith("WordsInForm"))).toEqual([]);
    });
  });

  describe("the name of a new account", () => {
    const email = { "label-tag": "Email" };
    const details = [email, { "label-tag": "First name" }];

    it.each<Partial<AutofillForm>>([
      { htmlAction: "https://example.com/account/registration" },
      { htmlAction: "https://example.com/createuser/details" },
      { htmlAction: "https://example.com/#/create-account" },
      { htmlAncestorHeadings: ["Create your account"] },
      { htmlAncestorHeadings: ["Welcome", "Create an account"] },
    ])("is seen in %j", (form) => {
      expect(formSignals(details, form)).toContain("namesNewAccount");
    });

    it.each<Partial<AutofillForm>>([
      { htmlAction: "https://example.com/event/registration" },
      { htmlAction: "https://example.com/?next=/create-account" },
      { htmlAncestorHeadings: ["Warranty registration"] },
      { htmlAncestorHeadings: ["Contact us", "Create an account"] },
      { htmlClass: "create-account" },
    ])("is not seen in %j", (form) => {
      expect(formSignals(details, form)).not.toContain("namesNewAccount");
    });

    it.each(["Last name", "Phone number", "City"])("counts for an email beside a %s", (label) => {
      const form = { htmlAncestorHeadings: ["Create your account"] };

      expect(formSignals([email, { "label-tag": label }], form)).toContain("namesNewAccount");
    });

    it.each<[string, Partial<AutofillField>[]]>([
      ["an email on its own", [email]],
      ["personal details without an email", [{ "label-tag": "First name" }]],
      ["a form with a password", [...details, { type: "password" }]],
    ])("does not count for %s", (_, fields) => {
      const form = { htmlAncestorHeadings: ["Create your account"] };

      expect(formSignals(fields, form)).not.toContain("namesNewAccount");
    });
  });

  describe("a sign-up address", () => {
    const email = { "label-tag": "Email" };
    const password = { type: "password" };
    const at = (path: string): Partial<AutofillForm> => ({
      htmlAction: `https://example.com${path}`,
    });

    it.each(["/register", "/users/sign_up", "/signup", "/account/registration", "/#/sign-up"])(
      "is seen in %s",
      (path) => {
        expect(formSignals([email], at(path))).toContain("hasSignUpAddress");
      },
    );

    it.each(["/", "/login", "/create", "/join", "/?next=/register", "/news#register"])(
      "is not seen in %s",
      (path) => {
        expect(formSignals([email], at(path))).not.toContain("hasSignUpAddress");
      },
    );

    it.each<[string, Partial<AutofillForm>]>([
      ["id", { htmlID: "register" }],
      ["name", { htmlName: "register" }],
      ["class", { htmlClass: "signup-form" }],
      ["heading", { htmlAncestorHeadings: ["Sign up"] }],
    ])("is not seen in the %s", (_, form) => {
      expect(formSignals([email], form)).not.toContain("hasSignUpAddress");
    });

    it("counts for a form with a password, whatever else it asks for", () => {
      const fields = [email, { "label-tag": "First name" }, password];

      expect(formSignals(fields, at("/register"))).toContain("hasSignUpAddress");
    });

    it("does not count for personal details without a password, as an event asks for", () => {
      const fields = [email, { "label-tag": "First name" }];

      expect(formSignals(fields, at("/register"))).not.toContain("hasSignUpAddress");
    });

    it("is the page address for a formless email", () => {
      const page = pageWith([{ ...email, form: null }]);
      const [group] = groupFields({ ...page, documentUrl: "https://example.com/register" });

      expect([...extractSignals(group).form]).toContain("hasSignUpAddress");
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

    it.each(["/#/sign-up", "/?locale=en#/sign-up", "/#!/sign-up", "/app#/sign-up?next=/home"])(
      "reads the route of a single-page app in %s",
      (address) => {
        const htmlAction = `https://example.com${address}`;

        expect(formSignals([{}], { htmlAction })).toContain("signUpWordsInForm");
      },
    );

    it.each([
      "/news#register",
      "/news#!register",
      "/#/news?next=/register",
      "/?next=/register#/news",
    ])("leaves out what is no route in %s", (address) => {
      const htmlAction = `https://example.com${address}`;

      expect(formSignals([{}], { htmlAction })).not.toContain("signUpWordsInForm");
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

    it.each(["Let's find your account", "Find my account"])(
      "reads %j as a recovery and not as a search",
      (heading) => {
        const signals = formSignals([{}], { htmlAncestorHeadings: [heading] });

        expect(signals).toContain("recoveryWordsInHeading");
        expect(signals).not.toContain("searchWordsInHeading");
      },
    );

    it("does not read a sign-up to find something as a search", () => {
      const htmlAncestorHeadings = ["Create your account to find and book care"];
      const signals = formSignals([{}], { htmlAncestorHeadings });

      expect(signals).toContain("signUpWordsInHeading");
      expect(signals).not.toContain("searchWordsInHeading");
    });

    it.each(["Find a store", "Find accounts to follow", "Search your account"])(
      "reads %j as a search",
      (heading) => {
        expect(formSignals([{}], { htmlAncestorHeadings: [heading] })).toContain(
          "searchWordsInHeading",
        );
      },
    );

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

  it("gives each search box outside a form a group of its own", () => {
    const search: Partial<AutofillField> = { "label-tag": "Search", form: null };
    const page = pageWith([
      search,
      { form: null },
      search,
      { "label-tag": "Search", form: "a" },
      { form: "a" },
    ]);

    expect(opids(page)).toEqual([["field-0"], ["field-1"], ["field-2"], ["field-3", "field-4"]]);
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
