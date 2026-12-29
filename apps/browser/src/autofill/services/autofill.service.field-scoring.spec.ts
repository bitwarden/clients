import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { EventCollectionService } from "@bitwarden/common/dirt/event-logs";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { UriMatchStrategy } from "@bitwarden/common/models/domain/domain-service";
import { AnimationControlService } from "@bitwarden/common/platform/abstractions/animation-control.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { TotpService } from "@bitwarden/common/vault/abstractions/totp.service";
import { CipherType, FieldType, LoginLinkedId } from "@bitwarden/common/vault/enums";
import { CardView } from "@bitwarden/common/vault/models/view/card.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";
import { IdentityView } from "@bitwarden/common/vault/models/view/identity.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { SshKeyView } from "@bitwarden/common/vault/models/view/ssh-key.view";

import { BrowserApi } from "../../platform/browser/browser-api";
import { AutofillOutcome } from "../enums/autofill-outcome.enum";
import { InlineMenuFillTypes } from "../enums/autofill-overlay.enum";
import { formWith, pageWith } from "../field-scoring/field-scoring.spec-util";
import type AutofillField from "../models/autofill-field";
import type AutofillPageDetails from "../models/autofill-page-details";
import type AutofillScript from "../models/autofill-script";
import { createChromeTabMock } from "../spec/autofill-mocks";

import { AutoFillOptions } from "./abstractions/autofill.service";
import AutofillService from "./autofill.service";

const PageUrl = "https://example.com";
const tab = createChromeTabMock({ id: 1, url: PageUrl });

const configService = mock<ConfigService>();
const domainSettingsService = mock<DomainSettingsService>();
const totpService = mock<TotpService>();
const logService = mock<LogService>();
const billingService = mock<BillingAccountProfileStateService>();

/** Turns `autofill-field-scoring` on or off. */
function setFlag(on: boolean) {
  configService.getFeatureFlag.mockImplementation(
    async (flag) => (flag === FeatureFlag.AutofillFieldScoring && on) as never,
  );
}

function createService(): AutofillService {
  domainSettingsService.getUrlEquivalentDomains.mockReturnValue(of(new Set<string>()));
  domainSettingsService.resolvedDefaultUriMatchStrategy$ = of(UriMatchStrategy.Domain);
  domainSettingsService.resolvedEnableFillAssist$ = of(true);
  billingService.hasPremiumFromAnySource$.mockReturnValue(of(true));
  totpService.getCode$.mockReturnValue(of({ code: "123456", period: 30 }));
  const autofillSettingsService = mock<AutofillSettingsServiceAbstraction>();
  autofillSettingsService.autoCopyTotp$ = of(false);
  const animationControlService = mock<AnimationControlService>();
  animationControlService.enableAutofillAnimation$ = of(true);

  return new AutofillService(
    mock<CipherService>(),
    autofillSettingsService,
    totpService,
    mock<EventCollectionService>(),
    logService,
    domainSettingsService,
    mock<UserVerificationService>(),
    billingService,
    mock(),
    mockAccountServiceWith("user" as UserId),
    mock(),
    mock(),
    mock(),
    animationControlService,
    mock(),
    configService,
  );
}

function cipherOf(type: CipherType, properties: Partial<CipherView>): CipherView {
  return Object.assign(new CipherView(), { id: "cipher", type, ...properties });
}

function loginItem(login: Partial<LoginView> = {}, properties: Partial<CipherView> = {}) {
  const uri = Object.assign(new LoginUriView(), { uri: PageUrl });
  return cipherOf(CipherType.Login, {
    login: Object.assign(new LoginView(), {
      username: "jane@example.com",
      password: "saved-password",
      totp: "seed",
      uris: [uri],
      ...login,
    }),
    ...properties,
  });
}

const cardItem = (card: Partial<CardView> = {}) =>
  cipherOf(CipherType.Card, {
    card: Object.assign(new CardView(), {
      cardholderName: "Jane Doe",
      number: "4111111111111111",
      code: "123",
      brand: "Visa",
      expMonth: "3",
      expYear: "2031",
      ...card,
    }),
  });

const identityItem = (identity: Partial<IdentityView> = {}) =>
  cipherOf(CipherType.Identity, {
    identity: Object.assign(new IdentityView(), {
      title: "Dr",
      firstName: "Jane",
      middleName: "Q",
      lastName: "Doe",
      email: "jane@home.example",
      phone: "555-0100",
      username: "jdoe",
      company: "Acme",
      address1: "1 Main St",
      address2: "Suite 2",
      address3: "Floor 3",
      city: "Springfield",
      state: "Illinois",
      postalCode: "62701",
      country: "United States",
      ...identity,
    }),
  });

const onRequest: Partial<AutoFillOptions> = {
  userInitiated: true,
  fillNewPassword: true,
  allowTotpAutofill: true,
};
const onPageLoad: Partial<AutoFillOptions> = {
  skipUsernameOnlyFill: true,
  onlyEmptyFields: true,
  allowUntrustedIframe: false,
};
const bySignInPolicy: Partial<AutoFillOptions> = {
  fillNewPassword: true,
  allowUntrustedIframe: true,
  allowTotpAutofill: true,
  autoSubmitLogin: true,
};

const text = (label: string, properties: Partial<AutofillField> = {}): Partial<AutofillField> => ({
  opid: label,
  "label-tag": label,
  ...properties,
});
const password = (label: string, properties: Partial<AutofillField> = {}) =>
  text(label, { type: "password", ...properties });
const dropdown = (label: string, options: [string, string][]) =>
  text(label, { type: "select-one", tagName: "select", selectInfo: { options } });

const signUpForm = formWith({ htmlID: "register", htmlAncestorHeadings: ["Create an account"] });
const loginForm = [text("Username"), password("Password")];
const changeForm = [
  password("Current password"),
  password("New password"),
  password("Confirm new password"),
];

describe("AutofillService with field scoring", () => {
  let autofillService: AutofillService;
  let tabSendMessage: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    tabSendMessage = jest.spyOn(BrowserApi, "tabSendMessage").mockResolvedValue(undefined);
    autofillService = createService();
    setFlag(true);
  });

  /** Fills an item into a page. The script is undefined when nothing was sent to the page. */
  async function run(
    cipher: CipherView,
    details: AutofillPageDetails,
    options: Partial<AutoFillOptions> = onRequest,
    wholeDetails?: AutofillPageDetails,
  ) {
    tabSendMessage.mockClear();
    const { outcome } = await autofillService.doAutoFill({
      tab,
      cipher,
      pageDetails: [{ frameId: 0, tab, details, wholeDetails }],
      ...options,
    });
    const script: AutofillScript | undefined = tabSendMessage.mock.lastCall?.[1].fillScript;
    return { outcome, script };
  }

  /** The value each field gets, by `opid`, in the order they are written. */
  function valuesIn(script: AutofillScript | undefined): Record<string, string> {
    return Object.fromEntries(
      (script?.script ?? []).flatMap(([action, opid, value]) =>
        action === "fill_by_opid" ? [[opid, value]] : [],
      ),
    );
  }

  async function filled(...parameters: Parameters<typeof run>) {
    return valuesIn((await run(...parameters)).script);
  }

  describe("the flag", () => {
    // Today's code writes the username of a login into a field for a nickname as well.
    const page = pageWith([text("School ID"), text("User ID"), password("Password")]);
    const scoredValues = { "User ID": "jane@example.com", Password: "saved-password" };

    it("is read for this path", async () => {
      expect(await filled(loginItem(), page)).toEqual(scoredValues);
      expect(configService.getFeatureFlag).toHaveBeenCalledWith(FeatureFlag.AutofillFieldScoring);
    });

    it.each<[string, () => void]>([
      ["off", () => setFlag(false)],
      ["unreadable", () => configService.getFeatureFlag.mockRejectedValue(new Error("no config"))],
      ["unknown", () => configService.getFeatureFlag.mockResolvedValue(undefined as never)],
    ])("keeps the previous choice of fields when it is %s", async (_, arrange) => {
      arrange();
      const previousChoice = jest.spyOn(autofillService as any, "generateLoginFillScript");

      await filled(loginItem(), page);

      expect(previousChoice).toHaveBeenCalledTimes(1);
    });

    it("is not asked for an SSH key", async () => {
      await filled(cipherOf(CipherType.SshKey, { sshKey: new SshKeyView() }), page);

      expect(configService.getFeatureFlag).not.toHaveBeenCalled();
    });
  });

  describe("login", () => {
    it("fills the username and the password, and focuses the password", async () => {
      const { script, outcome } = await run(loginItem(), pageWith(loginForm));

      expect(outcome).toBe(AutofillOutcome.Filled);
      expect(valuesIn(script)).toEqual({
        Username: "jane@example.com",
        Password: "saved-password",
      });
      expect(script?.script.at(-1)).toEqual(["focus_by_opid", "Password"]);
      expect(script?.autosubmit).toBeFalsy();
    });

    it("prefers a login form to a sign-up form", async () => {
      const page = pageWith(
        [
          text("Email", { form: "form", type: "email" }),
          password("Choose a password", { form: "form" }),
          text("Username", { form: "login" }),
          password("Password", { form: "login" }),
        ],
        [signUpForm, formWith({ opid: "login", htmlAncestorHeadings: ["Log in"] })],
      );

      expect(await filled(loginItem(), page)).toEqual({
        Username: "jane@example.com",
        Password: "saved-password",
      });
    });

    it("fills only the second of two login forms when the user is in it", async () => {
      const page = pageWith(
        [
          ...loginForm,
          text("Username", { opid: "second username", form: "second" }),
          password("Password", { opid: "second password", form: "second" }),
        ],
        [formWith(), formWith({ opid: "second" })],
      );

      expect(
        await filled(loginItem(), page, { ...onRequest, focusedFieldOpid: "second username" }),
      ).toEqual({ "second username": "jane@example.com", "second password": "saved-password" });
    });

    it.each<[string, Partial<AutofillField>, Record<string, string>]>([
      ["a username", text("Username"), { Username: "jane@example.com" }],
      ["a password", password("Password"), { Password: "saved-password" }],
      ["a verification code", text("Verification code"), { "Verification code": "123456" }],
    ])("fills a step with only %s", async (_, field, values) => {
      expect(await filled(loginItem(), pageWith([field]))).toEqual(values);
    });

    it("splits a verification code over its fields", async () => {
      const digits = [1, 2, 3, 4, 5, 6].map((digit) => text(`Verification code digit ${digit}`));

      expect(Object.values(await filled(loginItem(), pageWith(digits)))).toEqual([..."123456"]);
    });

    it.each<[string, () => Partial<AutoFillOptions>]>([
      ["the caller does not allow it", () => ({ ...onRequest, allowTotpAutofill: false })],
      [
        "the user is not entitled to it",
        () => {
          billingService.hasPremiumFromAnySource$.mockReturnValue(of(false));
          return onRequest;
        },
      ],
    ])("does not fill a verification code when %s", async (_, arrange) => {
      expect(await filled(loginItem(), pageWith([text("Verification code")]), arrange())).toEqual(
        {},
      );
    });

    it("fills the username in an email field", async () => {
      expect(
        await filled(
          loginItem(),
          pageWith([text("Email", { type: "email" }), password("Password")]),
        ),
      ).toEqual({ Email: "jane@example.com", Password: "saved-password" });
    });

    it("fills a repeated email field", async () => {
      const page = pageWith([
        text("Email", { type: "email" }),
        text("Confirm email", { type: "email" }),
        password("Password"),
      ]);

      expect(await filled(loginItem(), page)).toEqual({
        Email: "jane@example.com",
        "Confirm email": "jane@example.com",
        Password: "saved-password",
      });
    });

    it("fills the username and the email of a sign-up form", async () => {
      const page = pageWith(
        [text("Username"), text("Email", { type: "email" }), password("Password")],
        [signUpForm],
      );

      expect(await filled(loginItem(), page)).toEqual({
        Username: "jane@example.com",
        Email: "jane@example.com",
        Password: "saved-password",
      });
    });

    it("skips a hidden email and a hidden decoy password", async () => {
      const page = pageWith([
        text("Email", { opid: "hidden email", type: "email", viewable: false }),
        password("Password", { opid: "decoy", viewable: false }),
        text("Email", { type: "email" }),
        password("Password"),
      ]);

      expect(await filled(loginItem(), page)).toEqual({
        Email: "jane@example.com",
        Password: "saved-password",
      });
    });

    it("fills only the current password of a change form", async () => {
      expect(await filled(loginItem(), pageWith(changeForm))).toEqual({
        "Current password": "saved-password",
      });
    });

    it("fills only the current password when the change form looks like a login form", async () => {
      const page = pageWith(
        [
          text("Username"),
          password("Password", { autoCompleteType: "current-password" }),
          password("New password"),
        ],
        [formWith({ htmlID: "login", htmlAncestorHeadings: ["Log in"] })],
      );

      expect(await filled(loginItem(), page)).not.toHaveProperty(["New password"]);
      expect(await filled(loginItem(), page)).toHaveProperty(["Password"], "saved-password");
    });

    it("fills neither password of a reset form", async () => {
      const page = pageWith(
        [password("New password"), password("Confirm new password")],
        [formWith({ htmlID: "reset-password", htmlAncestorHeadings: ["Reset your password"] })],
      );

      expect(await filled(loginItem(), page)).toEqual({});
    });

    const signUpPage = pageWith(
      [
        text("Email", { type: "email" }),
        password("New password"),
        password("Confirm new password"),
      ],
      [signUpForm],
    );

    it("fills the passwords of a sign-up form on request", async () => {
      expect(await filled(loginItem(), signUpPage)).toEqual({
        Email: "jane@example.com",
        "New password": "saved-password",
        "Confirm new password": "saved-password",
      });
    });

    it("leaves a sign-up form alone on page load", async () => {
      expect(await filled(loginItem(), signUpPage, onPageLoad)).toEqual({});
    });

    it("writes nothing for a value the login does not have", async () => {
      const page = pageWith(loginForm);

      expect(await filled(loginItem({ username: undefined }), page)).toEqual({
        Password: "saved-password",
      });
      expect(await filled(loginItem({ password: undefined }), page)).toEqual({
        Username: "jane@example.com",
      });
    });
  });

  describe("page details that the caller narrowed", () => {
    it("are classified with the fields that were left out, which stay empty", async () => {
      const whole = pageWith(changeForm);
      const newPasswordOnly = { ...whole, fields: whole.fields.slice(1, 2) };

      // On its own, this field could belong to a sign-up form, which gets the saved password.
      expect(await filled(loginItem(), newPasswordOnly, onRequest, whole)).toEqual({});
    });

    it("get values in the remaining fields only", async () => {
      const whole = pageWith(loginForm);
      const passwordOnly = { ...whole, fields: whole.fields.slice(1) };

      expect(await filled(loginItem(), passwordOnly, onRequest, whole)).toEqual({
        Password: "saved-password",
      });
    });
  });

  describe("a generated password", () => {
    const generated = () =>
      loginItem({ username: "", password: "generated", totp: undefined }, { id: undefined });
    const generateIn = (focusedFieldOpid: string): Partial<AutoFillOptions> => ({
      userInitiated: true,
      fillNewPassword: true,
      focusedFieldOpid,
      inlineMenuFillType: InlineMenuFillTypes.PasswordGeneration,
    });

    it("goes in a sign-up field whose label only says password", async () => {
      const page = pageWith([text("Email", { type: "email" }), password("Password")], [signUpForm]);

      expect(await filled(generated(), page, generateIn("Password"))).toEqual({
        Password: "generated",
      });
    });

    it("goes in the new passwords of a change form only", async () => {
      const whole = pageWith(changeForm);
      const values = { "New password": "generated", "Confirm new password": "generated" };

      expect(await filled(generated(), whole, generateIn("New password"))).toEqual(values);

      const narrowed = { ...whole, fields: whole.fields.slice(1) };
      expect(await filled(generated(), narrowed, generateIn("New password"), whole)).toEqual(
        values,
      );
    });

    it("does not go in a field on which the menu offers no password", async () => {
      expect(await filled(generated(), pageWith(loginForm), generateIn("Password"))).toEqual({});
    });

    // The menu lists saved logins on a new password too. Choosing one is not a generated password.
    it("is told apart from a saved login that was chosen on a new password", async () => {
      const page = pageWith([text("Email", { type: "email" }), password("Password")], [signUpForm]);

      expect(await filled(loginItem(), page, generateIn("Password"))).toEqual({
        Email: "jane@example.com",
        Password: "saved-password",
      });
    });
  });

  describe("card", () => {
    const cardForm = (form = "form"): Partial<AutofillField>[] =>
      ["Name on card", "Card number", "Expiration month", "Expiration year", "Security code"].map(
        (label) => text(label, { form, opid: form === "form" ? label : `${label} (${form})` }),
      );

    it("fills each value in the field with its role", async () => {
      expect(await filled(cardItem(), pageWith(cardForm()))).toEqual({
        "Name on card": "Jane Doe",
        "Card number": "4111111111111111",
        "Expiration month": "3",
        "Expiration year": "2031",
        "Security code": "123",
      });
    });

    it("fills both of two card forms", async () => {
      const page = pageWith(
        [...cardForm(), ...cardForm("second")],
        [formWith(), formWith({ opid: "second" })],
      );

      const values = await filled(cardItem(), page);

      expect(values["Card number"]).toBe("4111111111111111");
      expect(values["Card number (second)"]).toBe("4111111111111111");
    });

    it("stays in one form when the caller knows which one", async () => {
      const page = pageWith(
        [...cardForm(), ...cardForm("second")],
        [formWith(), formWith({ opid: "second" })],
      );

      const values = await filled(cardItem(), page, { ...onRequest, focusedFieldForm: "second" });

      expect(Object.keys(values).every((opid) => opid.endsWith("(second)"))).toBe(true);
      expect(values["Card number (second)"]).toBe("4111111111111111");
    });

    it("leaves an unknown field of a card form empty", async () => {
      const page = pageWith([...cardForm(), text("Reference")]);

      expect(await filled(cardItem(), page)).not.toHaveProperty("Reference");
    });

    const months = Array.from({ length: 12 }, (_, index): [string, string] => [
      `Month ${index + 1}`,
      `value-${index + 1}`,
    ]);

    // The same field, filled by both paths, has to get the same date.
    it.each<[string, Partial<AutofillField>[], Partial<CardView>]>([
      ["a combined date", [text("Expiration date", { placeholder: "MM/YY" })], {}],
      ["a date with a long year", [text("Expiration date", { placeholder: "MM/YYYY" })], {}],
      [
        "a date that starts with the year",
        [text("Expiration date", { placeholder: "YYYY-MM" })],
        {},
      ],
      ["a date without a hint", [text("Expiration date")], {}],
      ["a two-digit month", [text("Expiration month", { placeholder: "MM" })], {}],
      ["a two-digit year", [text("Expiration year", { placeholder: "YY" })], {}],
      ["a four-digit year", [text("Expiration year", { placeholder: "YYYY" })], { expYear: "31" }],
      ["a dropdown of months", [dropdown("Expiration month", months)], {}],
      [
        "a dropdown of months with a hint",
        [dropdown("Expiration month", [["Month", ""], ...months])],
        {},
      ],
      [
        "a dropdown of years",
        [
          dropdown("Expiration year", [
            ["30", "30"],
            ["31", "31"],
          ]),
        ],
        {},
      ],
    ])("writes %s as before", async (_, expiryFields, card) => {
      const page = pageWith([text("Card number"), ...expiryFields, text("Security code")]);
      setFlag(false);
      const before = await filled(cardItem(card), page);
      setFlag(true);

      const values = await filled(cardItem(card), page);

      expect(values).toEqual(before);
      expect(Object.keys(values)).toHaveLength(3);
    });
  });

  describe("identity", () => {
    it("fills each value in the field with its role", async () => {
      const page = pageWith(
        [
          "Title",
          "First name",
          "Middle name",
          "Last name",
          "Email",
          "Phone",
          "Company",
          "Address line 1",
          "Address line 2",
          "Address line 3",
          "City",
          "State",
          "Zip code",
          "Country",
        ].map((label) => text(label)),
      );

      expect(await filled(identityItem(), page)).toEqual({
        Title: "Dr",
        "First name": "Jane",
        "Middle name": "Q",
        "Last name": "Doe",
        Email: "jane@home.example",
        Phone: "555-0100",
        Company: "Acme",
        "Address line 1": "1 Main St",
        "Address line 2": "Suite 2",
        "Address line 3": "Floor 3",
        City: "Springfield",
        State: "IL",
        "Zip code": "62701",
        Country: "US",
      });
    });

    it("composes a full name and an address as before", async () => {
      const page = pageWith([text("Full name"), text("Street address"), text("City")]);

      expect(await filled(identityItem(), page)).toEqual({
        "Full name": "Jane Q Doe",
        "Street address": "1 Main St, Suite 2, Floor 3",
        City: "Springfield",
      });
    });

    it.each<Partial<AutofillField>[]>([
      [text("Address"), text("City")],
      [text("Address"), text("Address line 2"), text("City")],
      [text("Address line 1"), text("City")],
    ])("writes the lines of an address as before", async (...fields) => {
      setFlag(false);
      const before = await filled(identityItem(), pageWith(fields));
      setFlag(true);

      expect(await filled(identityItem(), pageWith(fields))).toEqual(before);
    });

    it("does not write the first name to a last name field", async () => {
      expect(await filled(identityItem(), pageWith([text("Last name"), text("City")]))).toEqual({
        "Last name": "Doe",
        City: "Springfield",
      });
    });

    it("writes nothing for a value that no field asks for", async () => {
      const values = await filled(identityItem(), pageWith([text("First name"), text("City")]));

      expect(Object.values(values)).not.toContain("555-0100");
    });

    it("fills the name and email of a sign-up form", async () => {
      const page = pageWith(
        [
          text("First name"),
          text("Last name"),
          text("Email", { type: "email" }),
          password("Password"),
        ],
        [signUpForm],
      );

      expect(await filled(identityItem(), page)).toEqual({
        "First name": "Jane",
        "Last name": "Doe",
        Email: "jane@home.example",
      });
    });

    it("fills a repeated email field", async () => {
      const page = pageWith([text("Email", { type: "email" }), text("Confirm email")]);

      expect(await filled(identityItem(), page)).toEqual({
        Email: "jane@home.example",
        "Confirm email": "jane@home.example",
      });
    });

    it("fills a billing and a delivery form", async () => {
      const page = pageWith(
        ["billing", "delivery"].flatMap((form) => [
          text("City", { opid: `${form} city`, form }),
          text("Zip code", { opid: `${form} zip`, form }),
        ]),
        [formWith({ opid: "billing" }), formWith({ opid: "delivery" })],
      );

      expect(await filled(identityItem(), page)).toEqual({
        "billing city": "Springfield",
        "billing zip": "62701",
        "delivery city": "Springfield",
        "delivery zip": "62701",
      });
    });

    describe("a dropdown of states or countries", () => {
      const fullNames: [string, string][] = [
        ["Canada", "Canada"],
        ["United States", "United States"],
      ];
      const shortCodes: [string, string][] = [
        ["Canada", "CA"],
        ["United States", "US"],
      ];
      const states: [string, string][] = [
        ["Illinois", "Illinois"],
        ["Ohio", "Ohio"],
      ];
      const fillCountry = (options: [string, string][], identity: Partial<IdentityView> = {}) =>
        filled(identityItem(identity), pageWith([text("City"), dropdown("Country", options)]));

      it("gets the short code when it has one", async () => {
        expect(await fillCountry(shortCodes)).toHaveProperty("Country", "US");
      });

      it("gets the item's own value when it has no short code", async () => {
        expect(await fillCountry(fullNames)).toHaveProperty("Country", "United States");
        expect(
          await filled(identityItem(), pageWith([text("City"), dropdown("State", states)])),
        ).toHaveProperty("State", "Illinois");
      });

      it("gets the item's own value when that has no short code", async () => {
        const options: [string, string][] = [["Atlantis", "atl"]];

        expect(await fillCountry(options, { country: "Atlantis" })).toHaveProperty(
          "Country",
          "atl",
        );
      });

      it("stays as it is when neither matches", async () => {
        expect(await fillCountry([["Canada", "Canada"]])).not.toHaveProperty("Country");
      });

      it("stays as before when the flag is off", async () => {
        setFlag(false);

        expect(await fillCountry(fullNames)).not.toHaveProperty("Country");
        expect(await fillCountry(shortCodes)).toHaveProperty("Country", "US");
      });

      it("leaves a text field without a short code empty, as before", async () => {
        const page = pageWith([text("City"), text("Country")]);

        expect(await filled(identityItem({ country: "Atlantis" }), page)).not.toHaveProperty(
          "Country",
        );
      });
    });
  });

  describe("a fill the user did not ask for", () => {
    // A first name beside the login fields leaves it open whether this is a login or a sign-up form.
    const uncertain = pageWith([text("First name"), text("Username"), password("Password")]);

    it("fills a certain login form on page load", async () => {
      expect(await filled(loginItem(), pageWith(loginForm), onPageLoad)).toEqual({
        Username: "jane@example.com",
        Password: "saved-password",
      });
    });

    it("leaves a lone username on page load", async () => {
      expect(await filled(loginItem(), pageWith([text("Username")]), onPageLoad)).toEqual({});
    });

    it("leaves the email of a newsletter on page load", async () => {
      const page = pageWith(
        [text("Email", { type: "email" })],
        [formWith({ htmlAncestorHeadings: ["Subscribe to our newsletter"] })],
      );

      expect(
        await filled(loginItem(), page, { ...onPageLoad, skipUsernameOnlyFill: false }),
      ).toEqual({});
    });

    it("fills and submits an automated login", async () => {
      const { script } = await run(loginItem(), pageWith(loginForm), bySignInPolicy);

      expect(valuesIn(script)).toEqual({
        Username: "jane@example.com",
        Password: "saved-password",
      });
      expect(script?.autosubmit).toEqual(["form"]);
      expect(tabSendMessage.mock.lastCall?.[1].command).toBe("triggerAutoSubmitLogin");
    });

    it("submits formless fields", async () => {
      const page = pageWith(
        loginForm.map((field): Partial<AutofillField> => ({ ...field, form: undefined })),
        [],
      );

      const { script } = await run(loginItem(), page, bySignInPolicy);

      expect(script?.autosubmit).toEqual([null]);
    });

    it("leaves new passwords empty in an automated login", async () => {
      const page = pageWith(
        [text("Email", { type: "email" }), password("New password")],
        [signUpForm],
      );

      const { outcome, script } = await run(loginItem(), page, bySignInPolicy);

      expect(outcome).toBe(AutofillOutcome.Absent);
      expect(script).toBeUndefined();
    });

    it.each<[string, Partial<AutoFillOptions>]>([
      ["a page load", { ...onPageLoad, skipUsernameOnlyFill: false }],
      ["an automated login", bySignInPolicy],
      ["a caller that does not say who asked", { fillNewPassword: true }],
    ])("leaves an uncertain field for %s, which it fills on request", async (_, options) => {
      expect(await filled(loginItem(), uncertain)).toHaveProperty(["Password"], "saved-password");

      const { outcome, script } = await run(loginItem(), uncertain, options);
      expect(outcome).toBe(AutofillOutcome.Absent);
      expect(script).toBeUndefined();
    });

    it("submits nothing when only a custom field was filled", async () => {
      const field = Object.assign(new FieldView(), {
        name: "First name",
        value: "42",
        type: FieldType.Text,
      });

      const { script } = await run(loginItem({}, { fields: [field] }), uncertain, bySignInPolicy);

      expect(valuesIn(script)).toEqual({ "First name": "42" });
      expect(script?.autosubmit).toBeFalsy();
    });
  });

  describe("paths that stay the same", () => {
    const customField = (properties: Partial<FieldView>) =>
      Object.assign(new FieldView(), { type: FieldType.Text, ...properties });

    async function onBothPaths(cipher: CipherView, page: AutofillPageDetails) {
      setFlag(false);
      const before = await run(cipher, page);
      setFlag(true);
      return { before: before.script, after: (await run(cipher, page)).script };
    }

    it("fills custom and linked fields with the same script", async () => {
      const cipher = loginItem(
        {},
        {
          fields: [
            customField({ name: "favorite color", value: "green" }),
            customField({ name: "agree", value: undefined, type: FieldType.Boolean }),
            customField({
              name: "account key",
              type: FieldType.Linked,
              linkedId: LoginLinkedId.Password,
            }),
          ],
        },
      );
      const page = pageWith([
        text("Favorite color"),
        text("Agree"),
        text("Account key"),
        text("Custom span", { tagName: "span", viewable: false }),
      ]);

      const { before, after } = await onBothPaths(cipher, page);

      expect(valuesIn(after)).toEqual({
        "Favorite color": "green",
        Agree: "false",
        "Account key": "saved-password",
      });
      expect(after).toEqual(before);
    });

    it("writes nothing else to a field that a custom field took", async () => {
      const cipher = loginItem(
        {},
        { fields: [customField({ name: "username", value: "from the custom field" })] },
      );

      expect(await filled(cipher, pageWith(loginForm))).toEqual({
        Username: "from the custom field",
        Password: "saved-password",
      });
    });

    it("fills an SSH key with the same script", async () => {
      const cipher = cipherOf(CipherType.SshKey, {
        name: "Work laptop",
        sshKey: Object.assign(new SshKeyView(), { publicKey: "ssh-ed25519 AAAA" }),
      });
      const page = pageWith([
        text("Title"),
        text("Key", { type: "textarea", tagName: "textarea", placeholder: "Begins with ssh-rsa" }),
      ]);

      const { before, after } = await onBothPaths(cipher, page);

      expect(valuesIn(after)).toHaveProperty("Key", "ssh-ed25519 AAAA");
      expect(after).toEqual(before);
    });

    it("fills a page with Fill Assist rules with the same script", async () => {
      const page = pageWith([
        text("Search", {
          targeted: true,
          fieldQualifier: "username",
          formCategory: "account-login",
        }),
        password("New password", { targeted: true, fieldQualifier: "password" }),
        text("Username"),
      ]);

      const { before, after } = await onBothPaths(loginItem(), page);

      expect(valuesIn(after)).toEqual({
        Search: "jane@example.com",
        "New password": "saved-password",
      });
      expect(after).toEqual(before);
    });
  });

  describe("protections around the fill", () => {
    const inFrame = (page: AutofillPageDetails, url: string) => ({ ...page, url });

    it("refuses an untrusted frame when the caller does not allow it", async () => {
      const page = inFrame(pageWith(loginForm), "https://elsewhere.example");

      const { outcome, script } = await run(loginItem(), page, onPageLoad);

      expect(outcome).toBe(AutofillOutcome.Denied);
      expect(script).toBeUndefined();
    });

    it("marks an untrusted frame when the user asked for the fill", async () => {
      const page = inFrame(pageWith(loginForm), "https://elsewhere.example");

      expect((await run(loginItem(), page)).script?.untrustedIframe).toBe(true);
      expect((await run(loginItem(), pageWith(loginForm))).script?.untrustedIframe).toBe(false);
    });

    it("asks to confirm a fill on an insecure page", async () => {
      const page = inFrame(pageWith(loginForm), "http://example.com");

      expect((await run(loginItem(), page)).script?.requiresInsecurePageConfirmation).toBe(true);
    });

    it.each<[string, Partial<AutofillField>]>([
      ["hidden", { viewable: false }],
      ["read-only", { readonly: true }],
      ["disabled", { disabled: true }],
    ])("writes nothing to a %s field", async (_, state) => {
      const with_ = (fields: Partial<AutofillField>[]) =>
        pageWith(fields.map((field) => ({ ...field, ...state })));

      expect(await filled(loginItem(), with_(loginForm))).toEqual({});
      expect(await filled(cardItem(), with_([text("Card number"), text("Security code")]))).toEqual(
        {},
      );
      expect(await filled(identityItem(), with_([text("First name"), text("City")]))).toEqual({});
    });

    it("keeps a password that is already there when only empty fields may be filled", async () => {
      const page = pageWith([text("Username"), password("Password", { value: "typed" })]);

      expect(await filled(loginItem(), page, onPageLoad)).toEqual({});
      expect(await filled(loginItem(), page, { ...onRequest, onlyEmptyFields: true })).toEqual({
        Username: "jane@example.com",
      });
    });
  });
});
