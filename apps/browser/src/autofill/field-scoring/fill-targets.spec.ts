import type AutofillField from "../models/autofill-field";

import { classifyFields } from "./classifier";
import { classificationOf, ClassificationSummary, pageWith } from "./field-scoring.spec-util";
import {
  AutomaticFillMinimum,
  generatedPasswordTargets,
  itemTargets,
  ItemTargetOptions,
  loginTargets,
  LoginTargetOptions,
} from "./fill-targets";
import { FieldRole, FillType, FormCategory } from "./types";

jest.mock("./classifier", () => {
  const actual = jest.requireActual("./classifier");
  return { ...actual, classifyFields: jest.fn(actual.classifyFields) };
});

const classifyFieldsMock = jest.mocked(classifyFields);

type TestField = ClassificationSummary & { field: Partial<AutofillField> };

/** A field that is certain to be `role`, in a form that is certain to be of `category`. */
const certainly =
  (category: FormCategory, fillType: FillType) =>
  (role: FieldRole, field: Partial<AutofillField> = {}): TestField => ({
    category,
    fillType,
    roles: { [role]: 1 },
    field: { opid: role, ...field },
  });

const inLogin = certainly("account-login", "Login");
const inSignUp = certainly("account-creation", "AccountCreation");
const inUpdate = certainly("account-update", "Login");
const inPayment = certainly("payment-card", "Card");
const inAddress = certainly("address", "Identity");

/** A page whose fields are classified like this. */
function classifiedPage(fields: TestField[]) {
  const page = pageWith(fields.map(({ field }) => field));
  classifyFieldsMock.mockReturnValue(
    new Map(fields.map((summary, index) => [page.fields[index].opid, classificationOf(summary)])),
  );
  return page;
}

const opidsOf = (fields: AutofillField[]) => fields.map(({ opid }) => opid);

/** A fill the user asked for that may write everything a login holds. */
const onRequest: LoginTargetOptions = {
  userInitiated: true,
  allowUsernameAlone: true,
  allowNewPasswords: true,
  allowCodes: true,
  onlyEmptyPasswords: false,
};
const onPageLoad: LoginTargetOptions = {
  userInitiated: false,
  allowUsernameAlone: false,
  allowNewPasswords: false,
  allowCodes: false,
  onlyEmptyPasswords: true,
};

/** Where a login's values go, over all groups of the page. */
function loginOn(fields: TestField[], options: Partial<LoginTargetOptions> = {}) {
  const targets = loginTargets(classifiedPage(fields), { ...onRequest, ...options });
  return {
    usernames: opidsOf(targets.flatMap(({ usernames }) => usernames)),
    passwords: opidsOf(targets.flatMap(({ passwords }) => passwords)),
    codes: opidsOf(targets.flatMap(({ codes }) => codes)),
  };
}

const nothing = { usernames: [] as string[], passwords: [] as string[], codes: [] as string[] };

/** States of a field in which no classification may reach it. */
const unusable: [string, Partial<AutofillField>][] = [
  ["hidden", { viewable: false }],
  ["read-only", { readonly: true }],
  ["disabled", { disabled: true }],
  ["a file input", { type: "file" }],
  ["a checkbox", { type: "checkbox" }],
  ["a span", { tagName: "span" }],
];

describe("loginTargets", () => {
  afterEach(() => classifyFieldsMock.mockReset());

  describe("the username", () => {
    it.each<FieldRole>(["username", "email", "phone"])("fits a field for a %s", (role) => {
      expect(loginOn([inLogin(role), inLogin("password")])).toEqual({
        ...nothing,
        usernames: [role],
        passwords: ["password"],
      });
    });

    it("goes in the likelier of two candidates only", () => {
      const { usernames } = loginOn([
        { ...inLogin("username", { opid: "school" }), roles: { username: 0.5, none: 0.4 } },
        { ...inLogin("username", { opid: "user" }), roles: { username: 0.9, none: 0.1 } },
      ]);

      expect(usernames).toEqual(["user"]);
    });

    it("goes in the first of two equal candidates", () => {
      const { usernames } = loginOn([
        inLogin("username", { opid: "first" }),
        inLogin("username", { opid: "second" }),
      ]);

      expect(usernames).toEqual(["first"]);
    });

    it("goes in the focused field, although another one is likelier", () => {
      const { usernames } = loginOn(
        [
          { ...inLogin("username", { opid: "focused" }), roles: { username: 0.5, none: 0.4 } },
          inLogin("username", { opid: "likelier" }),
        ],
        { focusedOpid: "focused" },
      );

      expect(usernames).toEqual(["focused"]);
    });

    it("goes in every email field when the best match is an email", () => {
      const { usernames } = loginOn([
        inLogin("email", { opid: "email" }),
        inLogin("email", { opid: "confirm" }),
      ]);

      expect(usernames).toEqual(["email", "confirm"]);
    });

    it("stays out of an email field when the best match is a username", () => {
      const { usernames } = loginOn([
        inLogin("username"),
        { ...inLogin("email"), roles: { email: 0.6, none: 0.4 } },
      ]);

      expect(usernames).toEqual(["username"]);
    });

    it.each<FieldRole>(["username", "email"])(
      "stays out of a likelier phone field when there is another field for the %s",
      (role) => {
        const { usernames } = loginOn([
          inAddress("phone"),
          { ...inAddress(role), roles: { [role]: 0.6, none: 0.4 } },
        ]);

        expect(usernames).toEqual([role]);
      },
    );

    it("goes in a phone field when the field for an email cannot be filled", () => {
      const { usernames } = loginOn([inLogin("phone"), inLogin("email", { viewable: false })]);

      expect(usernames).toEqual(["phone"]);
    });

    it("goes in the phone field the user is in, although there is a field for an email", () => {
      const { usernames } = loginOn([inLogin("phone"), inLogin("email")], {
        focusedOpid: "phone",
      });

      expect(usernames).toEqual(["phone"]);
    });

    it("goes in every username and email field of a sign-up form, but not in its phone field", () => {
      const { usernames } = loginOn([
        inSignUp("phone"),
        inSignUp("username"),
        inSignUp("email"),
        inSignUp("email", { opid: "confirm" }),
      ]);

      expect(usernames).toEqual(["username", "email", "confirm"]);
    });

    it("goes in the phone field of a sign-up form that has nothing else for it", () => {
      expect(loginOn([inSignUp("phone")]).usernames).toEqual(["phone"]);
    });

    it("is not written to a field whose likeliest role is another one", () => {
      const { usernames } = loginOn([
        { ...inLogin("password"), roles: { password: 0.6, username: 0.4 } },
      ]);

      expect(usernames).toEqual([]);
    });
  });

  describe("a username without a password", () => {
    it("is written when the caller allows it", () => {
      expect(loginOn([inLogin("username")]).usernames).toEqual(["username"]);
    });

    it.each<[string, TestField[]]>([
      ["there is no password field", []],
      ["the password field is hidden", [inLogin("password", { viewable: false })]],
      ["the password field has a value", [inLogin("password", { value: "typed" })]],
    ])("is not written when the caller does not allow it and %s", (_, others) => {
      expect(
        loginOn([inLogin("username"), ...others], {
          allowUsernameAlone: false,
          onlyEmptyPasswords: true,
        }),
      ).toEqual(nothing);
    });
  });

  describe("the password", () => {
    it("goes in every password field of a form that does not change one", () => {
      const { passwords } = loginOn([
        inLogin("password", { opid: "first" }),
        inLogin("password", { opid: "second" }),
      ]);

      expect(passwords).toEqual(["first", "second"]);
    });

    it("skips fields with a value when only empty ones may be filled", () => {
      const { passwords } = loginOn(
        [
          inLogin("password", { opid: "typed", value: "typed" }),
          inLogin("password", { opid: "blank", value: " " }),
          inLogin("password", { opid: "empty" }),
        ],
        { onlyEmptyPasswords: true },
      );

      expect(passwords).toEqual(["blank", "empty"]);
    });

    it("overwrites the username of a form when only empty passwords may be filled", () => {
      const { usernames } = loginOn([inLogin("username", { value: "typed" })], {
        onlyEmptyPasswords: true,
      });

      expect(usernames).toEqual(["username"]);
    });
  });

  describe("on a form that changes a password", () => {
    const newPasswords = [
      inUpdate("newPassword", { opid: "new" }),
      inUpdate("newPassword", { opid: "confirm" }),
    ];

    it("goes in the current password only", () => {
      expect(loginOn([inUpdate("password"), ...newPasswords]).passwords).toEqual(["password"]);
    });

    it("goes in the likeliest current password when there seem to be two", () => {
      const { passwords } = loginOn([
        { ...inUpdate("password", { opid: "mistaken" }), roles: { password: 0.6, none: 0.4 } },
        inUpdate("password", { opid: "current" }),
      ]);

      expect(passwords).toEqual(["current"]);
    });

    it.each<FormCategory>(["account-update", "account-recovery"])(
      "stays out of the new passwords of the category %s",
      (category) => {
        const reset = certainly(category, "AccountCreation");

        expect(
          loginOn([
            reset("newPassword", { opid: "new" }),
            reset("newPassword", { opid: "confirm" }),
          ]),
        ).toEqual(nothing);
      },
    );

    it("stays out of the new passwords when the current one is hidden", () => {
      const type = "password";
      const { passwords } = loginOn([
        inLogin("password", { type, viewable: false }),
        inLogin("newPassword", { type }),
      ]);

      expect(passwords).toEqual([]);
    });

    it("is no matter of new passwords that are hidden beside a visible login", () => {
      const type = "password";
      const { passwords } = loginOn([
        inLogin("password", { opid: "first", type }),
        inLogin("password", { opid: "second", type }),
        inLogin("newPassword", { type, viewable: false }),
      ]);

      expect(passwords).toEqual(["first", "second"]);
    });

    it("stays out of the new password when the form was taken for a login form", () => {
      const { passwords } = loginOn([inLogin("password"), inLogin("newPassword")]);

      expect(passwords).toEqual(["password"]);
    });
  });

  describe("a new password outside a change form", () => {
    const signUp = [inSignUp("password"), inSignUp("newPassword")];

    it("gets the saved password when the user asked and the caller allows it", () => {
      expect(loginOn(signUp).passwords).toEqual(["password", "newPassword"]);
    });

    it("stays empty when the caller does not allow it", () => {
      expect(loginOn(signUp, { allowNewPasswords: false }).passwords).toEqual(["password"]);
    });

    it("stays empty when the user did not ask, whatever the caller allows", () => {
      expect(
        loginOn([certainly("account-creation", "Login")("newPassword")], { userInitiated: false }),
      ).toEqual(nothing);
    });

    it("stays as it is when it has a value and only empty ones may be filled", () => {
      expect(
        loginOn([inSignUp("newPassword", { value: "typed" })], { onlyEmptyPasswords: true }),
      ).toEqual(nothing);
    });
  });

  describe("the verification code", () => {
    it("goes in every code field, also of a form that has nothing else", () => {
      const { codes } = loginOn([
        inLogin("oneTimeCode", { opid: "digit-1" }),
        inLogin("oneTimeCode", { opid: "digit-2" }),
      ]);

      expect(codes).toEqual(["digit-1", "digit-2"]);
    });

    it("is not written when codes are not allowed", () => {
      expect(loginOn([inLogin("oneTimeCode")], { allowCodes: false })).toEqual(nothing);
    });

    it("keeps the fields of two forms apart", () => {
      const targets = loginTargets(
        classifiedPage([
          inLogin("oneTimeCode", { opid: "a", form: "a" }),
          inLogin("oneTimeCode", { opid: "b", form: "b" }),
        ]),
        onRequest,
      );

      expect(targets.map(({ codes }) => opidsOf(codes))).toEqual([["a"], ["b"]]);
    });
  });

  describe("which forms are filled", () => {
    const loginForm = [
      inLogin("username", { opid: "login-username", form: "login" }),
      inLogin("password", { opid: "login-password", form: "login" }),
    ];
    const secondForm = [
      inLogin("username", { opid: "second-username", form: "second" }),
      inLogin("password", { opid: "second-password", form: "second" }),
    ];
    const signUpForm = [
      inSignUp("email", { opid: "sign-up-email", form: "sign-up" }),
      inSignUp("newPassword", { opid: "sign-up-password", form: "sign-up" }),
    ];

    it("is the focused one alone, although it does not want a login", () => {
      expect(loginOn([...loginForm, ...signUpForm], { focusedOpid: "sign-up-email" })).toEqual({
        ...nothing,
        usernames: ["sign-up-email"],
        passwords: ["sign-up-password"],
      });
    });

    it("is every form that wants a login when no field is focused", () => {
      expect(loginOn([...signUpForm, ...loginForm, ...secondForm])).toEqual({
        ...nothing,
        usernames: ["login-username", "second-username"],
        passwords: ["login-password", "second-password"],
      });
    });

    it("is any form when the user cannot see the one that wants a login", () => {
      const hiddenLogin = loginForm.map(({ field, ...summary }) => ({
        ...summary,
        field: { ...field, viewable: false },
      }));

      expect(loginOn([...hiddenLogin, ...signUpForm])).toEqual({
        usernames: ["sign-up-email"],
        passwords: ["sign-up-password"],
        codes: [],
      });
    });

    it("is not another form when the one that wants a login cannot be edited", () => {
      const readOnlyLogin = loginForm.map(({ field, ...summary }) => ({
        ...summary,
        field: { ...field, readonly: true },
      }));

      expect(loginOn([...readOnlyLogin, ...signUpForm])).toEqual({
        usernames: [],
        passwords: [],
        codes: [],
      });
    });

    it("is any form when none wants a login", () => {
      expect(loginOn(signUpForm)).toEqual({
        ...nothing,
        usernames: ["sign-up-email"],
        passwords: ["sign-up-password"],
      });
    });

    it("is decided without the focus when the focused field is in another frame", () => {
      expect(
        loginOn([...signUpForm, ...loginForm], { focusedOpid: "elsewhere" }).usernames,
      ).toEqual(["login-username"]);
    });
  });

  it("fills a password input without any cue when the user asks", () => {
    const page = pageWith([{ htmlName: "e" }, { htmlName: "p", type: "password" }]);
    classifyFieldsMock.mockImplementation(jest.requireActual("./classifier").classifyFields);

    const [{ passwords }] = loginTargets(page, onRequest);

    expect(opidsOf(passwords)).toEqual(["field-1"]);
  });

  describe("without the user asking", () => {
    /** A login form of which each field is a login with this probability. */
    const loginWith = (probability: number): TestField[] =>
      [inLogin("username"), inLogin("password")].map((field) => ({
        ...field,
        fillType: { Login: probability, none: 1 - probability },
      }));

    it("needs a probability of 0.7", () => {
      expect(AutomaticFillMinimum).toBe(0.7);
    });

    it("fills a field that is probable enough", () => {
      expect(loginOn(loginWith(0.7), onPageLoad)).toEqual({
        ...nothing,
        usernames: ["username"],
        passwords: ["password"],
      });
    });

    it("leaves a field that is less probable, which the user can still ask to fill", () => {
      expect(loginOn(loginWith(0.69), onPageLoad)).toEqual(nothing);
      expect(loginOn(loginWith(0.69))).toEqual({
        ...nothing,
        usernames: ["username"],
        passwords: ["password"],
      });
    });

    it("applies to verification codes as well", () => {
      const code = { ...inLogin("oneTimeCode"), fillType: { Login: 0.6, none: 0.4 } };

      expect(loginOn([code], { userInitiated: false })).toEqual(nothing);
    });

    it("leaves the username when the password beside it is not probable enough", () => {
      const [, uncertainPassword] = loginWith(0.6);

      expect(loginOn([inLogin("username"), uncertainPassword], onPageLoad)).toEqual(nothing);
    });

    it("leaves a sign-up form alone", () => {
      expect(
        loginOn([inSignUp("email"), inSignUp("password")], { ...onRequest, userInitiated: false }),
      ).toEqual(nothing);
    });
  });

  describe("fields it never reaches", () => {
    it.each(unusable)("include one that is %s", (_, state) => {
      expect(
        loginOn([
          inLogin("username", state),
          inLogin("password", state),
          inLogin("oneTimeCode", state),
        ]),
      ).toEqual(nothing);
    });

    it("include one that the caller keeps", () => {
      const kept = new Set(["username", "password", "oneTimeCode"]);

      expect(
        loginOn([inLogin("username"), inLogin("password"), inLogin("oneTimeCode")], {
          canFill: ({ opid }) => !kept.has(opid),
        }),
      ).toEqual(nothing);
    });
  });
});

describe("generatedPasswordTargets", () => {
  afterEach(() => classifyFieldsMock.mockReset());

  const generatedOn = (fields: TestField[], focusedOpid?: string, userInitiated = true) =>
    opidsOf(generatedPasswordTargets(classifiedPage(fields), { userInitiated, focusedOpid }));

  it("are the fields of the focused form on which the menu offers to generate a password", () => {
    expect(
      generatedOn(
        [
          inSignUp("email"),
          inSignUp("password"),
          inSignUp("newPassword"),
          inSignUp("newPassword", { opid: "elsewhere", form: "other" }),
        ],
        "password",
      ),
    ).toEqual(["password", "newPassword"]);
  });

  it("are the new passwords of a change form, never the current one", () => {
    const newPassword = certainly("account-update", "AccountCreation");

    expect(
      generatedOn(
        [
          certainly("account-update", "AccountCreation")("password"),
          newPassword("newPassword", { opid: "new" }),
          newPassword("newPassword", { opid: "confirm" }),
        ],
        "new",
      ),
    ).toEqual(["new", "confirm"]);
  });

  it("are none without a focused field in this frame", () => {
    expect(generatedOn([inSignUp("newPassword")])).toEqual([]);
    expect(generatedOn([inSignUp("newPassword")], "elsewhere")).toEqual([]);
  });

  it("are none when the user did not ask", () => {
    expect(generatedOn([inSignUp("newPassword")], "newPassword", false)).toEqual([]);
  });

  it.each(unusable)("leave out a field that is %s", (_, state) => {
    expect(
      generatedOn([inSignUp("newPassword"), inSignUp("password", state)], "newPassword"),
    ).toEqual(["newPassword"]);
  });
});

describe("itemTargets", () => {
  afterEach(() => classifyFieldsMock.mockReset());

  function targetsOn(
    fields: TestField[],
    fillType: "Card" | "Identity",
    roles: FieldRole[],
    options: Partial<ItemTargetOptions> = {},
  ) {
    return itemTargets(classifiedPage(fields), fillType, new Set(roles), {
      userInitiated: true,
      ...options,
    }).map((group) => group.map(({ role, field }) => [role, field.opid]));
  }

  it("gives each value to the field with its role, in page order", () => {
    expect(
      targetsOn([inPayment("cardNumber"), inPayment("cardCvv")], "Card", ["cardCvv", "cardNumber"]),
    ).toEqual([
      [
        ["cardNumber", "cardNumber"],
        ["cardCvv", "cardCvv"],
      ],
    ]);
  });

  it("gives a value to the likeliest field of a form only", () => {
    expect(
      targetsOn(
        [
          { ...inAddress("phone", { opid: "maybe" }), roles: { phone: 0.5, none: 0.4 } },
          inAddress("phone", { opid: "surely" }),
        ],
        "Identity",
        ["phone"],
      ),
    ).toEqual([[["phone", "surely"]]]);
  });

  it("prefers the focused field to a likelier one", () => {
    expect(
      targetsOn(
        [
          { ...inAddress("phone", { opid: "focused" }), roles: { phone: 0.5, none: 0.4 } },
          inAddress("phone", { opid: "surely" }),
        ],
        "Identity",
        ["phone"],
        { focusedOpid: "focused" },
      ),
    ).toEqual([[["phone", "focused"]]]);
  });

  it("gives an email to every email field of a form", () => {
    expect(
      targetsOn([inAddress("email"), inAddress("email", { opid: "confirm" })], "Identity", [
        "email",
      ]),
    ).toEqual([
      [
        ["email", "email"],
        ["email", "confirm"],
      ],
    ]);
  });

  it("fills every form that has a matching field", () => {
    expect(
      targetsOn(
        [
          inAddress("addressLevel2", { opid: "billing", form: "billing" }),
          inAddress("none", { opid: "search", form: "search" }),
          inAddress("addressLevel2", { opid: "delivery", form: "delivery" }),
        ],
        "Identity",
        ["addressLevel2"],
      ),
    ).toEqual([[["addressLevel2", "billing"]], [["addressLevel2", "delivery"]]]);
  });

  it("does not write a value to a field of a similar role", () => {
    expect(
      targetsOn(
        [{ ...inAddress("lastName"), roles: { lastName: 0.6, firstName: 0.3, none: 0.1 } }],
        "Identity",
        ["firstName"],
      ),
    ).toEqual([]);
  });

  it("takes the item's type as given, whatever the form is for", () => {
    expect(targetsOn([inSignUp("email")], "Identity", ["email"])).toEqual([[["email", "email"]]]);
  });

  it("needs a probability of 0.7 for the item's type when the user did not ask", () => {
    const withProbability = (Card: number) => [
      { ...inPayment("cardNumber"), fillType: { Card, none: 1 - Card } },
    ];

    expect(
      targetsOn(withProbability(0.7), "Card", ["cardNumber"], { userInitiated: false }),
    ).toEqual([[["cardNumber", "cardNumber"]]]);
    expect(
      targetsOn(withProbability(0.6), "Card", ["cardNumber"], { userInitiated: false }),
    ).toEqual([]);
  });

  it.each(unusable)("leaves out a field that is %s", (_, state) => {
    expect(targetsOn([inPayment("cardNumber", state)], "Card", ["cardNumber"])).toEqual([]);
  });

  it("leaves out a field that the caller keeps", () => {
    expect(
      targetsOn([inPayment("cardNumber")], "Card", ["cardNumber"], { canFill: () => false }),
    ).toEqual([]);
  });
});
