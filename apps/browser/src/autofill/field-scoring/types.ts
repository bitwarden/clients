import {
  AutofillTargetingRuleTypes,
  FormPurposeCategories,
} from "@bitwarden/common/autofill/constants";

/**
 * What a field holds. Shares its names with Fill Assist rules, plus `none` for a field that
 * wants nothing we can fill.
 */
export const FieldRoles = Object.freeze({
  none: "none",
  ...AutofillTargetingRuleTypes,
} as const);
export type FieldRole = (typeof FieldRoles)[keyof typeof FieldRoles];

/**
 * What a group of fields is for. Shares its names with Fill Assist rules, plus `other` for a form
 * with no purpose we know, such as a survey.
 *
 * `Signup` is a newsletter or similar. Opening an account is `AccountCreation`.
 */
export const FormCategories = Object.freeze({
  ...FormPurposeCategories,
  Other: "other",
} as const);
export type FormCategory = (typeof FormCategories)[keyof typeof FormCategories];

/** The kind of vault item a field wants. */
export const FillTypes = Object.freeze({
  Login: "Login",
  AccountCreation: "AccountCreation",
  Card: "Card",
  Identity: "Identity",
  None: "none",
} as const);
export type FillType = (typeof FillTypes)[keyof typeof FillTypes];

/** Evidence about a single field. Each has one weight, shared by all roles. */
export const FieldSignals = Object.freeze({
  /** The input type is `password`. Speaks for `none` where the field asks for a code. */
  PasswordType: "passwordType",
  /** `autocomplete` names the role. */
  Autocomplete: "autocomplete",
  /** The field's group holds a card number. Counts for card roles the field itself speaks for. */
  CardNumberNearby: "cardNumberNearby",
  /** A label holds one of the role's words. */
  Label: "label",
  /** The `name` or `id` attribute holds one of the role's words. */
  NameOrId: "nameOrId",
  /** The input type is `email` or `tel`. */
  InputType: "inputType",
  /** The placeholder or title holds one of the role's words. */
  PlaceholderOrTitle: "placeholderOrTitle",
  /** The only visible text field beside the only visible password. Speaks for the username. */
  BesidePassword: "besidePassword",
  /** A dropdown lists the months or years of the role, which the field itself names as well. */
  DropdownOptions: "dropdownOptions",
  /** The role has the longest matching words of any role. */
  LongestMatch: "longestMatch",
} as const);
export type FieldSignal = (typeof FieldSignals)[keyof typeof FieldSignals];

/**
 * Evidence about a group of fields. Each has one weight per form category.
 *
 * Exactly one of the three password counts is present in any group, so together they also act as
 * the starting value of each category.
 */
export const FormSignals = Object.freeze({
  NoPassword: "noPassword",
  OnePassword: "onePassword",
  SeveralPasswords: "severalPasswords",
  SingleTextField: "singleTextField",
  /** More than four text fields. */
  ManyTextFields: "manyTextFields",
  HasUsernameField: "hasUsernameField",
  /** A verification code outside a card form. */
  HasCodeField: "hasCodeField",
  /**
   * Such a code where no password and no text area is visible. That is a step of a login, where a
   * code on a contact or sign-up form is not.
   */
  HasCodeStep: "hasCodeStep",
  /** An email field is the only text field and there is no password. */
  HasLoneEmail: "hasLoneEmail",
  HasNameFields: "hasNameFields",
  HasAddressFields: "hasAddressFields",
  HasCardFields: "hasCardFields",
  HasSearchField: "hasSearchField",
  HasTextArea: "hasTextArea",
  /** A password input declares `autocomplete="new-password"`. */
  DeclaresNewPassword: "declaresNewPassword",
  /** A field asks for the password that is valid now, in `autocomplete` or in words. */
  DeclaresCurrentPassword: "declaresCurrentPassword",
  /** A field asks to create a password or an account. */
  AsksForNewAccount: "asksForNewAccount",
  /** A second password input confirms the first, and no field asks for the current password. */
  ConfirmsNewPassword: "confirmsNewPassword",
  /**
   * The address of a form with a password or a lone email names signing up. Personal details without
   * a password may as well be those for an event.
   */
  HasSignUpAddress: "hasSignUpAddress",
  /**
   * The address of a form or the heading near it names the account that is created. Counts for
   * personal details with an email and without a password.
   */
  NamesNewAccount: "namesNewAccount",

  // Words in the form's own attributes, or in the page address for a single text field without a form
  LoginWordsInForm: "loginWordsInForm",
  SignUpWordsInForm: "signUpWordsInForm",
  NewsletterWordsInForm: "newsletterWordsInForm",
  SearchWordsInForm: "searchWordsInForm",
  ContactWordsInForm: "contactWordsInForm",
  PaymentWordsInForm: "paymentWordsInForm",
  /** Such words also count in the text around a lone text field, if no password is visible. */
  RecoveryWordsInForm: "recoveryWordsInForm",

  // Words in the headings nearest to the form
  LoginWordsInHeading: "loginWordsInHeading",
  SignUpWordsInHeading: "signUpWordsInHeading",
  NewsletterWordsInHeading: "newsletterWordsInHeading",
  SearchWordsInHeading: "searchWordsInHeading",
  ContactWordsInHeading: "contactWordsInHeading",
  PaymentWordsInHeading: "paymentWordsInHeading",
  RecoveryWordsInHeading: "recoveryWordsInHeading",
} as const);
export type FormSignal = (typeof FormSignals)[keyof typeof FormSignals];
