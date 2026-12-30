import { mock, MockProxy } from "jest-mock-extended";

import AutofillField from "../models/autofill-field";
import AutofillForm from "../models/autofill-form";
import AutofillPageDetails from "../models/autofill-page-details";
import { createAutofillFormMock } from "../spec/autofill-mocks";

import { AutoFillConstants } from "./autofill-constants";
import { InlineMenuFieldQualificationService } from "./inline-menu-field-qualification.service";

describe("InlineMenuFieldQualificationService", () => {
  let pageDetails: MockProxy<AutofillPageDetails>;
  let inlineMenuFieldQualificationService: InlineMenuFieldQualificationService;

  beforeEach(() => {
    pageDetails = mock<AutofillPageDetails>({
      forms: {},
      fields: [],
    });
    inlineMenuFieldQualificationService = new InlineMenuFieldQualificationService();
  });

  describe("isFieldForLoginForm", () => {
    it("does not disqualify totp fields for premium users", () => {
      inlineMenuFieldQualificationService["premiumEnabled"] = true;
      const field = mock<AutofillField>({
        type: "text",
        autoCompleteType: "one-time-code",
        htmlName: "totp",
        htmlID: "totp",
        placeholder: "totp",
      });

      expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
        true,
      );
    });

    it("disqualifies totp fields for non-premium users", () => {
      inlineMenuFieldQualificationService["premiumEnabled"] = false;
      const field = mock<AutofillField>({
        type: "text",
        autoCompleteType: "one-time-code",
        htmlName: "totp",
        htmlID: "totp",
        placeholder: "totp",
      });

      expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
        false,
      );
    });

    describe("qualifying a password field for a login form", () => {
      describe("an invalid password field", () => {
        it("has a `new-password` autoCompleteType", () => {
          const field = mock<AutofillField>({
            type: "password",
            autoCompleteType: "new-password",
            htmlName: "input-password",
            htmlID: "input-password",
            placeholder: "input-password",
          });

          expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
            false,
          );
        });

        it("has a keyword value that indicates the field is for a create account form", () => {
          const field = mock<AutofillField>({
            type: "password",
            placeholder: "create account password",
            autoCompleteType: "",
            htmlName: "input-password",
            htmlID: "input-password",
          });

          expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
            false,
          );
        });

        it("has a type that is an excluded type", () => {
          AutoFillConstants.ExcludedAutofillLoginTypes.forEach((excludedType) => {
            const field = mock<AutofillField>({
              type: excludedType,
              autoCompleteType: "",
            });

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });
        });

        it("has an attribute present on the FieldIgnoreList, indicating that the field is a captcha", () => {
          AutoFillConstants.FieldIgnoreList.forEach((attribute, index) => {
            const field = mock<AutofillField>({
              type: "password",
              htmlID: index === 0 ? attribute : "",
              htmlName: index === 1 ? attribute : "",
              placeholder: index > 1 ? attribute : "",
              autoCompleteType: "",
            });

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });
        });

        it("has a type other than `password` or `text`", () => {
          const field = mock<AutofillField>({
            type: "number",
            htmlID: "not-password",
            htmlName: "not-password",
            placeholder: "not-password",
            autoCompleteType: "",
          });

          expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
            false,
          );
        });

        it("has a type of `text` without an attribute that indicates the field is a password field", () => {
          const field = mock<AutofillField>({
            type: "text",
            htmlID: "something-else",
            htmlName: "something-else",
            placeholder: "something-else",
            autoCompleteType: "",
          });

          expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
            false,
          );
        });

        it("has a type of `text` and contains attributes that indicates the field is a search field", () => {
          const field = mock<AutofillField>({
            type: "text",
            htmlID: "search",
            htmlName: "something-else",
            placeholder: "something-else",
            autoCompleteType: "",
          });

          expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
            false,
          );
        });

        describe("does not have a parent form element", () => {
          beforeEach(() => {
            pageDetails.forms = {};
          });

          it("on a page that has more than one password field", () => {
            const field = mock<AutofillField>({
              type: "password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
              form: "",
              autoCompleteType: "",
            });
            const secondField = mock<AutofillField>({
              type: "password",
              htmlID: "some-other-password",
              htmlName: "some-other-password",
              placeholder: "some-other-password",
              autoCompleteType: "",
            });
            pageDetails.fields = [field, secondField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });

          it("on a page that has more than one visible username field", () => {
            const field = mock<AutofillField>({
              type: "password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
              form: "",
              autoCompleteType: "",
            });
            const usernameField = mock<AutofillField>({
              type: "text",
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
              autoCompleteType: "",
            });
            const secondUsernameField = mock<AutofillField>({
              type: "text",
              htmlID: "some-other-user-username",
              htmlName: "some-other-user-username",
              placeholder: "some-other-user-username",
              autoCompleteType: "",
            });
            pageDetails.fields = [field, usernameField, secondUsernameField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });

          it("has a disabled `autocompleteType` value", () => {
            const field = mock<AutofillField>({
              type: "password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
              form: "",
              autoCompleteType: "off",
            });

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });
        });

        describe("has a parent form element", () => {
          let form: MockProxy<AutofillForm>;

          beforeEach(() => {
            form = mock<AutofillForm>({ opid: "validFormId" });
            pageDetails.forms = {
              validFormId: form,
            };
          });

          it("is structured with other password fields in the same form", () => {
            const field = mock<AutofillField>({
              type: "password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
              form: "validFormId",
              autoCompleteType: "",
            });
            const secondField = mock<AutofillField>({
              type: "password",
              htmlID: "some-other-password",
              htmlName: "some-other-password",
              placeholder: "some-other-password",
              form: "validFormId",
              autoCompleteType: "",
            });
            pageDetails.fields = [field, secondField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });
        });
      });

      describe("a valid password field", () => {
        it("has an autoCompleteType of `current-password`", () => {
          const field = mock<AutofillField>({
            type: "password",
            autoCompleteType: "current-password",
            htmlID: "user-password",
            htmlName: "user-password",
            placeholder: "user-password",
          });

          expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
            true,
          );
        });

        it("is structured on a page with a single set of username and password fields", () => {
          const field = mock<AutofillField>({
            type: "password",
            htmlID: "user-password",
            htmlName: "user-password",
            placeholder: "user-password",
            autoCompleteType: "",
          });
          const usernameField = mock<AutofillField>({
            type: "text",
            htmlID: "user-username",
            htmlName: "user-username",
            placeholder: "user-username",
            autoCompleteType: "",
          });
          pageDetails.fields = [field, usernameField];

          expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
            true,
          );
        });

        it("has a type of `text` with an attribute that indicates the field is a password field", () => {
          const field = mock<AutofillField>({
            type: "text",
            htmlID: null,
            htmlName: "user-password",
            placeholder: "user-password",
            autoCompleteType: "",
          });

          expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
            true,
          );
        });

        it("has a type of `text` with an autoCompleteType of `current-password`", () => {
          const field = mock<AutofillField>({
            type: "text",
            htmlID: null,
            htmlName: "something-else",
            placeholder: "something-else",
            autoCompleteType: "current-password",
          });

          expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
            true,
          );
        });

        it("has a type of `text` with a space-separated autoCompleteType including `current-password`", () => {
          const field = mock<AutofillField>({
            type: "text",
            htmlID: null,
            htmlName: "something-else",
            placeholder: "something-else",
            autoCompleteType: "current-password webauthn",
          });

          expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
            true,
          );
        });

        it.each(["label-aria", "label-tag", "label-top"])(
          "has a type of `text` with the word `password` in %s",
          (attr) => {
            const field = mock<AutofillField>({
              type: "text",
              htmlID: null,
              htmlName: "something-else",
              placeholder: "something-else",
              autoCompleteType: "",
              [attr]: "Password",
            });

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          },
        );

        it("has a type of `text` with an htmlName matching the `passwd` token", () => {
          // Gmail-style name attribute. Catches the Gmail case without
          // relying on the English-language aria-label signal.
          const field = mock<AutofillField>({
            type: "text",
            htmlID: null,
            htmlName: "Passwd",
            placeholder: "",
            autoCompleteType: "",
          });

          expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
            true,
          );
        });

        it("qualifies a Gmail-shaped password input with Show-password checked", () => {
          // Gmail's password input with "Show password" checked: type flips
          // to text and autocomplete goes to "off", but aria-label and
          // name="Passwd" are stable signals.
          const field = mock<AutofillField>({
            type: "text",
            htmlID: null,
            htmlName: "Passwd",
            placeholder: "",
            autoCompleteType: "off",
            "label-aria": "Enter your password",
          });

          expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
            true,
          );
        });

        describe("does not have a parent form element", () => {
          it("is the only password field on the page, has one username field on the page, and has a non-disabled `autocompleteType` value", () => {
            pageDetails.forms = {};
            const field = mock<AutofillField>({
              type: "password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
              form: "",
              autoCompleteType: "current-password",
            });
            const usernameField = mock<AutofillField>({
              type: "text",
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
              autoCompleteType: "",
            });
            pageDetails.fields = [field, usernameField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });
        });

        describe("has a parent form element", () => {
          let form: MockProxy<AutofillForm>;

          beforeEach(() => {
            form = mock<AutofillForm>({ opid: "validFormId" });
            pageDetails.forms = {
              validFormId: form,
            };
          });

          it("is the only password field within the form and has a visible username field", () => {
            const field = mock<AutofillField>({
              type: "password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
              form: "validFormId",
              autoCompleteType: "",
            });
            const secondPasswordField = mock<AutofillField>({
              type: "password",
              htmlID: "some-other-password",
              htmlName: "some-other-password",
              placeholder: "some-other-password",
              form: "anotherFormId",
              autoCompleteType: "",
            });
            const usernameField = mock<AutofillField>({
              type: "text",
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
              form: "validFormId",
              autoCompleteType: "",
            });
            pageDetails.fields = [field, secondPasswordField, usernameField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });

          it("is the only password field within the form and has a non-disabled `autocompleteType` value", () => {
            const field = mock<AutofillField>({
              type: "password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
              form: "validFormId",
              autoCompleteType: "",
            });
            const secondPasswordField = mock<AutofillField>({
              type: "password",
              htmlID: "some-other-password",
              htmlName: "some-other-password",
              placeholder: "some-other-password",
              form: "anotherFormId",
              autoCompleteType: "",
            });
            pageDetails.fields = [field, secondPasswordField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });
        });
      });
    });

    describe("qualifying a username field for a login form", () => {
      describe("an invalid username field", () => {
        ["username", "email"].forEach((autoCompleteType) => {
          it(`has a ${autoCompleteType} 'autoCompleteType' value when structured on a page with new password fields`, () => {
            const field = mock<AutofillField>({
              type: "text",
              autoCompleteType,
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
            });
            const passwordField = mock<AutofillField>({
              type: "password",
              autoCompleteType: "new-password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "new password",
            });
            pageDetails.fields = [field, passwordField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });
        });

        ["new", "change", "neue", "ändern", "register", "create", "registration"].forEach(
          (keyword) => {
            it(`has a keyword of ${keyword} that indicates a 'new or changed' username is being filled`, () => {
              const field = mock<AutofillField>({
                type: "text",
                autoCompleteType: "",
                htmlID: "user-username",
                htmlName: "user-username",
                placeholder: `${keyword} username`,
              });

              expect(
                inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
              ).toBe(false);
            });
          },
        );

        describe("carries a non-login signal", () => {
          it("is in a form whose htmlID contains a non-login keyword", () => {
            const field = mock<AutofillField>({
              type: "email",
              autoCompleteType: "",
              htmlID: "email",
              htmlName: "email",
              placeholder: "Your email",
              form: "validFormId",
            });
            pageDetails.forms = {
              validFormId: mock<AutofillForm>({
                opid: "validFormId",
                htmlID: "newsletter-signup",
                htmlName: "",
                htmlAction: "",
              }),
            };
            pageDetails.fields = [field];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });

          it("has a non-login keyword in its own placeholder even when the form is generic", () => {
            const field = mock<AutofillField>({
              type: "email",
              autoCompleteType: "",
              htmlID: "email",
              htmlName: "email",
              placeholder: "Newsletter email",
              form: "validFormId",
            });
            pageDetails.forms = {
              validFormId: mock<AutofillForm>({
                opid: "validFormId",
                htmlID: "form",
                htmlName: "form",
                htmlAction: "/submit",
              }),
            };
            pageDetails.fields = [field];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });

          it("has a sibling field carrying a non-login keyword in the same form", () => {
            const field = mock<AutofillField>({
              type: "email",
              autoCompleteType: "",
              htmlID: "email",
              htmlName: "email",
              placeholder: "Email",
              form: "validFormId",
            });
            const sibling = mock<AutofillField>({
              type: "checkbox",
              autoCompleteType: "",
              htmlID: "newsletter-optin",
              htmlName: "newsletter",
              placeholder: "",
              form: "validFormId",
            });
            pageDetails.forms = {
              validFormId: mock<AutofillForm>({
                opid: "validFormId",
                htmlID: "form",
                htmlName: "form",
                htmlAction: "/submit",
              }),
            };
            pageDetails.fields = [field, sibling];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });
        });

        describe("structural-ambiguity tie-breaker (single email-typed field, no password anywhere)", () => {
          it("disqualifies when the parent form's htmlClass carries an ambiguous keyword (e.g. 'subscribe')", () => {
            const field = mock<AutofillField>({
              type: "email",
              autoCompleteType: "",
              htmlID: "email",
              htmlName: "email",
              placeholder: "Your email",
              form: "validFormId",
            });
            pageDetails.forms = {
              validFormId: mock<AutofillForm>({
                opid: "validFormId",
                htmlID: "",
                htmlName: "",
                htmlAction: "",
                htmlClass: "subscribe-form",
                htmlAncestorHeadings: [],
              }),
            };
            pageDetails.fields = [field];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });

          it("disqualifies when ancestor heading text carries an ambiguous keyword", () => {
            const field = mock<AutofillField>({
              type: "email",
              autoCompleteType: "",
              htmlID: "email",
              htmlName: "email",
              placeholder: "Enter email address",
              form: "validFormId",
            });
            pageDetails.forms = {
              validFormId: mock<AutofillForm>({
                opid: "validFormId",
                htmlID: "",
                htmlName: "",
                htmlAction: "",
                htmlClass: "m-form__m-inputwrap",
                htmlAncestorHeadings: ["Subscribe to our newsletter"],
              }),
            };
            pageDetails.fields = [field];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });

          it("preserves the default-to-login behavior on legitimate multistep logins (no surrounding signals)", () => {
            const field = mock<AutofillField>({
              type: "email",
              autoCompleteType: "",
              htmlID: "user-email",
              htmlName: "user-email",
              placeholder: "Email",
              form: "validFormId",
            });
            pageDetails.forms = {
              validFormId: mock<AutofillForm>({
                opid: "validFormId",
                htmlID: "login",
                htmlName: "login",
                htmlAction: "/auth",
                htmlClass: "login-form",
                htmlAncestorHeadings: ["Sign in to your account"],
              }),
            };
            pageDetails.fields = [field];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });

          it("disqualifies a formless field whose own attributes carry an ambiguous keyword", () => {
            const field = mock<AutofillField>({
              type: "email",
              autoCompleteType: "",
              htmlID: "newsletter-email",
              htmlName: "email",
              placeholder: "Subscribe with your email",
              form: undefined,
            });
            pageDetails.forms = {};
            pageDetails.fields = [field];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });
        });

        describe("does not have a parent form element", () => {
          beforeEach(() => {
            pageDetails.forms = {};
          });

          it("is structured on a page with multiple password fields", () => {
            const field = mock<AutofillField>({
              type: "text",
              autoCompleteType: "",
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
            });
            const passwordField = mock<AutofillField>({
              type: "password",
              autoCompleteType: "current-password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
            });
            const secondPasswordField = mock<AutofillField>({
              type: "password",
              autoCompleteType: "current-password",
              htmlID: "some-other-password",
              htmlName: "some-other-password",
              placeholder: "some-other-password",
            });
            pageDetails.fields = [field, passwordField, secondPasswordField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });
        });

        describe("has a parent form element", () => {
          let form: AutofillForm;

          beforeEach(() => {
            form = createAutofillFormMock({ opid: "validFormId" });
            pageDetails.forms = {
              validFormId: form,
            };
          });

          it("is structured on a page with no password fields and has a disabled `autoCompleteType` value", () => {
            const field = mock<AutofillField>({
              type: "text",
              autoCompleteType: "off",
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
              form: "validFormId",
            });
            pageDetails.fields = [field];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });

          it("is structured on a page with no password fields but has other types of fields in the form", () => {
            const field = mock<AutofillField>({
              type: "text",
              autoCompleteType: "",
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
              form: "validFormId",
            });
            const otherField = mock<AutofillField>({
              type: "number",
              autoCompleteType: "",
              htmlID: "some-other-field",
              htmlName: "some-other-field",
              placeholder: "some-other-field",
              form: "validFormId",
            });
            pageDetails.fields = [field, otherField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });

          it("is structured on a page with no password fields and has a visible checkbox in the form", () => {
            const field = mock<AutofillField>({
              type: "text",
              autoCompleteType: "",
              htmlID: "username",
              htmlName: "username",
              placeholder: "username",
              form: "validFormId",
              viewable: true,
            });
            const checkboxField = mock<AutofillField>({
              type: "checkbox",
              autoCompleteType: "",
              htmlID: "cookie-agree",
              htmlName: "cookie-agree",
              placeholder: "",
              form: "validFormId",
              viewable: true,
            });
            pageDetails.fields = [field, checkboxField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });

          it("is structured on a page with no password fields and has hidden textarea fields in the form", () => {
            const field = mock<AutofillField>({
              type: "email",
              autoCompleteType: "",
              htmlID: "email",
              htmlName: "email",
              placeholder: "",
              form: "validFormId",
              viewable: false,
            });
            const captchaTextarea1 = mock<AutofillField>({
              type: "textarea",
              autoCompleteType: "",
              htmlID: "g-recaptcha-response",
              htmlName: "g-recaptcha-response",
              placeholder: "",
              form: "validFormId",
              viewable: false,
            });
            const captchaTextarea2 = mock<AutofillField>({
              type: "textarea",
              autoCompleteType: "",
              htmlID: "h-captcha-response",
              htmlName: "h-captcha-response",
              placeholder: "",
              form: "validFormId",
              viewable: false,
            });
            pageDetails.fields = [field, captchaTextarea1, captchaTextarea2];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });

          it("is structured on a page with multiple viewable password fields", () => {
            const field = mock<AutofillField>({
              type: "text",
              autoCompleteType: "",
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
              form: "validFormId",
            });
            const passwordField = mock<AutofillField>({
              type: "password",
              autoCompleteType: "current-password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
              form: "validFormId",
            });
            const secondPasswordField = mock<AutofillField>({
              type: "password",
              autoCompleteType: "current-password",
              htmlID: "some-other-password",
              htmlName: "some-other-password",
              placeholder: "some-other-password",
              form: "validFormId",
            });
            pageDetails.fields = [field, passwordField, secondPasswordField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(false);
          });

          it("will not exclude a field by autocomplete type when it is the only viewable password field on the page", () => {
            const field = mock<AutofillField>({
              type: "text",
              autoCompleteType: "off",
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
              form: "validFormId",
            });
            const passwordField = mock<AutofillField>({
              type: "password",
              autoCompleteType: "current-password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
              form: "validFormId",
              viewable: false,
            });
            const secondPasswordField = mock<AutofillField>({
              type: "password",
              autoCompleteType: "current-password",
              htmlID: "second-password",
              htmlName: "second-password",
              placeholder: "second-password",
              form: "validFormId",
              viewable: false,
            });
            pageDetails.fields = [field, passwordField, secondPasswordField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });
        });
      });

      describe("a valid username field", () => {
        ["username", "email"].forEach((autoCompleteType) => {
          it(`has a ${autoCompleteType} 'autoCompleteType' value`, () => {
            const field = mock<AutofillField>({
              type: "text",
              autoCompleteType,
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
            });
            const passwordField = mock<AutofillField>({
              type: "password",
              autoCompleteType: "current-password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
            });
            pageDetails.fields = [field, passwordField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });
        });

        describe("does not have a parent form element", () => {
          beforeEach(() => {
            pageDetails.forms = {};
          });

          it("is structured on a page with a single visible password field", () => {
            const field = mock<AutofillField>({
              type: "text",
              autoCompleteType: "off",
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
            });
            const passwordField = mock<AutofillField>({
              type: "password",
              autoCompleteType: "current-password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
            });
            pageDetails.fields = [field, passwordField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });

          it("is structured on a page with a single non-visible password field", () => {
            const field = mock<AutofillField>({
              type: "text",
              autoCompleteType: "off",
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
            });
            const passwordField = mock<AutofillField>({
              type: "password",
              autoCompleteType: "current-password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
              viewable: false,
            });
            pageDetails.fields = [field, passwordField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });

          it("has a non-disabled autoCompleteType and is structured on a page with no other password fields", () => {
            const field = mock<AutofillField>({
              type: "text",
              autoCompleteType: "",
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
            });

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });
        });

        describe("has a parent form element", () => {
          let form: MockProxy<AutofillForm>;

          beforeEach(() => {
            form = mock<AutofillForm>({ opid: "validFormId" });
            pageDetails.forms = {
              validFormId: form,
            };
          });

          it("is structured on a page with a single password field", () => {
            const field = mock<AutofillField>({
              type: "text",
              autoCompleteType: "",
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
              form: "validFormId",
            });
            const passwordField = mock<AutofillField>({
              type: "password",
              autoCompleteType: "current-password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
              form: "validFormId",
            });
            pageDetails.fields = [field, passwordField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });

          it("is structured on a page with a with no visible password fields and a non-disabled autocomplete type", () => {
            const field = mock<AutofillField>({
              type: "text",
              autoCompleteType: "",
              htmlID: "user-username",
              htmlName: "user-username",
              placeholder: "user-username",
              form: "validFormId",
            });
            const passwordField = mock<AutofillField>({
              type: "password",
              autoCompleteType: "current-password",
              htmlID: "user-password",
              htmlName: "user-password",
              placeholder: "user-password",
              form: "validFormId",
              viewable: false,
            });
            pageDetails.fields = [field, passwordField];

            expect(
              inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails),
            ).toBe(true);
          });
        });
      });
    });
  });

  describe("isFieldForCreditCardForm", () => {
    describe("an invalid credit card field", () => {
      it("has reference to a `new field` keyword", () => {
        const field = mock<AutofillField>({
          placeholder: "new credit card",
        });

        expect(
          inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
        ).toBe(false);
      });

      describe("does not have a parent form", () => {
        it("has no credit card number fields in the page details", () => {
          const field = mock<AutofillField>({
            placeholder: "name",
          });
          const secondField = mock<AutofillField>({
            placeholder: "card cvv",
            autoCompleteType: "cc-csc",
          });
          pageDetails.forms = {};
          pageDetails.fields = [field, secondField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(false);
        });

        it("has no credit card cvv fields in the page details", () => {
          const field = mock<AutofillField>({
            placeholder: "name",
          });
          const secondField = mock<AutofillField>({
            placeholder: "card number",
            autoCompleteType: "cc-number",
          });
          pageDetails.forms = {};
          pageDetails.fields = [field, secondField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(false);
        });

        it("is an identity first name field on a page that also has a card number and cvv field", () => {
          const field = mock<AutofillField>({
            htmlName: "firstName",
          });
          const cardNumberField = mock<AutofillField>({
            autoCompleteType: "cc-number",
          });
          const cardCvvField = mock<AutofillField>({
            autoCompleteType: "cc-csc",
          });
          pageDetails.forms = {};
          pageDetails.fields = [field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(false);
        });

        it("is an identity last name field on a page that also has a card number and cvv field", () => {
          const field = mock<AutofillField>({
            htmlName: "lastName",
          });
          const cardNumberField = mock<AutofillField>({
            autoCompleteType: "cc-number",
          });
          const cardCvvField = mock<AutofillField>({
            autoCompleteType: "cc-csc",
          });
          pageDetails.forms = {};
          pageDetails.fields = [field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(false);
        });

        it("is a first name field whose group label is 'Name *', on a page with a card number and cvv field", () => {
          // Reproduces nhhco.com: WPForms points the group label "Name *" at the first-name
          // input via for="…field_1". Multiple fields on the page carry "name" as a token
          // (first name via label "Name *", company via label "Company Name"), so the count
          // gate blocks the ambiguous match.
          const field = mock<AutofillField>({
            htmlName: "wpforms[fields][1][first]",
            htmlClass: "wpforms-field-name-first",
            "label-tag": "Name *",
          });
          const companyField = mock<AutofillField>({
            htmlName: "wpforms[fields][6]",
            htmlClass: "wpforms-field-large",
            "label-tag": "Company Name",
          });
          const cardNumberField = mock<AutofillField>({
            htmlClass: "wpforms-field-authorize_net-cardnumber",
            autoCompleteType: "cc-number",
          });
          const cardCvvField = mock<AutofillField>({
            htmlClass: "wpforms-field-authorize_net-cardcvc",
            autoCompleteType: "cc-csc",
          });
          pageDetails.forms = {};
          pageDetails.fields = [field, companyField, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(false);
        });

        it("is a company name field whose label is 'Company Name', on a page that also has a first name field, card number, and cvv field", () => {
          // Reproduces nhhco.com: "Company Name" label produces "name" as a token after
          // space-splitting. Multiple fields carry "name" so the count gate blocks the match.
          const firstNameField = mock<AutofillField>({
            htmlName: "wpforms[fields][1][first]",
            htmlClass: "wpforms-field-name-first",
            "label-tag": "Name *",
          });
          const field = mock<AutofillField>({
            htmlName: "wpforms[fields][6]",
            htmlClass: "wpforms-field-large",
            "label-tag": "Company Name",
          });
          const cardNumberField = mock<AutofillField>({
            htmlClass: "wpforms-field-authorize_net-cardnumber",
            autoCompleteType: "cc-number",
          });
          const cardCvvField = mock<AutofillField>({
            htmlClass: "wpforms-field-authorize_net-cardcvc",
            autoCompleteType: "cc-csc",
          });
          pageDetails.forms = {};
          pageDetails.fields = [firstNameField, field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(false);
        });
      });

      describe("has a parent form", () => {
        let form: MockProxy<AutofillForm>;

        beforeEach(() => {
          form = mock<AutofillForm>({ opid: "validFormId" });
          pageDetails.forms = {
            validFormId: form,
          };
        });

        it("does not have a credit card number field within the same form", () => {
          const field = mock<AutofillField>({
            placeholder: "name",
            form: "validFormId",
          });
          const cardCvvField = mock<AutofillField>({
            placeholder: "card cvv",
            autoCompleteType: "cc-csc",
            form: "validFormId",
          });
          pageDetails.fields = [field, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(false);
        });

        it("does not contain a cvv field within the same form", () => {
          const field = mock<AutofillField>({
            placeholder: "name",
            form: "validFormId",
          });
          const cardNumberField = mock<AutofillField>({
            placeholder: "card number",
            autoCompleteType: "cc-number",
            form: "validFormId",
          });

          pageDetails.fields = [field, cardNumberField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(false);
        });

        it("is an identity first name field within a form that also has a card number and cvv field", () => {
          const field = mock<AutofillField>({
            htmlName: "firstName",
            form: "validFormId",
          });
          const cardNumberField = mock<AutofillField>({
            autoCompleteType: "cc-number",
            form: "validFormId",
          });
          const cardCvvField = mock<AutofillField>({
            autoCompleteType: "cc-csc",
            form: "validFormId",
          });
          pageDetails.fields = [field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(false);
        });

        it("is an identity last name field within a form that also has a card number and cvv field", () => {
          const field = mock<AutofillField>({
            htmlName: "lastName",
            form: "validFormId",
          });
          const cardNumberField = mock<AutofillField>({
            autoCompleteType: "cc-number",
            form: "validFormId",
          });
          const cardCvvField = mock<AutofillField>({
            autoCompleteType: "cc-csc",
            form: "validFormId",
          });
          pageDetails.fields = [field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(false);
        });

        it("is a first name field whose group label is 'Name *', within a form that also has a last name, company name, and card fields", () => {
          // Reproduces nhhco.com: WPForms points the group label "Name *" at the first-name
          // input via for="…field_1". Multiple fields in the same form carry "name" as a token
          // (first name via label "Name *", company via label "Company Name"), so the count gate
          // blocks the ambiguous match.
          const field = mock<AutofillField>({
            htmlName: "wpforms[fields][1][first]",
            htmlClass: "wpforms-field-name-first",
            "label-tag": "Name *",
            form: "validFormId",
          });
          const companyField = mock<AutofillField>({
            htmlName: "wpforms[fields][6]",
            htmlClass: "wpforms-field-large",
            "label-tag": "Company Name",
            form: "validFormId",
          });
          const cardNumberField = mock<AutofillField>({
            htmlClass: "wpforms-field-authorize_net-cardnumber",
            autoCompleteType: "cc-number",
            form: "validFormId",
          });
          const cardCvvField = mock<AutofillField>({
            htmlClass: "wpforms-field-authorize_net-cardcvc",
            autoCompleteType: "cc-csc",
            form: "validFormId",
          });
          pageDetails.fields = [field, companyField, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(false);
        });

        it("is a company name field whose label is 'Company Name', within a form that also has a first name and card fields", () => {
          // Reproduces nhhco.com: "Company Name" label produces "name" as a token after
          // space-splitting. Multiple fields carry "name" so the count gate blocks the match.
          const firstNameField = mock<AutofillField>({
            htmlName: "wpforms[fields][1][first]",
            htmlClass: "wpforms-field-name-first",
            "label-tag": "Name *",
            form: "validFormId",
          });
          const field = mock<AutofillField>({
            htmlName: "wpforms[fields][6]",
            htmlClass: "wpforms-field-large",
            "label-tag": "Company Name",
            form: "validFormId",
          });
          const cardNumberField = mock<AutofillField>({
            htmlClass: "wpforms-field-authorize_net-cardnumber",
            autoCompleteType: "cc-number",
            form: "validFormId",
          });
          const cardCvvField = mock<AutofillField>({
            htmlClass: "wpforms-field-authorize_net-cardcvc",
            autoCompleteType: "cc-csc",
            form: "validFormId",
          });
          pageDetails.fields = [firstNameField, field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(false);
        });
      });
    });

    describe("a valid credit card field", () => {
      describe("does not have a parent form", () => {
        it("is structured on a page with a single credit card number field and a single cvv field", () => {
          const field = mock<AutofillField>({
            placeholder: "cardholder",
          });
          const cardNumberField = mock<AutofillField>({
            placeholder: "card number",
            autoCompleteType: "cc-number",
          });
          const cardCvvField = mock<AutofillField>({
            placeholder: "card cvv",
            autoCompleteType: "cc-csc",
          });
          pageDetails.forms = {};
          pageDetails.fields = [field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(true);
        });

        it("has htmlName='name' (exact keyword) on a page with a card number and cvv field", () => {
          const field = mock<AutofillField>({ htmlName: "name" });
          const cardNumberField = mock<AutofillField>({ autoCompleteType: "cc-number" });
          const cardCvvField = mock<AutofillField>({ autoCompleteType: "cc-csc" });
          pageDetails.forms = {};
          pageDetails.fields = [field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(true);
        });

        it("has htmlName='nameOnCard' with a 'Name on card' label on a page with a card number and cvv field", () => {
          // isCardholderNameByStructuralAttributes detects "nameoncard" contains both
          // "name" and "card" as substrings and qualifies the field.
          const field = mock<AutofillField>({
            htmlName: "nameOnCard",
            "label-tag": "Name on card",
          });
          const cardNumberField = mock<AutofillField>({ autoCompleteType: "cc-number" });
          const cardCvvField = mock<AutofillField>({ autoCompleteType: "cc-csc" });
          pageDetails.forms = {};
          pageDetails.fields = [field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(true);
        });

        it("has htmlName='nameOnCard' with no label on a page with a card number and cvv field", () => {
          // isCardholderNameByStructuralAttributes detects "nameoncard" contains both
          // "name" and "card" as substrings and qualifies the field.
          const field = mock<AutofillField>({ htmlName: "nameOnCard" });
          const cardNumberField = mock<AutofillField>({ autoCompleteType: "cc-number" });
          const cardCvvField = mock<AutofillField>({ autoCompleteType: "cc-csc" });
          pageDetails.forms = {};
          pageDetails.fields = [field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(true);
        });
      });

      describe("has a parent form", () => {
        let form: MockProxy<AutofillForm>;

        beforeEach(() => {
          form = mock<AutofillForm>({ opid: "validFormId" });
          pageDetails.forms = {
            validFormId: form,
          };
        });

        it("has a credit card number field and cvv field structured within the same form", () => {
          const field = mock<AutofillField>({
            placeholder: "cardholder",
            form: "validFormId",
          });
          const cardNumberField = mock<AutofillField>({
            placeholder: "card number",
            autoCompleteType: "cc-number",
            form: "validFormId",
          });
          const cardCvvField = mock<AutofillField>({
            placeholder: "card cvv",
            autoCompleteType: "cc-csc",
            form: "validFormId",
          });
          pageDetails.fields = [field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(true);
        });

        it("has htmlName='name' (exact keyword) within a form with a card number and cvv field", () => {
          const field = mock<AutofillField>({ htmlName: "name", form: "validFormId" });
          const cardNumberField = mock<AutofillField>({
            autoCompleteType: "cc-number",
            form: "validFormId",
          });
          const cardCvvField = mock<AutofillField>({
            autoCompleteType: "cc-csc",
            form: "validFormId",
          });
          pageDetails.fields = [field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(true);
        });

        it("has htmlName='nameOnCard' with a 'Name on card' label within a form with a card number and cvv field", () => {
          const field = mock<AutofillField>({
            htmlName: "nameOnCard",
            "label-tag": "Name on card",
            form: "validFormId",
          });
          const cardNumberField = mock<AutofillField>({
            autoCompleteType: "cc-number",
            form: "validFormId",
          });
          const cardCvvField = mock<AutofillField>({
            autoCompleteType: "cc-csc",
            form: "validFormId",
          });
          pageDetails.fields = [field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(true);
        });

        it("has htmlName='nameOnCard' with no label within a form with a card number and cvv field", () => {
          const field = mock<AutofillField>({ htmlName: "nameOnCard", form: "validFormId" });
          const cardNumberField = mock<AutofillField>({
            autoCompleteType: "cc-number",
            form: "validFormId",
          });
          const cardCvvField = mock<AutofillField>({
            autoCompleteType: "cc-csc",
            form: "validFormId",
          });
          pageDetails.fields = [field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(true);
        });

        it("has htmlName='nameOnCard' whose label-left contains 'Card Number' text that would otherwise match the card number keyword", () => {
          // Regression: DOM proximity scrapers can assign text from the card number label to
          // adjacent fields. Without the cardholder-name exclusion in the number-count gate,
          // nameOnCard would match the "number" keyword and inflate the count to 2, causing
          // the gate to return false before isCardholderNameByStructuralAttributes is reached.
          const field = mock<AutofillField>({
            htmlName: "nameOnCard",
            htmlID: "nameOnCard",
            "label-left": "Card Number",
            form: "validFormId",
          });
          const cardNumberField = mock<AutofillField>({
            autoCompleteType: "cc-number",
            form: "validFormId",
          });
          const cardCvvField = mock<AutofillField>({
            autoCompleteType: "cc-csc",
            form: "validFormId",
          });
          pageDetails.fields = [field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(true);
        });

        it("has htmlName='nameOnCard' when the card-number field's label text includes a CVV keyword that would otherwise inflate the CVV count", () => {
          // Regression: DOM proximity scrapers can assign adjacent label text to a card-number
          // field, causing it to also match CVV keywords (e.g. "cvv" token from a neighbouring
          // label). Without the card-number exclusion in the CVV-count gate, the card-number
          // field would be counted twice — once as a card-number and once as a CVV — inflating
          // the CVV count to 2, which causes the gate to return false before
          // isCardholderNameByStructuralAttributes is reached.
          const field = mock<AutofillField>({
            htmlName: "nameOnCard",
            htmlID: "nameOnCard",
            form: "validFormId",
          });
          const cardNumberField = mock<AutofillField>({
            htmlName: "cardNumber",
            htmlID: "cardNumber",
            autoCompleteType: "cc-number",
            // Proximity label scraper picked up the CVV field's label text
            "label-right": "CVV",
            form: "validFormId",
          });
          const cardCvvField = mock<AutofillField>({
            autoCompleteType: "cc-csc",
            form: "validFormId",
          });
          pageDetails.fields = [field, cardNumberField, cardCvvField];

          expect(
            inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
          ).toBe(true);
        });

        describe("matches card keywords within compound names, as before this change", () => {
          let cardNumberField: AutofillField;
          let cardCvvField: AutofillField;

          beforeEach(() => {
            cardNumberField = mock<AutofillField>({
              autoCompleteType: "cc-number",
              form: "validFormId",
            });
            cardCvvField = mock<AutofillField>({ autoCompleteType: "cc-csc", form: "validFormId" });
          });

          it("has a camelCase expiry htmlName like 'cardExpirationDate' with no label", () => {
            const field = mock<AutofillField>({
              htmlName: "cardExpirationDate",
              placeholder: "MM / YY",
              form: "validFormId",
            });
            pageDetails.fields = [field, cardNumberField, cardCvvField];

            expect(
              inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
            ).toBe(true);
          });

          it("has htmlName='fullName' as the only name field in the form", () => {
            const field = mock<AutofillField>({ htmlName: "fullName", form: "validFormId" });
            pageDetails.fields = [field, cardNumberField, cardCvvField];

            expect(
              inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
            ).toBe(true);
          });
        });
      });
    });
  });

  describe("isFieldForSshKeyForm", () => {
    it("qualifies a GitHub-shaped public key textarea via algorithm placeholder", () => {
      const field = mock<AutofillField>({
        tagName: "textarea",
        htmlName: "ssh_key[key]",
        htmlID: "ssh_key_key",
        placeholder: "Begins with 'ssh-rsa', 'ssh-ed25519'",
      });
      pageDetails.fields = [field];

      expect(inlineMenuFieldQualificationService.isFieldForSshKeyForm(field, pageDetails)).toBe(
        true,
      );
    });

    it("qualifies a GitLab-shaped public key textarea via data-supported-algorithms", () => {
      const field = mock<AutofillField>({
        tagName: "textarea",
        htmlName: "key[key]",
        htmlID: "key_key",
        dataSetValues: 'supportedAlgorithms: ["ssh-rsa","ssh-ed25519"]',
      });
      pageDetails.fields = [field];

      expect(inlineMenuFieldQualificationService.isFieldForSshKeyForm(field, pageDetails)).toBe(
        true,
      );
    });

    it("qualifies a title input when a public key field is present on the page", () => {
      const publicKeyField = mock<AutofillField>({
        tagName: "textarea",
        htmlName: "ssh_key[key]",
        placeholder: "Begins with 'ssh-rsa'",
        form: "validFormId",
      });
      const titleField = mock<AutofillField>({
        tagName: "input",
        type: "text",
        htmlName: "ssh_key[title]",
        form: "validFormId",
      });
      pageDetails.fields = [publicKeyField, titleField];

      expect(
        inlineMenuFieldQualificationService.isFieldForSshKeyForm(titleField, pageDetails),
      ).toBe(true);
    });

    it("does not qualify a title input when no public key field is present", () => {
      const titleField = mock<AutofillField>({
        tagName: "input",
        type: "text",
        htmlName: "ssh_key[title]",
        form: "validFormId",
      });
      pageDetails.fields = [titleField];

      expect(
        inlineMenuFieldQualificationService.isFieldForSshKeyForm(titleField, pageDetails),
      ).toBe(false);
    });

    it("does not qualify a single-line api_key input", () => {
      const field = mock<AutofillField>({
        tagName: "input",
        type: "text",
        htmlName: "api_key",
        htmlID: "api_key",
      });
      pageDetails.fields = [field];

      expect(inlineMenuFieldQualificationService.isFieldForSshKeyForm(field, pageDetails)).toBe(
        false,
      );
    });

    it("does not qualify a generic comment textarea", () => {
      const field = mock<AutofillField>({
        tagName: "textarea",
        htmlName: "comment",
        htmlID: "comment",
        placeholder: "Leave a comment",
      });
      pageDetails.fields = [field];

      expect(inlineMenuFieldQualificationService.isFieldForSshKeyForm(field, pageDetails)).toBe(
        false,
      );
    });
  });

  describe("isFieldForAccountCreationForm", () => {
    it("validates a field for an account creation if the field is formless but at least one new password field exists in the page details", () => {
      const field = mock<AutofillField>({
        placeholder: "username",
        autoCompleteType: "username",
        type: "text",
        htmlName: "username",
        htmlID: "username",
      });
      const passwordField = mock<AutofillField>({
        placeholder: "new password",
        autoCompleteType: "new-password",
        type: "password",
        htmlName: "new-password",
        htmlID: "new-password",
      });
      pageDetails.forms = {};
      pageDetails.fields = [field, passwordField];

      expect(
        inlineMenuFieldQualificationService.isFieldForAccountCreationForm(field, pageDetails),
      ).toBe(true);
    });

    it("validates a field for an account creation if the field is formless and contains an account creation keyword", () => {
      const field = mock<AutofillField>({
        placeholder: "register username",
        autoCompleteType: "username",
        type: "text",
        htmlName: "username",
        htmlID: "username",
      });
      pageDetails.forms = {};
      pageDetails.fields = [field];

      expect(
        inlineMenuFieldQualificationService.isFieldForAccountCreationForm(field, pageDetails),
      ).toBe(true);
    });
  });

  describe("isFieldForIdentityUsername", () => {
    it("returns true if the field contains a keyword indicating that it is for a username field", () => {
      const field = mock<AutofillField>({
        placeholder: "user-name",
        autoCompleteType: "",
        type: "text",
        htmlName: "user-name",
        htmlID: "user-name",
      });

      expect(inlineMenuFieldQualificationService.isFieldForIdentityUsername(field)).toBe(true);
    });
  });

  describe("isEmailField", () => {
    it("returns true if the field type is of `email`", () => {
      const field = mock<AutofillField>({
        placeholder: "email",
        autoCompleteType: "",
        type: "email",
        htmlName: "email",
        htmlID: "email",
      });

      expect(inlineMenuFieldQualificationService.isEmailField(field)).toBe(true);
    });

    it("returns false if the field qualifies as a TOTP field", () => {
      const field = mock<AutofillField>({
        placeholder: "Security code",
        autoCompleteType: "on",
        type: "text",
        htmlName: "otp",
        htmlID: "otp",
      });

      expect(inlineMenuFieldQualificationService.isEmailField(field)).toBe(false);
    });
  });

  describe("hasCurrentPasswordAutocomplete", () => {
    it("returns true when the autocomplete attribute contains `current-password`", () => {
      const field = mock<AutofillField>({
        type: "password",
        autoCompleteType: "current-password",
      });

      expect(inlineMenuFieldQualificationService.hasCurrentPasswordAutocomplete(field)).toBe(true);
    });

    it("returns false when the autocomplete attribute is `new-password`", () => {
      const field = mock<AutofillField>({
        type: "password",
        autoCompleteType: "new-password",
      });

      expect(inlineMenuFieldQualificationService.hasCurrentPasswordAutocomplete(field)).toBe(false);
    });

    it("returns false when the autocomplete attribute is missing", () => {
      const field = mock<AutofillField>({
        type: "password",
        autoCompleteType: "",
      });

      expect(inlineMenuFieldQualificationService.hasCurrentPasswordAutocomplete(field)).toBe(false);
    });
  });

  describe("per-pageDetails field count caching", () => {
    it("scans pageDetails.fields once per pageDetails.fields array instead of O(N^2) across username fields", () => {
      const fields = Array.from({ length: 20 }, (_, i) =>
        mock<AutofillField>({
          opid: `field-${i}`,
          type: "text",
          htmlID: `user-email-${i}`,
          htmlName: `user-email-${i}`,
          placeholder: `Email ${i}`,
          autoCompleteType: "",
          form: "",
          viewable: true,
        }),
      );
      pageDetails.forms = {};
      pageDetails.fields = fields;

      const isCurrentPasswordSpy = jest.spyOn(
        inlineMenuFieldQualificationService,
        "isCurrentPasswordField",
      );

      for (const field of fields) {
        expect(inlineMenuFieldQualificationService.isFieldForLoginForm(field, pageDetails)).toBe(
          true,
        );
      }

      // 20 outer calls from isFieldForLoginForm + 20 inner calls from the single cached pass = 40 (not 20 + 400).
      expect(isCurrentPasswordSpy).toHaveBeenCalledTimes(fields.length * 2);
    });

    it("scans pageDetails.fields once per pageDetails.fields array across credit card qualification checks", () => {
      const fields = Array.from({ length: 20 }, (_, i) =>
        mock<AutofillField>({
          opid: `field-${i}`,
          type: "text",
          htmlID: `item-${i}`,
          htmlName: `item-${i}`,
          placeholder: `Item ${i}`,
          autoCompleteType: "",
          form: "",
          viewable: true,
        }),
      );
      pageDetails.forms = {};
      pageDetails.fields = fields;

      const isCardNumberSpy = jest.spyOn(
        inlineMenuFieldQualificationService,
        "isFieldForCardNumber",
      );

      for (const field of fields) {
        expect(
          inlineMenuFieldQualificationService.isFieldForCreditCardForm(field, pageDetails),
        ).toBe(false);
      }

      // Card number count is computed once across the 20 fields and reused for the remaining 19 calls.
      expect(isCardNumberSpy).toHaveBeenCalledTimes(fields.length);
    });

    it("invalidates cached counts when pageDetails.fields is mutated in place", () => {
      const usernameField = mock<AutofillField>({
        opid: "user",
        type: "text",
        htmlID: "username",
        htmlName: "username",
        placeholder: "username",
        autoCompleteType: "",
        form: "",
        viewable: true,
      });
      const firstPassword = mock<AutofillField>({
        opid: "pw1",
        type: "password",
        htmlID: "password",
        htmlName: "password",
        placeholder: "",
        autoCompleteType: "",
        form: "",
        viewable: true,
      });
      const secondPassword = mock<AutofillField>({
        opid: "pw2",
        type: "password",
        htmlID: "password-2",
        htmlName: "password-2",
        placeholder: "",
        autoCompleteType: "",
        form: "",
        viewable: true,
      });
      pageDetails.forms = {};
      pageDetails.fields = [usernameField, firstPassword];

      expect(
        inlineMenuFieldQualificationService.isFieldForLoginForm(usernameField, pageDetails),
      ).toBe(true);

      // Adding a second visible password field turns the formless page into account creation, not login.
      pageDetails.fields.push(secondPassword);

      expect(
        inlineMenuFieldQualificationService.isFieldForLoginForm(usernameField, pageDetails),
      ).toBe(false);
    });
  });
});
