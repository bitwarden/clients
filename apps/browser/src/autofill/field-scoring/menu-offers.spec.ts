import type AutofillField from "../models/autofill-field";

import { classifyFields } from "./classifier";
import { classificationOf, ClassificationSummary, pageWith } from "./field-scoring.spec-util";
import { forgetMenuOffers, MenuOffer, MenuOffers, menuOffersFor } from "./menu-offers";
import { FieldRole, FillType, FormCategory } from "./types";

jest.mock("./classifier", () => {
  const actual = jest.requireActual("./classifier");
  return { ...actual, classifyFields: jest.fn(actual.classifyFields) };
});

const classifyFieldsMock = jest.mocked(classifyFields);

/** What the menu makes of one form whose fields are classified like this, in field order. */
function offersOn(answers: ClassificationSummary[]) {
  classifyFieldsMock.mockReturnValueOnce(
    new Map(answers.map((answer, index) => [`field-${index}`, classificationOf(answer)])),
  );
  const page = pageWith(answers.map(() => ({})));
  const offers = menuOffersFor(page);
  return page.fields.map((field) => offers.get(field));
}

describe("menuOffersFor", () => {
  beforeEach(() => {
    classifyFieldsMock.mockClear();
  });

  describe("what is offered", () => {
    it.each<[FillType, FieldRole, FormCategory, MenuOffer]>([
      ["Login", "username", "account-login", MenuOffers.Login],
      ["Login", "email", "account-login", MenuOffers.Login],
      ["Login", "phone", "account-login", MenuOffers.Login],
      ["Login", "password", "account-login", MenuOffers.Login],
      ["Login", "oneTimeCode", "account-login", MenuOffers.VerificationCode],
      ["AccountCreation", "password", "account-creation", MenuOffers.PasswordGeneration],
      ["AccountCreation", "newPassword", "account-creation", MenuOffers.PasswordGeneration],
      ["AccountCreation", "newPassword", "account-update", MenuOffers.PasswordGeneration],
      ["AccountCreation", "newPassword", "account-recovery", MenuOffers.PasswordGeneration],
      ["AccountCreation", "username", "account-creation", MenuOffers.AccountCreationUsername],
      ["AccountCreation", "email", "account-creation", MenuOffers.AccountCreationUsername],
      ["Card", "cardNumber", "payment-card", MenuOffers.Card],
      ["Identity", "firstName", "address", MenuOffers.Identity],
      ["Login", "password", "account-update", MenuOffers.CurrentPasswordUpdate],
      ["Login", "password", "account-recovery", MenuOffers.CurrentPasswordUpdate],
    ])("for %s, on a %s in a form of the category %s, is %s", (fillType, role, category, offer) => {
      const [fieldOffer] = offersOn([{ category, fillType, roles: { [role]: 1 } }]);

      expect(fieldOffer).toMatchObject({ offer, offerRole: role });
    });

    it("is nothing when the field most probably wants nothing", () => {
      const [fieldOffer] = offersOn([
        { category: "search", fillType: "none", roles: { searchTerm: 1 } },
      ]);

      expect(fieldOffer).toBeUndefined();
    });
  });

  describe("when the likeliest role belongs to another fill type", () => {
    it("offers logins on a field that is a username or an email more often than a new password", () => {
      const [fieldOffer] = offersOn([
        {
          category: "account-login",
          fillType: "Login",
          roles: { username: 0.3, email: 0.3, newPassword: 0.4 },
        },
      ]);

      expect(fieldOffer).toMatchObject({ offer: MenuOffers.Login, offerRole: "username" });
    });

    it("treats a field of a new account as its email, although a name is the likeliest single role", () => {
      const [fieldOffer] = offersOn([
        {
          category: "account-creation",
          fillType: "AccountCreation",
          roles: { username: 0.3, email: 0.32, fullName: 0.38 },
        },
      ]);

      expect(fieldOffer).toMatchObject({
        offer: MenuOffers.AccountCreationUsername,
        offerRole: "email",
      });
    });
  });

  describe("on a form that changes a password", () => {
    const newPassword = { fillType: "AccountCreation", roles: { newPassword: 1 } } as const;

    it.each<FormCategory>(["account-update", "account-login", "other"])(
      "offers the saved login on the current password in the category %s",
      (category) => {
        const offers = offersOn([
          { category, fillType: "Login", roles: { password: 1 } },
          { category, ...newPassword },
          { category, ...newPassword },
        ]);

        expect(offers.map((fieldOffer) => fieldOffer?.offer)).toEqual([
          MenuOffers.CurrentPasswordUpdate,
          MenuOffers.PasswordGeneration,
          MenuOffers.PasswordGeneration,
        ]);
      },
    );

    it("does not offer to replace the current password when the fill type is a close call", () => {
      const [currentPassword] = offersOn([
        { category: "account-update", fillType: "AccountCreation", roles: { password: 1 } },
        { category: "account-update", ...newPassword },
      ]);

      expect(currentPassword?.offer).toBe(MenuOffers.CurrentPasswordUpdate);
    });

    it("does not take a new account's password and its confirmation for a change", () => {
      const category = "account-creation";
      const offers = offersOn([
        { category, fillType: "AccountCreation", roles: { password: 1 } },
        { category, ...newPassword },
      ]);

      expect(offers.map((fieldOffer) => fieldOffer?.offer)).toEqual([
        MenuOffers.PasswordGeneration,
        MenuOffers.PasswordGeneration,
      ]);
    });
  });

  describe("the role a typed value is saved under", () => {
    it("is the likeliest role, whatever is offered", () => {
      const [fieldOffer] = offersOn([
        {
          category: "account-login",
          fillType: "Login",
          roles: { username: 0.3, email: 0.3, phone: 0.4 },
        },
      ]);

      expect(fieldOffer?.typedRole).toBe("phone");
    });

    it("is a new password where the menu offers to generate one", () => {
      const [fieldOffer] = offersOn([
        { category: "account-creation", fillType: "AccountCreation", roles: { password: 1 } },
      ]);

      expect(fieldOffer?.typedRole).toBe("newPassword");
    });
  });

  describe("on collected page details", () => {
    const loginFields: Partial<AutofillField>[] = [
      { "label-tag": "Username" },
      { type: "password", "label-tag": "Password" },
    ];

    it("answers for every form on its own", () => {
      const page = pageWith([
        ...loginFields,
        { form: "change", type: "password", "label-tag": "Current password" },
        { form: "change", type: "password", "label-tag": "New password" },
        { form: "change", type: "password", "label-tag": "Confirm new password" },
      ]);

      const offers = menuOffersFor(page);

      expect(page.fields.map((field) => offers.get(field)?.offer)).toEqual([
        MenuOffers.Login,
        MenuOffers.Login,
        MenuOffers.CurrentPasswordUpdate,
        MenuOffers.PasswordGeneration,
        MenuOffers.PasswordGeneration,
      ]);
    });

    it("offers the login on a login form that holds hidden fields for a new password", () => {
      const hidden = { type: "password", viewable: false };
      const page = pageWith([
        ...loginFields,
        { ...hidden, "label-tag": "New password" },
        { ...hidden, "label-tag": "Confirm password" },
      ]);

      const offers = menuOffersFor(page);

      expect(page.fields.slice(0, 2).map((field) => offers.get(field)?.offer)).toEqual([
        MenuOffers.Login,
        MenuOffers.Login,
      ]);
    });

    it("classifies the page details of one collection once", () => {
      const page = pageWith(loginFields);

      menuOffersFor(page);
      menuOffersFor(page);

      expect(classifyFieldsMock).toHaveBeenCalledTimes(1);
    });

    it("decides again once the answer is forgotten, as a field may have become visible", () => {
      const page = pageWith([
        { type: "email", "label-tag": "Email" },
        { type: "password", "label-tag": "Password", viewable: false },
        { "label-tag": "First name", viewable: false },
        { "label-tag": "Last name", viewable: false },
        { "label-tag": "Street address", viewable: false },
      ]);
      const [email, password] = page.fields;
      expect(menuOffersFor(page).get(email)?.offer).not.toBe(MenuOffers.Login);

      password.viewable = true;
      forgetMenuOffers(page);

      expect(menuOffersFor(page).get(email)?.offer).toBe(MenuOffers.Login);
    });

    // The collector edits a cached field in place and hands it out again in new page details.
    it("classifies again for the next collection, so a changed field gets a new answer", () => {
      const page = pageWith([{ "label-tag": "Username" }]);
      const [field] = page.fields;
      expect(menuOffersFor(page).get(field)?.offer).toBe(MenuOffers.Login);

      field["label-tag"] = "Search";
      field.htmlName = "q";
      field.type = "search";

      expect(menuOffersFor({ ...page }).get(field)).toBeUndefined();
    });
  });
});
