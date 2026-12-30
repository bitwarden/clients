import { mock } from "jest-mock-extended";

import { CipherType } from "@bitwarden/common/vault/enums";

import {
  InlineMenuAccountCreationFieldType,
  InlineMenuFillTypes,
} from "../enums/autofill-overlay.enum";
import { formWith, pageWith } from "../field-scoring/field-scoring.spec-util";
import type AutofillField from "../models/autofill-field";
import type AutofillPageDetails from "../models/autofill-page-details";
import { AutofillInlineMenuContentService } from "../overlay/inline-menu/abstractions/autofill-inline-menu-content.service";
import { flushPromises } from "../spec/testing-utils";
import { ElementWithOpId, FillableFormFieldElement } from "../types";
import { EventSecurity } from "../utils/event-security";

import { DomElementVisibilityService } from "./abstractions/dom-element-visibility.service";
import { AutofillOverlayContentService } from "./autofill-overlay-content.service";
import { DomQueryService } from "./dom-query.service";
import { InlineMenuFieldQualificationService } from "./inline-menu-field-qualification.service";

const FlagCommand = "getInlineMenuFieldScoringFlag";

const username = { "label-tag": "Username" };
const password = { type: "password", "label-tag": "Password" };
const newPassword = { type: "password", "label-tag": "New password" };
const code = { "label-tag": "Verification code" };
const signUpForm = formWith({ htmlID: "register", htmlAncestorHeadings: ["Create an account"] });
const signUpFields = [{ "label-tag": "Email", type: "email" }, password];

describe("AutofillOverlayContentService with field scoring", () => {
  let qualificationService: InlineMenuFieldQualificationService;
  let service: AutofillOverlayContentService;
  let sendExtensionMessage: jest.SpyInstance;
  /** What the background answers, by command. A function is called, so it can wait or fail. */
  let answers: Record<string, unknown>;

  beforeEach(() => {
    document.body.innerHTML = "";
    jest.spyOn(EventSecurity, "isEventTrusted").mockReturnValue(true);
    answers = {
      [FlagCommand]: { result: true },
      getUserPremiumStatus: { result: true },
    };
    service = createService();
  });

  afterEach(() => {
    service.destroy();
    jest.restoreAllMocks();
  });

  function createService() {
    qualificationService = new InlineMenuFieldQualificationService();
    const created = new AutofillOverlayContentService(
      new DomQueryService(),
      mock<DomElementVisibilityService>(),
      qualificationService,
      mock<AutofillInlineMenuContentService>(),
    );
    created["showInlineMenuCards"] = true;
    created["showInlineMenuIdentities"] = true;
    created["showInlineMenuSshKeys"] = true;
    sendExtensionMessage = jest
      .spyOn(created as any, "sendExtensionMessage")
      .mockImplementation(async (command) => {
        const answer = answers[command as string];
        return typeof answer === "function" ? await answer() : answer;
      });
    return created;
  }

  function elementFor(field: AutofillField) {
    const element = document.createElement("input") as ElementWithOpId<FillableFormFieldElement>;
    element.opid = field.opid;
    element.id = field.opid;
    document.body.appendChild(element);
    return element;
  }

  /** Collects a page the way the collector does: every field at once, with the same details. */
  async function collect(page: AutofillPageDetails) {
    const elements = page.fields.map(elementFor);
    await Promise.all(
      page.fields.map((field, i) => service.setupOverlayListeners(elements[i], field, page)),
    );
    return elements;
  }

  const hasMenu = (element: Element) => service["formFieldElements"].has(element as any);

  function type(element: FillableFormFieldElement, value: string) {
    (element as HTMLInputElement).value = value;
    service["storeModifiedFormElement"](element as ElementWithOpId<FillableFormFieldElement>);
  }

  const timesAsked = (command: string) =>
    sendExtensionMessage.mock.calls.filter(([sent]) => sent === command).length;

  describe("the flag", () => {
    it.each<[string, unknown]>([
      ["is off", { result: false }],
      ["cannot be read", { error: { message: "unreadable" } }],
      ["gets no answer", null],
      ["cannot be asked for", () => Promise.reject(new Error("no receiver"))],
    ])("keeps the previous checks when it %s", async (_, answer) => {
      answers[FlagCommand] = answer;
      const previousCheck = jest.spyOn(qualificationService, "isFieldForLoginForm");

      await collect(pageWith([username, password]));

      expect(previousCheck).toHaveBeenCalledTimes(2);
      expect(timesAsked("getUserPremiumStatus")).toBe(0);
    });

    it("replaces the previous checks when it is on", async () => {
      const previousChecks = [
        jest.spyOn(qualificationService, "isFieldForLoginForm"),
        jest.spyOn(qualificationService, "isFieldForCreditCardForm"),
        jest.spyOn(qualificationService, "isFieldForAccountCreationForm"),
        jest.spyOn(qualificationService, "isFieldForIdentityForm"),
      ];

      await collect(pageWith([username, password]));

      previousChecks.forEach((check) => expect(check).not.toHaveBeenCalled());
    });

    it("evaluates no field before the answer arrives", async () => {
      let answer: (value: unknown) => void = () => {};
      answers[FlagCommand] = () => new Promise((resolve) => (answer = resolve));
      const details = pageWith([username, password]);
      const evaluate = jest.spyOn(service as any, "isIgnoredField");

      const collecting = collect(details);
      await flushPromises();
      expect(evaluate).not.toHaveBeenCalled();

      answer({ result: true });
      const [usernameElement] = await collecting;
      expect(hasMenu(usernameElement)).toBe(true);
    });

    it("is asked for once per frame, even if the first request failed", async () => {
      answers[FlagCommand] = { error: {} };
      await collect(pageWith([username, password]));
      answers[FlagCommand] = { result: true };
      service.stopMonitoring();
      const previousCheck = jest.spyOn(qualificationService, "isFieldForLoginForm");

      await collect(pageWith([username, password]));

      expect(timesAsked(FlagCommand)).toBe(1);
      expect(previousCheck).toHaveBeenCalled();
    });

    it("sets up a field once when two collections wait for the answer", async () => {
      const details = pageWith([username]);
      const [field] = details.fields;
      const element = elementFor(field);
      const setUp = jest.spyOn(service as any, "setupFormFieldElementEventListeners");

      await Promise.all([
        service.setupOverlayListeners(element, field, details),
        service.setupOverlayListeners(element, field, { ...details }),
      ]);

      expect(setUp).toHaveBeenCalledTimes(1);
    });

    it("sets up nothing when monitoring stops before the answer arrives", async () => {
      let answer: (value: unknown) => void = () => {};
      answers[FlagCommand] = () => new Promise((resolve) => (answer = resolve));

      const collecting = collect(pageWith([username, password]));
      await flushPromises();
      service.stopMonitoring();
      answer({ result: true });
      const elements = await collecting;

      expect(elements.some(hasMenu)).toBe(false);
    });
  });

  describe("the offer", () => {
    it.each<[string, AutofillPageDetails, Partial<AutofillField>]>([
      ["a login", pageWith([username, password]), { inlineMenuFillType: CipherType.Login }],
      [
        "a verification code",
        pageWith([code]),
        {
          inlineMenuFillType: CipherType.Login,
          accountCreationFieldType: InlineMenuAccountCreationFieldType.Totp,
        },
      ],
      [
        "the saved login on the current password of a change form",
        pageWith([
          { type: "password", "label-tag": "Current password" },
          newPassword,
          { type: "password", "label-tag": "Confirm new password" },
        ]),
        { inlineMenuFillType: InlineMenuFillTypes.CurrentPasswordUpdate },
      ],
      [
        "to generate a new password",
        pageWith([newPassword, { type: "password", "label-tag": "Confirm new password" }]),
        {
          inlineMenuFillType: InlineMenuFillTypes.PasswordGeneration,
          accountCreationFieldType: InlineMenuAccountCreationFieldType.Password,
        },
      ],
      [
        "an identity's email on a new account",
        pageWith(signUpFields, [signUpForm]),
        {
          inlineMenuFillType: InlineMenuFillTypes.AccountCreationUsername,
          accountCreationFieldType: InlineMenuAccountCreationFieldType.Email,
        },
      ],
      [
        "an identity's username on a new account",
        pageWith([username, password], [signUpForm]),
        {
          inlineMenuFillType: InlineMenuFillTypes.AccountCreationUsername,
          accountCreationFieldType: InlineMenuAccountCreationFieldType.Text,
        },
      ],
      [
        "a card",
        pageWith([{ "label-tag": "Card number" }, { "label-tag": "Expiration date" }]),
        { inlineMenuFillType: CipherType.Card },
      ],
      [
        "an identity",
        pageWith([{ "label-tag": "First name" }, { "label-tag": "Last name" }]),
        { inlineMenuFillType: CipherType.Identity },
      ],
    ])("is %s", async (_, page, expected) => {
      const [element] = await collect(page);

      expect(hasMenu(element)).toBe(true);
      expect(page.fields[0]).toEqual(expect.objectContaining(expected));
    });

    it("lists no identities next to a login", async () => {
      const page = pageWith([username, password]);

      await collect(page);

      expect(page.fields.map((field) => field.accountCreationFieldType)).toEqual([
        undefined,
        undefined,
      ]);
    });

    it("offers passkeys where a login field asks for them", async () => {
      const page = pageWith([{ ...username, autoCompleteType: "username webauthn" }, password]);

      await collect(page);

      expect(page.fields.map((field) => !!field.showPasskeys)).toEqual([true, false]);
    });

    it("is absent where nothing is wanted", async () => {
      const [element] = await collect(pageWith([{ "label-tag": "Search" }]));

      expect(hasMenu(element)).toBe(false);
    });

    it("follows a field whose attributes have changed since the last collection", async () => {
      const page = pageWith([{ ...username, viewable: false }]);
      const [field] = page.fields;
      const [element] = await collect(page);
      expect(field.inlineMenuFillType).toBe(CipherType.Login);

      // The collector edits the field it has, then builds new page details around it.
      Object.assign(field, { "label-tag": "Search", viewable: true });
      await service.setupOverlayListeners(element, field, { ...page });

      expect(field.inlineMenuFillType).toBeUndefined();
      // The field was hidden before and waited for a focus to get its menu. It must not get one now.
      element.dispatchEvent(new Event("focus"));
      expect(hasMenu(element)).toBe(false);
    });

    it("tells the background that the frame uses field scoring", async () => {
      const [element] = await collect(pageWith([username, password]));

      await service["updateMostRecentlyFocusedField"](element);

      expect(service["focusedFieldData"]?.fieldScoring).toBe(true);
    });

    it("does not mention field scoring when the frame does not use it", async () => {
      answers[FlagCommand] = { result: false };
      const [element] = await collect(pageWith([username, password]));

      await service["updateMostRecentlyFocusedField"](element);

      expect(service["focusedFieldData"]?.fieldScoring).toBeFalsy();
    });
  });

  describe("when a hidden field becomes visible", () => {
    /** A login beside a part for new users. While the password is hidden, that part decides. */
    const dialogFields: Partial<AutofillField>[] = [
      { "label-tag": "Email", type: "email" },
      { ...password, viewable: false },
      { "label-tag": "First name", viewable: false },
      { "label-tag": "Last name", viewable: false },
      { "label-tag": "Street address", viewable: false },
    ];
    const visiblePassword = dialogFields.map((field) =>
      field.type === "password" ? { ...field, viewable: true } : field,
    );
    const offersOn = (page: AutofillPageDetails) =>
      page.fields.map(({ inlineMenuFillType, accountCreationFieldType, fieldQualifier }) => ({
        inlineMenuFillType,
        accountCreationFieldType,
        fieldQualifier,
      }));

    it("offers what it would have offered had the field been visible from the start", async () => {
      const page = pageWith(dialogFields);
      const fromTheStart = pageWith(visiblePassword);
      await collect(fromTheStart);
      const elements = await collect(page);
      expect(page.fields[0].inlineMenuFillType).toBe(CipherType.Identity);

      page.fields[1].viewable = true;
      await service.updateOffersBeside([page.fields[1]]);

      expect(offersOn(page)).toEqual(offersOn(fromTheStart));
      expect(page.fields[0].inlineMenuFillType).toBe(CipherType.Login);
      expect(elements.slice(0, 2).every(hasMenu)).toBe(true);
    });

    it("does so as well when the user focuses the field first", async () => {
      const page = pageWith(dialogFields);
      const elements = await collect(page);

      elements[1].dispatchEvent(new Event("focus"));
      await flushPromises();

      expect(page.fields[0].inlineMenuFillType).toBe(CipherType.Login);
    });

    it("removes the menu from a field that now wants nothing", async () => {
      const page = pageWith([{ "label-tag": "Verification code" }, ...dialogFields.slice(0, 1)]);
      const [element] = await collect(page);
      expect(hasMenu(element)).toBe(true);
      page.fields[0]["label-tag"] = "Class code";

      await service.updateOffersBeside([page.fields[1]]);
      element.dispatchEvent(new Event("focus"));
      await flushPromises();

      expect(hasMenu(element)).toBe(false);
      expect(timesAsked("openAutofillInlineMenu")).toBe(0);
    });

    it("adds a menu to a field that wanted nothing before", async () => {
      const page = pageWith([{ "label-tag": "Search" }, { ...password, viewable: false }]);
      const [element] = await collect(page);
      expect(hasMenu(element)).toBe(false);

      Object.assign(page.fields[0], { "label-tag": "Username" });
      page.fields[1].viewable = true;
      await service.updateOffersBeside([page.fields[1]]);

      expect(hasMenu(element)).toBe(true);
    });

    it("opens the menu again on the focused field if its offer changed", async () => {
      const page = pageWith(dialogFields);
      const [email] = await collect(page);
      jest.spyOn(document, "hasFocus").mockReturnValue(true);
      email.focus();
      await flushPromises();
      const opened = timesAsked("openAutofillInlineMenu");

      page.fields[1].viewable = true;
      await service.updateOffersBeside([page.fields[1]]);
      await service.updateOffersBeside([page.fields[1]]);

      expect(timesAsked("openAutofillInlineMenu")).toBe(opened + 1);
    });

    it("leaves other forms alone", async () => {
      const page = pageWith([
        ...dialogFields,
        { ...username, form: "other" },
        { ...password, form: "other" },
      ]);
      await collect(page);
      const evaluate = jest.spyOn(service as any, "isIgnoredField");

      await service.updateOffersBeside([page.fields[1]]);

      expect(evaluate).toHaveBeenCalledTimes(dialogFields.length);
    });

    it("has the background collect the page again, which keeps its own copy", async () => {
      const page = pageWith(dialogFields);
      await collect(page);

      await service.updateOffersBeside([page.fields[1]]);

      expect(service.pageDetailsUpdateRequired).toBe(true);
    });

    it("changes nothing while the flag is off", async () => {
      answers[FlagCommand] = { result: false };
      const page = pageWith(dialogFields);
      await collect(page);
      const evaluate = jest.spyOn(service as any, "isIgnoredField");

      await service.updateOffersBeside([page.fields[1]]);

      expect(evaluate).not.toHaveBeenCalled();
      expect(service.pageDetailsUpdateRequired).toBe(false);
    });
  });

  describe("protections", () => {
    it("lets a Fill Assist rule decide", async () => {
      const page = pageWith([{ ...username, targeted: true, fieldQualifier: "cardNumber" }]);

      const [element] = await collect(page);

      expect(hasMenu(element)).toBe(true);
      expect(page.fields[0]).toMatchObject({
        inlineMenuFillType: CipherType.Card,
        fieldQualifier: "cardNumber",
      });
    });

    it("offers an SSH key on a text area, although that input type is ignored", async () => {
      jest.spyOn(qualificationService, "isFieldForSshKeyForm").mockReturnValue(true);
      const page = pageWith([{ "label-tag": "Key", type: "textarea", tagName: "textarea" }]);

      const [element] = await collect(page);

      expect(hasMenu(element)).toBe(true);
      expect(page.fields[0].inlineMenuFillType).toBe(CipherType.SshKey);
    });

    it("ignores the excluded input types", async () => {
      const [element] = await collect(pageWith([{ ...username, type: "checkbox" }]));

      expect(hasMenu(element)).toBe(false);
    });

    it.each<[string, Partial<AutofillField>]>([
      ["hidden", { viewable: false }],
      ["read-only", { readonly: true }],
      ["disabled", { disabled: true }],
    ])("shows no menu on a %s login field", async (_, state) => {
      const [element] = await collect(pageWith([{ ...username, ...state }, password]));

      expect(hasMenu(element)).toBe(false);
    });
  });

  describe("what the user has turned off", () => {
    it("offers nothing on a card field without cards", async () => {
      service["showInlineMenuCards"] = false;

      const elements = await collect(
        pageWith([{ "label-tag": "Name on card" }, { "label-tag": "Card number" }]),
      );

      expect(elements.some(hasMenu)).toBe(false);
    });

    it("offers nothing on a contact form without identities", async () => {
      service["showInlineMenuIdentities"] = false;

      const elements = await collect(
        pageWith([{ "label-tag": "First name" }, { "label-tag": "Last name" }]),
      );

      expect(elements.some(hasMenu)).toBe(false);
    });

    it("offers a new account's email without identities", async () => {
      service["showInlineMenuIdentities"] = false;
      const page = pageWith(signUpFields, [signUpForm]);

      const [element] = await collect(page);

      expect(hasMenu(element)).toBe(true);
      expect(page.fields[0].inlineMenuFillType).toBe(InlineMenuFillTypes.AccountCreationUsername);
      expect(page.fields[0].accountCreationFieldType).toBeUndefined();
    });

    it.each<[string, unknown]>([
      ["is not entitled to codes", { result: false }],
      ["may not be entitled to codes", () => Promise.reject(new Error("no answer"))],
    ])("offers nothing on a verification code to a user who %s", async (_, answer) => {
      answers["getUserPremiumStatus"] = answer;

      const [codeElement] = await collect(pageWith([code]));
      const [usernameElement] = await collect(pageWith([username, password]));

      expect(hasMenu(codeElement)).toBe(false);
      expect(hasMenu(usernameElement)).toBe(true);
    });
  });

  describe("saving typed values", () => {
    /** Types into every field, adds an item and returns what the background is sent. */
    async function saveTyped(page: AutofillPageDetails, addNewCipherType: CipherType) {
      const elements = await collect(page);
      elements.forEach((element, i) => type(element, `typed-${i}`));
      await service["addNewVaultItem"]({ command: "addNewVaultItemFromOverlay", addNewCipherType });
      return sendExtensionMessage.mock.calls.find(
        ([command]) => command === "autofillOverlayAddNewVaultItem",
      )?.[1];
    }

    it.each([
      ["username", username],
      ["email", { "label-tag": "Email", type: "email" }],
      ["phone", { "label-tag": "Phone", type: "tel" }],
    ])("takes a login's username from the field for a %s", async (_, identifier) => {
      const form = formWith({ htmlID: "login", htmlAncestorHeadings: ["Log in"] });

      const saved = await saveTyped(pageWith([identifier, password], [form]), CipherType.Login);

      expect(saved.login).toMatchObject({ username: "typed-0", password: "typed-1" });
    });

    it("saves the new password of a change form", async () => {
      const page = pageWith([newPassword, { type: "password", "label-tag": "Current password" }]);

      const saved = await saveTyped(page, CipherType.Login);

      expect(saved.login.password).toBe("typed-0");
    });

    // The save prompt that follows a generated password looks for a new password.
    it("reports a new account's password as a new password", async () => {
      const elements = await collect(pageWith(signUpFields, [signUpForm]));

      type(elements[1], "typed");

      expect(service["getFormFieldData"]()).toMatchObject({ password: "", newPassword: "typed" });
    });

    it("does not fall back to the previous checks for a role without a property", async () => {
      const page = pageWith([{ "label-tag": "Card type" }, { "label-tag": "Card number" }]);
      const previousCheck = jest.spyOn(service as any, "qualifyUserFilledField");

      await saveTyped(page, CipherType.Card);

      expect(page.fields[0].fieldQualifier).toBeUndefined();
      expect(previousCheck).not.toHaveBeenCalled();
    });

    it("saves a card", async () => {
      const page = pageWith([
        { "label-tag": "Name on card" },
        { "label-tag": "Card number" },
        { "label-tag": "Expiration month" },
        { "label-tag": "Expiration year" },
        { "label-tag": "Security code" },
      ]);

      const saved = await saveTyped(page, CipherType.Card);

      expect(saved.card).toEqual({
        cardholderName: "typed-0",
        number: "typed-1",
        expirationMonth: "typed-2",
        expirationYear: "typed-3",
        expirationDate: "",
        cvv: "typed-4",
      });
    });

    it("saves an identity", async () => {
      const labels = [
        "First name",
        "Middle name",
        "Last name",
        "Company",
        "Address line 1",
        "Address line 2",
        "City",
        "State",
        "Postcode",
        "Country",
        "Phone",
        "Email",
      ];

      const saved = await saveTyped(
        pageWith(labels.map((label) => ({ "label-tag": label }))),
        CipherType.Identity,
      );

      expect(saved.identity).toMatchObject({
        firstName: "typed-0",
        middleName: "typed-1",
        lastName: "typed-2",
        company: "typed-3",
        address1: "typed-4",
        address2: "typed-5",
        city: "typed-6",
        state: "typed-7",
        postalCode: "typed-8",
        country: "typed-9",
        phone: "typed-10",
        email: "typed-11",
      });
    });
  });
});
