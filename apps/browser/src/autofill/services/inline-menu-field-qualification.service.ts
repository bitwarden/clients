import AutofillField from "../models/autofill-field";
import AutofillPageDetails from "../models/autofill-page-details";
import { sendExtensionMessage } from "../utils";
import {
  fieldContainsKeyword,
  getSubmitButtonKeywordsSet,
  isNonLoginUsernameField,
  isAmbiguousFieldNonLogin,
  KeywordMatchMode,
} from "../utils/qualification";

import {
  InlineMenuFieldQualificationService as InlineMenuFieldQualificationServiceInterface,
  SubmitButtonKeywordsMap,
} from "./abstractions/inline-menu-field-qualifications.service";
import {
  AutoFillConstants,
  CreditCardAutoFillConstants,
  IdentityAutoFillConstants,
  SshKeyAutoFillConstants,
  SubmitChangePasswordButtonNames,
  SubmitLoginButtonNames,
} from "./autofill-constants";
import AutofillService from "./autofill.service";

type FieldCounts = {
  totalCount: number;
  visibleCount: number;
  totalCountByForm: Map<string, number>;
  visibleCountByForm: Map<string, number>;
};

type CreditCardScopeSummary = {
  cardNumberCount: number;
  cardCvvCount?: number;
  ambiguousNameCount?: number;
};

type PageDetailsFieldsCache = {
  fieldsLength: number;
  fieldsByForm?: Map<string, AutofillField[]>;
  currentPasswordCounts?: FieldCounts;
  usernameCounts?: FieldCounts;
  newPasswordCounts?: FieldCounts;
  loginEligibleCounts?: FieldCounts;
  hasSshPublicKeyOnPage?: boolean;
  hasSshPublicKeyByForm?: Map<string, boolean>;
  pageCreditCardSummary?: CreditCardScopeSummary;
  formCreditCardSummaries?: Map<string, CreditCardScopeSummary>;
};

export class InlineMenuFieldQualificationService implements InlineMenuFieldQualificationServiceInterface {
  private pageDetailsFieldsCache = new WeakMap<AutofillField[], PageDetailsFieldsCache>();
  private searchFieldNamesSet = new Set(AutoFillConstants.SearchFieldNames);
  private excludedAutofillFieldTypesSet = new Set(AutoFillConstants.ExcludedAutofillLoginTypes);
  private usernameFieldTypes = new Set(["text", "email", "number", "tel"]);
  private usernameAutocompleteValue = "username";
  private emailAutocompleteValue = "email";
  private webAuthnAutocompleteValue = "webauthn";
  private loginUsernameAutocompleteValues = new Set([
    this.usernameAutocompleteValue,
    this.emailAutocompleteValue,
    this.webAuthnAutocompleteValue,
  ]);
  private fieldIgnoreListString = AutoFillConstants.FieldIgnoreList.join(",");
  private currentPasswordAutocompleteValue = "current-password";
  private newPasswordAutoCompleteValue = "new-password";
  private submitButtonKeywordsMap: SubmitButtonKeywordsMap = new WeakMap();
  private newEmailFieldKeywords = new Set(AutoFillConstants.NewEmailFieldKeywords);
  private creditCardFieldKeywords = [
    ...new Set([
      ...CreditCardAutoFillConstants.CardHolderFieldNames,
      ...CreditCardAutoFillConstants.CardNumberFieldNames,
      ...CreditCardAutoFillConstants.CardExpiryFieldNames,
      ...CreditCardAutoFillConstants.ExpiryMonthFieldNames,
      ...CreditCardAutoFillConstants.ExpiryYearFieldNames,
      ...CreditCardAutoFillConstants.CVVFieldNames,
      ...CreditCardAutoFillConstants.CardBrandFieldNames,
    ]),
  ];
  // Form-level CC qualifier keywords. isFieldForCardholderName still uses the full list.
  private creditCardFormFieldKeywords = this.creditCardFieldKeywords.filter(
    (k) => !CreditCardAutoFillConstants.AmbiguousCardHolderFieldNames.includes(k),
  );
  private cardholderStructuralKeywords = new Set(
    CreditCardAutoFillConstants.CardHolderFieldNames.map((k) => k.toLowerCase().replace(/-/g, "")),
  );
  private sshKeyPublicKeyFieldKeywords = [...SshKeyAutoFillConstants.PublicKeyFieldNames];
  private sshKeyAlgorithmKeywords = [...SshKeyAutoFillConstants.PublicKeyAlgorithmPrefixes];
  private sshKeyTitleFieldKeywords = [...SshKeyAutoFillConstants.TitleFieldNames];
  private creditCardNameAutocompleteValues = new Set([
    "cc-name",
    "cc-given-name",
    "cc-additional-name",
    "cc-family-name",
  ]);
  private creditCardExpirationDateAutocompleteValue = "cc-exp";
  private creditCardExpirationMonthAutocompleteValue = "cc-exp-month";
  private creditCardExpirationYearAutocompleteValue = "cc-exp-year";
  private creditCardCvvAutocompleteValue = "cc-csc";
  private creditCardNumberAutocompleteValue = "cc-number";
  private creditCardTypeAutocompleteValue = "cc-type";
  private creditCardAutocompleteValues = new Set([
    ...this.creditCardNameAutocompleteValues,
    this.creditCardExpirationDateAutocompleteValue,
    this.creditCardExpirationMonthAutocompleteValue,
    this.creditCardExpirationYearAutocompleteValue,
    this.creditCardNumberAutocompleteValue,
    this.creditCardCvvAutocompleteValue,
    this.creditCardTypeAutocompleteValue,
  ]);
  private identityHonorificPrefixAutocompleteValue = "honorific-prefix";
  private identityFullNameAutocompleteValue = "name";
  private identityFirstNameAutocompleteValue = "given-name";
  private identityMiddleNameAutocompleteValue = "additional-name";
  private identityLastNameAutocompleteValue = "family-name";
  private identityNameAutocompleteValues = new Set([
    this.identityFullNameAutocompleteValue,
    this.identityHonorificPrefixAutocompleteValue,
    this.identityFirstNameAutocompleteValue,
    this.identityMiddleNameAutocompleteValue,
    this.identityLastNameAutocompleteValue,
    "honorific-suffix",
    "nickname",
  ]);
  private identityCompanyAutocompleteValue = "organization";
  private identityStreetAddressAutocompleteValue = "street-address";
  private identityAddressLine1AutocompleteValue = "address-line1";
  private identityAddressLine2AutocompleteValue = "address-line2";
  private identityAddressLine3AutocompleteValue = "address-line3";
  private identityAddressCityAutocompleteValue = "address-level2";
  private identityAddressStateAutocompleteValue = "address-level1";
  private identityAddressAutoCompleteValues = new Set([
    this.identityStreetAddressAutocompleteValue,
    this.identityAddressLine1AutocompleteValue,
    this.identityAddressLine2AutocompleteValue,
    this.identityAddressLine3AutocompleteValue,
    this.identityAddressCityAutocompleteValue,
    this.identityAddressStateAutocompleteValue,
    "shipping",
    "billing",
    "address-level4",
    "address-level3",
  ]);
  private identityCountryAutocompleteValues = new Set(["country", "country-name"]);
  private identityPostalCodeAutocompleteValue = "postal-code";
  private identityPhoneAutocompleteValue = "tel";
  private identityPhoneNumberAutocompleteValues = new Set([
    this.identityPhoneAutocompleteValue,
    "tel-country-code",
    "tel-area-code",
    "tel-local",
    "tel-extension",
  ]);
  private identityAutocompleteValues = new Set([
    ...this.identityNameAutocompleteValues,
    ...this.loginUsernameAutocompleteValues,
    ...this.identityCompanyAutocompleteValue,
    ...this.identityAddressAutoCompleteValues,
    ...this.identityCountryAutocompleteValues,
    ...this.identityPhoneNumberAutocompleteValues,
    this.identityCompanyAutocompleteValue,
    this.identityPostalCodeAutocompleteValue,
  ]);
  private totpFieldAutocompleteValue = "one-time-code";
  private premiumEnabled = false;

  /**
   * Validates the provided field to indicate if the field is a new email field used for account creation/registration.
   *
   * @param field - The field to validate
   */
  private isExplicitIdentityEmailField(field: AutofillField): boolean {
    const matchFieldAttributeValues = [field.type, field.htmlName, field.htmlID, field.placeholder];
    for (let attrIndex = 0; attrIndex < matchFieldAttributeValues.length; attrIndex++) {
      const attributeValueToMatch = matchFieldAttributeValues[attrIndex];

      if (!attributeValueToMatch) {
        continue;
      }

      for (let keywordIndex = 0; keywordIndex < matchFieldAttributeValues.length; keywordIndex++) {
        if (this.newEmailFieldKeywords.has(attributeValueToMatch)) {
          return true;
        }
      }
    }

    return false;
  }

  constructor() {
    void sendExtensionMessage("getUserPremiumStatus").then((premiumStatus) => {
      this.premiumEnabled = !!premiumStatus?.result;
    });
  }

  /**
   * Validates the provided field as a field for a login form.
   *
   * @param field - The field to validate, should be a username or password field.
   * @param pageDetails - The details of the page that the field is on.
   */
  isFieldForLoginForm(field: AutofillField, pageDetails: AutofillPageDetails): boolean {
    /**
     * Totp inline menu is available only for premium users.
     */
    if (this.premiumEnabled) {
      const isTotpField = this.isTotpField(field);
      // Autofill does not fill totp inputs with a "password" `type` attribute value
      const passwordType = field.type === "password";
      if (isTotpField && !passwordType) {
        return true;
      }
    }

    const isCurrentPasswordField = this.isCurrentPasswordField(field);
    if (isCurrentPasswordField) {
      return this.isPasswordFieldForLoginForm(field, pageDetails);
    }

    const isUsernameField = this.isUsernameField(field);
    if (!isUsernameField) {
      return false;
    }

    return this.isUsernameFieldForLoginForm(field, pageDetails);
  }

  private getPageDetailsCache(pageDetails: AutofillPageDetails): PageDetailsFieldsCache {
    const fields = pageDetails.fields;
    let cache = this.pageDetailsFieldsCache.get(fields);
    if (!cache || cache.fieldsLength !== fields.length) {
      cache = { fieldsLength: fields.length };
      this.pageDetailsFieldsCache.set(fields, cache);
    }
    return cache;
  }

  private getFieldsInForm(pageDetails: AutofillPageDetails, formId: string): AutofillField[] {
    const cache = this.getPageDetailsCache(pageDetails);
    if (!cache.fieldsByForm) {
      const fieldsByForm = new Map<string, AutofillField[]>();
      for (let i = 0; i < pageDetails.fields.length; i++) {
        const currentField = pageDetails.fields[i];
        if (!currentField.form) {
          continue;
        }
        let formFields = fieldsByForm.get(currentField.form);
        if (!formFields) {
          formFields = [];
          fieldsByForm.set(currentField.form, formFields);
        }
        formFields.push(currentField);
      }
      cache.fieldsByForm = fieldsByForm;
    }
    return cache.fieldsByForm.get(formId) ?? [];
  }

  private countMatchingFields(
    fields: AutofillField[],
    predicate: (field: AutofillField) => boolean,
  ): FieldCounts {
    let totalCount = 0;
    let visibleCount = 0;
    const totalCountByForm = new Map<string, number>();
    const visibleCountByForm = new Map<string, number>();

    for (let i = 0; i < fields.length; i++) {
      const currentField = fields[i];
      if (!predicate(currentField)) {
        continue;
      }

      totalCount++;
      if (currentField.viewable) {
        visibleCount++;
      }

      if (currentField.form) {
        totalCountByForm.set(currentField.form, (totalCountByForm.get(currentField.form) ?? 0) + 1);
        if (currentField.viewable) {
          visibleCountByForm.set(
            currentField.form,
            (visibleCountByForm.get(currentField.form) ?? 0) + 1,
          );
        }
      }
    }

    return { totalCount, visibleCount, totalCountByForm, visibleCountByForm };
  }

  private getCurrentPasswordFieldCounts(pageDetails: AutofillPageDetails): FieldCounts {
    const cache = this.getPageDetailsCache(pageDetails);
    if (!cache.currentPasswordCounts) {
      cache.currentPasswordCounts = this.countMatchingFields(
        pageDetails.fields,
        this.isCurrentPasswordField,
      );
    }
    return cache.currentPasswordCounts;
  }

  private getUsernameFieldCounts(pageDetails: AutofillPageDetails): FieldCounts {
    const cache = this.getPageDetailsCache(pageDetails);
    if (!cache.usernameCounts) {
      cache.usernameCounts = this.countMatchingFields(pageDetails.fields, this.isUsernameField);
    }
    return cache.usernameCounts;
  }

  private getNewPasswordFieldCounts(pageDetails: AutofillPageDetails): FieldCounts {
    const cache = this.getPageDetailsCache(pageDetails);
    if (!cache.newPasswordCounts) {
      cache.newPasswordCounts = this.countMatchingFields(
        pageDetails.fields,
        this.isNewPasswordField,
      );
    }
    return cache.newPasswordCounts;
  }

  private getLoginEligibleFieldCounts(pageDetails: AutofillPageDetails): FieldCounts {
    const cache = this.getPageDetailsCache(pageDetails);
    if (!cache.loginEligibleCounts) {
      cache.loginEligibleCounts = this.countMatchingFields(
        pageDetails.fields,
        (pageDetailsField) =>
          pageDetailsField.type != null && this.usernameFieldTypes.has(pageDetailsField.type),
      );
    }
    return cache.loginEligibleCounts;
  }

  private countCardNumberFields(fields: AutofillField[]): number {
    // Cardholder name fields are excluded from the count because their structural attributes
    // (e.g. htmlName="nameOnCard") can produce tokens that match card-number keywords.
    let count = 0;
    for (let i = 0; i < fields.length; i++) {
      const currentField = fields[i];
      if (
        this.isFieldForCardNumber(currentField) &&
        !this.isCardholderNameByStructuralAttributes(currentField)
      ) {
        count++;
      }
    }
    return count;
  }

  private getCreditCardScopeSummary(
    pageDetails: AutofillPageDetails,
    scopeFields: AutofillField[],
    formId?: string,
  ): CreditCardScopeSummary {
    const cache = this.getPageDetailsCache(pageDetails);
    if (!formId) {
      if (!cache.pageCreditCardSummary) {
        cache.pageCreditCardSummary = {
          cardNumberCount: this.countCardNumberFields(scopeFields),
        };
      }
      return cache.pageCreditCardSummary;
    }

    if (!cache.formCreditCardSummaries) {
      cache.formCreditCardSummaries = new Map();
    }
    let summary = cache.formCreditCardSummaries.get(formId);
    if (!summary) {
      summary = {
        cardNumberCount: this.countCardNumberFields(scopeFields),
      };
      cache.formCreditCardSummaries.set(formId, summary);
    }
    return summary;
  }

  private getCreditCardCvvCount(
    scopeFields: AutofillField[],
    summary: CreditCardScopeSummary,
  ): number {
    if (summary.cardCvvCount === undefined) {
      // Card-number fields are excluded from the count because their autocomplete or keyword
      // tokens can overlap with CVV keywords (e.g. a "cc-number" field matching "csc" via label).
      let count = 0;
      for (let i = 0; i < scopeFields.length; i++) {
        const currentField = scopeFields[i];
        if (this.isFieldForCardCvv(currentField) && !this.isFieldForCardNumber(currentField)) {
          count++;
        }
      }
      summary.cardCvvCount = count;
    }
    return summary.cardCvvCount;
  }

  private hasSshPublicKeyField(pageDetails: AutofillPageDetails, formId?: string): boolean {
    const cache = this.getPageDetailsCache(pageDetails);
    if (!formId) {
      if (cache.hasSshPublicKeyOnPage === undefined) {
        cache.hasSshPublicKeyOnPage = pageDetails.fields.some((pageField) =>
          this.isFieldForSshPublicKey(pageField),
        );
      }
      return cache.hasSshPublicKeyOnPage;
    }

    if (!cache.hasSshPublicKeyByForm) {
      cache.hasSshPublicKeyByForm = new Map();
    }
    let hasKey = cache.hasSshPublicKeyByForm.get(formId);
    if (hasKey === undefined) {
      const formFields = this.getFieldsInForm(pageDetails, formId);
      hasKey = formFields.some((pageField) => this.isFieldForSshPublicKey(pageField));
      cache.hasSshPublicKeyByForm.set(formId, hasKey);
    }
    return hasKey;
  }

  /**
   * Validates the provided field as a field for a credit card form.
   *
   * @param field - The field to validate
   * @param pageDetails - The details of the page that the field is on.
   */
  isFieldForCreditCardForm(field: AutofillField, pageDetails: AutofillPageDetails): boolean {
    // If the field contains any of the standardized autocomplete attribute values
    // for credit card fields, we should assume that the field is part of a credit card form.
    if (this.fieldContainsAutocompleteValues(field, this.creditCardAutocompleteValues)) {
      return true;
    }

    const fieldForm = field.form;
    const parentForm = fieldForm ? pageDetails.forms[fieldForm] : undefined;
    const scopeFormId = parentForm && fieldForm ? fieldForm : undefined;
    const fieldsInScope = scopeFormId
      ? this.getFieldsInForm(pageDetails, scopeFormId)
      : pageDetails.fields;
    const summary = this.getCreditCardScopeSummary(pageDetails, fieldsInScope, scopeFormId);

    // If a credit card number field is not present in scope or there are multiple credit
    // card number fields, this field is not part of a credit card form.
    if (summary.cardNumberCount !== 1) {
      return false;
    }

    // If a credit card CVV field is not present in scope or there are multiple credit card
    // CVV fields, this field is not part of a credit card form.
    if (this.getCreditCardCvvCount(fieldsInScope, summary) !== 1) {
      return false;
    }

    return (
      this.isCardholderNameByStructuralAttributes(field) ||
      this.isLikelyCardholderByNameCount(field, fieldsInScope, summary) ||
      fieldContainsKeyword(field, this.creditCardFormFieldKeywords)
    );
  }

  /** Validates the provided field as a field for an account creation form.
   *
   * @param field - The field to validate
   * @param pageDetails - The details of the page that the field is on.
   */
  isFieldForAccountCreationForm(field: AutofillField, pageDetails: AutofillPageDetails): boolean {
    if (
      this.isExcludedFieldType(field, this.excludedAutofillFieldTypesSet) ||
      this.isTotpField(field)
    ) {
      return false;
    }

    if (!this.isUsernameField(field) && !this.isPasswordField(field)) {
      return false;
    }

    const fieldForm = field.form;
    const parentForm = fieldForm ? pageDetails.forms[fieldForm] : undefined;
    const newPasswordCounts = this.getNewPasswordFieldCounts(pageDetails);

    if (!parentForm) {
      // If the field does not have a parent form, but we can identify that the page contains at least
      // one new password field, we should assume that the field is part of an account creation form.
      if (newPasswordCounts.totalCount >= 1) {
        return true;
      }

      // If no password fields are found on the page, check for keywords that indicate the field is
      // part of an account creation form.
      return fieldContainsKeyword(field, AutoFillConstants.AccountCreationFieldKeywords);
    }

    // If the field has a parent form, check the fields from that form exclusively
    if ((newPasswordCounts.totalCountByForm.get(fieldForm!) ?? 0) >= 1) {
      return true;
    }

    return fieldContainsKeyword(field, AutoFillConstants.AccountCreationFieldKeywords);
  }

  /**
   * Validates the provided field as a field for an identity form.
   *
   * @param field - The field to validate
   * @param _pageDetails - Currently unused, will likely be required in the future
   */
  isFieldForIdentityForm(field: AutofillField, _pageDetails: AutofillPageDetails): boolean {
    if (this.isExcludedFieldType(field, this.excludedAutofillFieldTypesSet)) {
      return false;
    }

    return (
      // Recognize explicit identity email fields (like id="new-email")
      this.isFieldForIdentityEmail(field) ||
      this.fieldContainsAutocompleteValues(field, this.identityAutocompleteValues)
    );
  }

  /**
   * Validates the provided field as a field for an SSH key form (e.g. GitHub/GitLab "add SSH
   * key" forms). Qualifies the public key textarea directly, and the title input only when a
   * public key field is co-present on the same form/page (to avoid matching generic title
   * inputs on unrelated forms).
   *
   * @param field - The field to validate
   * @param pageDetails - The details of the page that the field is on.
   */
  isFieldForSshKeyForm(field: AutofillField, pageDetails: AutofillPageDetails): boolean {
    if (this.isFieldForSshPublicKey(field)) {
      return true;
    }

    if (this.isFieldForSshKeyTitle(field)) {
      return this.hasSshPublicKeyField(pageDetails, field.form ?? undefined);
    }

    return false;
  }

  /**
   * Validates the provided field as an SSH public key field. Requires a textarea (the shape
   * used by SSH key forms) combined with an algorithm signal (e.g. "ssh-rsa") or a key
   * keyword. Requiring the textarea avoids matching single-line inputs such as `api_key`.
   *
   * @param field - The field to validate
   */
  private isFieldForSshPublicKey(field: AutofillField): boolean {
    if (field.tagName !== "textarea") {
      return false;
    }

    if (fieldContainsKeyword(field, this.sshKeyAlgorithmKeywords)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      this.sshKeyPublicKeyFieldKeywords,
      KeywordMatchMode.MatchesToken,
    );
  }

  /**
   * Validates the provided field as an SSH key title field. Limited to non-textarea inputs
   * whose keywords match a title field name.
   *
   * @param field - The field to validate
   */
  private isFieldForSshKeyTitle(field: AutofillField): boolean {
    if (field.tagName === "textarea") {
      return false;
    }

    return fieldContainsKeyword(
      field,
      this.sshKeyTitleFieldKeywords,
      KeywordMatchMode.MatchesToken,
    );
  }

  /**
   * Validates the provided field as a password field for a login form.
   *
   * @param field - The field to validate
   * @param pageDetails - The details of the page that the field is on.
   */
  private isPasswordFieldForLoginForm(
    field: AutofillField,
    pageDetails: AutofillPageDetails,
  ): boolean {
    const fieldForm = field.form;
    const parentForm = fieldForm ? pageDetails.forms[fieldForm] : undefined;

    // If the provided field is set with an autocomplete value of "current-password", we should assume that
    // the page developer intends for this field to be interpreted as a password field for a login form.
    if (this.fieldContainsAutocompleteValues(field, this.currentPasswordAutocompleteValue)) {
      const newPasswordCounts = this.getNewPasswordFieldCounts(pageDetails);
      if (!parentForm) {
        return newPasswordCounts.visibleCount === 0;
      }

      return (newPasswordCounts.visibleCountByForm.get(fieldForm!) ?? 0) === 0;
    }

    const usernameCounts = this.getUsernameFieldCounts(pageDetails);
    const passwordCounts = this.getCurrentPasswordFieldCounts(pageDetails);

    // If a single username and a single password field exists on the page, we
    // should assume that this field is part of a login form.
    if (usernameCounts.totalCount === 1 && passwordCounts.totalCount === 1) {
      return true;
    }

    // If the field is not structured within a form, we need to identify if the field is present on
    // a page with multiple password fields. If that isn't the case, we can assume this is a login form field.
    if (!parentForm) {
      // If no parent form is found, and multiple password fields are present, we should assume that
      // the passed field belongs to a user account creation form.
      if (passwordCounts.totalCount > 1) {
        return false;
      }

      // If multiple username fields exist on the page, we should assume that
      // the provided field is part of an account creation form.
      if (usernameCounts.visibleCount > 1) {
        return false;
      }

      // If a single username field or less is present on the page, then we can assume that the
      // provided field is for a login form.
      return true;
    }

    // If the field has a form parent and there are multiple visible password fields
    // in the form, this is not a login form field
    if ((passwordCounts.visibleCountByForm.get(fieldForm!) ?? 0) > 1) {
      return false;
    }

    // If the form has any visible username fields, we should treat the field as part of a login form
    if ((usernameCounts.visibleCountByForm.get(fieldForm!) ?? 0) > 0) {
      return true;
    }

    // If the field has a form parent and a username field exists this is a password field
    return true;
  }

  /**
   * Validates the provided field as a username field for a login form.
   *
   * @param field - The field to validate
   * @param pageDetails - The details of the page that the field is on.
   */
  private isUsernameFieldForLoginForm(
    field: AutofillField,
    pageDetails: AutofillPageDetails,
  ): boolean {
    // If the provided field is set with an autocomplete of "username", we should assume that
    // the page developer intends for this field to be interpreted as a username field.

    // Exclude non-login email field from being treated as a login username field
    if (this.isExplicitIdentityEmailField(field)) {
      return false;
    }

    if (this.fieldContainsAutocompleteValues(field, this.loginUsernameAutocompleteValues)) {
      return this.getNewPasswordFieldCounts(pageDetails).visibleCount === 0;
    }

    // If any keywords in the field's data indicates that this is a field for a "new" or "changed"
    // username, we should assume that this field is not for a login form.
    if (fieldContainsKeyword(field, AutoFillConstants.AccountCreationFieldKeywords)) {
      return false;
    }

    // If the field is not explicitly set as a username field, we need to qualify
    // the field based on the other fields that are present on the page.
    const fieldForm = field.form;
    const parentForm = fieldForm ? pageDetails.forms[fieldForm] : undefined;
    const passwordCounts = this.getCurrentPasswordFieldCounts(pageDetails);

    if (isNonLoginUsernameField(field, pageDetails)) {
      return false;
    }

    // If the field is not structured within a form, we need to identify if the field is used in conjunction
    // with a password field. If that's the case, then we should assume that it is a form field element.
    if (!parentForm) {
      // If a formless field is present in a webpage with a single password field, we
      // should assume that it is part of a login workflow.
      if (passwordCounts.visibleCount === 1) {
        return true;
      }

      // If more than a single password field exists on the page, we should assume that the field
      // is part of an account creation form.
      if (passwordCounts.visibleCount > 1) {
        return false;
      }

      // If no visible fields are found on the page, but we have a single password
      // field we should assume that the field is part of a login form.
      if (passwordCounts.totalCount === 1) {
        return true;
      }
      // If the page does not contain any password fields, it might be part of a multistep login form.
      // Before defaulting to login, consult the tie-breaker.
      if (isAmbiguousFieldNonLogin(field, pageDetails)) {
        return false;
      }
      return true;
    }

    // If the field is structured within a form, but no password fields are present in the form,
    // we need to consider whether the field is part of a multistep login form.
    if (passwordCounts.totalCount === 0) {
      // If the form contains a single login-eligible field (excluding non-login types like
      // checkboxes and textareas), we should assume it is part of a multistep login form.
      const loginEligibleCounts = this.getLoginEligibleFieldCounts(pageDetails);
      const formKey = fieldForm!;
      if ((loginEligibleCounts.totalCountByForm.get(formKey) ?? 0) === 1) {
        // Before defaulting to login, consult the tie-breaker.
        if (isAmbiguousFieldNonLogin(field, pageDetails)) {
          return false;
        }
        return true;
      }

      // If multiple login-eligible fields exist within the form, we should check if a
      // single visible field exists. If so, we should assume that the field is part of a login form.
      return (loginEligibleCounts.visibleCountByForm.get(formKey) ?? 0) === 1;
    }

    // If a single password field exists within the page details, and that password field is part of
    // the same form as the provided field, we should assume that the field is part of a login form.
    const visiblePasswordFieldsInForm = passwordCounts.visibleCountByForm.get(fieldForm!) ?? 0;
    if (visiblePasswordFieldsInForm === 1) {
      return true;
    }

    // If multiple visible password fields exist within the page details, we need to assume that the
    // provided field is part of an account creation form.
    if (visiblePasswordFieldsInForm > 1) {
      return false;
    }

    // If we have a single password field we should assume that the field is part of a login form.
    if (passwordCounts.totalCount === 1) {
      return true;
    }

    // If no visible password fields are found, this field might be part of a multipart form.
    return true;
  }

  /**
   * Returns true if the field's structural attributes (htmlName, htmlID, htmlClass,
   * placeholder, title, autoCompleteType — labels excluded) identify it as a cardholder
   * name field. Used by isFieldForCreditCardForm so that:
   *
   * - Fields whose htmlName/htmlID is exactly a cardholder keyword (e.g. `name="name"`,
   *   `name="cardholder"`, `name="cc-name"`) qualify.
   * - CamelCase compounds whose htmlName/htmlID contains both "name" and "card" as
   *   substrings (e.g. `name="nameOnCard"`, `name="cardholderName"`) qualify.
   * - Fields that only carry "name" in their label text (e.g. a "Company Name" label
   *   or a "Name *" group label on an identity first-name field) do NOT qualify.
   *
   * @param field - The field to check
   */
  private isCardholderNameByStructuralAttributes(field: AutofillField): boolean {
    // Strips all non-alphanumerics, matching how isFieldMatch normalises values.
    const [htmlName, htmlID, ...otherValues] = [
      field.htmlName,
      field.htmlID,
      field.htmlClass,
      field.placeholder,
      field.title,
      field.autoCompleteType,
    ].map((value) =>
      typeof value === "string" ? value.toLowerCase().replace(/[^a-zA-Z0-9]+/g, "") : "",
    );

    if ([htmlName, htmlID, ...otherValues].some((v) => this.cardholderStructuralKeywords.has(v))) {
      return true;
    }

    // CamelCase ids like "nameOnCard" are one opaque token, so check for both substrings.
    // htmlName/htmlID only: class names can contain both by coincidence.
    return [htmlName, htmlID].some((v) => v.includes("name") && v.includes("card"));
  }

  /**
   * Returns true if this field is the sole field in `fieldsInScope` that contains "name" or "nom".
   * When multiple fields contain it (e.g. a form with First Name, Last Name, and Company Name
   * labels) it is too ambiguous to signal cardholder name, so the method returns false and lets
   * the caller fall through to other checks. When only one field in scope matches, it is almost
   * certainly the cardholder name field.
   *
   * Matches within words (not whole tokens only), the same rule as the card fill fallback, so
   * compound names like "fullName" or "holderName" still qualify as they did before this check.
   *
   * @param field - The candidate field
   * @param fieldsInScope - All fields to count against (page-level or form-scoped)
   */
  private isLikelyCardholderByNameCount(
    field: AutofillField,
    fieldsInScope: AutofillField[],
    summary?: CreditCardScopeSummary,
  ): boolean {
    const ambiguousNameKeywords = CreditCardAutoFillConstants.AmbiguousCardHolderFieldNames;
    if (!fieldContainsKeyword(field, ambiguousNameKeywords)) {
      return false;
    }
    // A first, middle or last name is only part of a name, so it is never the cardholder name.
    if (
      this.isFieldForIdentityFirstName(field) ||
      this.isFieldForIdentityMiddleName(field) ||
      this.isFieldForIdentityLastName(field)
    ) {
      return false;
    }
    if (summary) {
      if (summary.ambiguousNameCount === undefined) {
        let count = 0;
        for (let i = 0; i < fieldsInScope.length; i++) {
          if (fieldContainsKeyword(fieldsInScope[i], ambiguousNameKeywords)) {
            count++;
          }
        }
        summary.ambiguousNameCount = count;
      }
      return summary.ambiguousNameCount === 1;
    }
    const nameMatchingFields = fieldsInScope.filter((f) =>
      fieldContainsKeyword(f, ambiguousNameKeywords),
    );
    return nameMatchingFields.length === 1;
  }

  /**
   * Validates the provided field as a credit card name field.
   *
   * @param field - The field to validate
   */
  isFieldForCardholderName = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.creditCardNameAutocompleteValues)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      CreditCardAutoFillConstants.CardHolderFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as a credit card number field.
   *
   * @param field - The field to validate
   */
  isFieldForCardNumber = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.creditCardNumberAutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      CreditCardAutoFillConstants.CardNumberFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as a credit card expiration date field.
   *
   * @param field - The field to validate
   */
  isFieldForCardExpirationDate = (field: AutofillField): boolean => {
    if (
      this.fieldContainsAutocompleteValues(field, this.creditCardExpirationDateAutocompleteValue)
    ) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      CreditCardAutoFillConstants.CardExpiryFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as a credit card expiration month field.
   *
   * @param field - The field to validate
   */
  isFieldForCardExpirationMonth = (field: AutofillField): boolean => {
    if (
      this.fieldContainsAutocompleteValues(field, this.creditCardExpirationMonthAutocompleteValue)
    ) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      CreditCardAutoFillConstants.ExpiryMonthFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as a credit card expiration year field.
   *
   * @param field - The field to validate
   */
  isFieldForCardExpirationYear = (field: AutofillField): boolean => {
    if (
      this.fieldContainsAutocompleteValues(field, this.creditCardExpirationYearAutocompleteValue)
    ) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      CreditCardAutoFillConstants.ExpiryYearFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as a credit card CVV field.
   *
   * @param field - The field to validate
   */
  isFieldForCardCvv = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.creditCardCvvAutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      CreditCardAutoFillConstants.CVVFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity title type field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityTitle = (field: AutofillField): boolean => {
    if (
      this.fieldContainsAutocompleteValues(field, this.identityHonorificPrefixAutocompleteValue)
    ) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.TitleFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity full name field.
   *
   * @param field
   */
  isFieldForIdentityFirstName = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.identityFirstNameAutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.FirstnameFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity middle name field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityMiddleName = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.identityMiddleNameAutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.MiddlenameFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   *  Validates the provided field as an identity last name field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityLastName = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.identityLastNameAutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.LastnameFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity full name field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityFullName = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.identityFullNameAutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.FullNameFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity address field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityAddress1 = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.identityAddressLine1AutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      [
        ...IdentityAutoFillConstants.AddressFieldNames,
        ...IdentityAutoFillConstants.Address1FieldNames,
      ],
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity address field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityAddress2 = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.identityAddressLine2AutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.Address2FieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity address field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityAddress3 = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.identityAddressLine3AutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.Address3FieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity city field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityCity = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.identityAddressCityAutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.CityFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity state field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityState = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.identityAddressStateAutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.StateFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity postal code field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityPostalCode = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.identityPostalCodeAutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.PostalCodeFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity country field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityCountry = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.identityCountryAutocompleteValues)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.CountryFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity company field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityCompany = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.identityCompanyAutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.CompanyFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity phone field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityPhone = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.identityPhoneAutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.PhoneFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity email field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityEmail = (field: AutofillField): boolean => {
    if (this.isExplicitIdentityEmailField(field)) {
      return true;
    }

    if (
      this.fieldContainsAutocompleteValues(field, this.emailAutocompleteValue) ||
      field.type === "email" ||
      field.htmlName === "email"
    ) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.EmailFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as an identity username field.
   *
   * @param field - The field to validate
   */
  isFieldForIdentityUsername = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.usernameAutocompleteValue)) {
      return true;
    }

    return fieldContainsKeyword(
      field,
      IdentityAutoFillConstants.UserNameFieldNames,
      KeywordMatchMode.MatchesToken,
    );
  };

  /**
   * Validates the provided field as a username field.
   *
   * @param field - The field to validate
   */
  isUsernameField = (field: AutofillField): boolean => {
    const fieldType = field.type;
    if (
      !fieldType ||
      !this.usernameFieldTypes.has(fieldType) ||
      this.isExcludedFieldType(field, this.excludedAutofillFieldTypesSet) ||
      this.fieldHasDisqualifyingAttributeValue(field) ||
      this.isTotpField(field)
    ) {
      return false;
    }

    return fieldContainsKeyword(field, AutoFillConstants.UsernameFieldNames);
  };

  /**
   * Validates the provided field as an email field.
   *
   * @param field - The field to validate
   */
  isEmailField = (field: AutofillField): boolean => {
    if (this.isTotpField(field)) {
      return false;
    }

    if (field.type === "email") {
      return true;
    }

    return (
      !this.isExcludedFieldType(field, this.excludedAutofillFieldTypesSet) &&
      fieldContainsKeyword(field, AutoFillConstants.EmailFieldNames)
    );
  };

  /**
   * Validates the provided field as a current password field.
   *
   * @param field - The field to validate
   */
  isCurrentPasswordField = (field: AutofillField): boolean => {
    if (
      this.fieldContainsAutocompleteValues(field, this.newPasswordAutoCompleteValue) ||
      fieldContainsKeyword(field, AutoFillConstants.AccountCreationFieldKeywords)
    ) {
      return false;
    }

    return this.isPasswordField(field);
  };

  /**
   * Validates the provided field as a current password field for an update password form.
   *
   * @param field - The field to validate
   */
  isUpdateCurrentPasswordField = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.newPasswordAutoCompleteValue)) {
      return false;
    }

    return (
      this.isPasswordField(field) &&
      fieldContainsKeyword(field, AutoFillConstants.UpdatePasswordFieldKeywords)
    );
  };

  /**
   * Validates the provided field as a new password field.
   *
   * @param field - The field to validate
   */
  isNewPasswordField = (field: AutofillField): boolean => {
    if (this.fieldContainsAutocompleteValues(field, this.currentPasswordAutocompleteValue)) {
      return false;
    }

    return (
      this.isPasswordField(field) &&
      fieldContainsKeyword(field, AutoFillConstants.AccountCreationFieldKeywords)
    );
  };

  /**
   * Validates the provided field as a password field.
   *
   * @param field - The field to validate
   */
  private isPasswordField = (field: AutofillField): boolean => {
    const isInputPasswordType = field.type === "password";
    if (
      (!isInputPasswordType &&
        this.isExcludedFieldType(field, this.excludedAutofillFieldTypesSet)) ||
      this.fieldHasDisqualifyingAttributeValue(field) ||
      this.isTotpField(field)
    ) {
      return false;
    }

    return isInputPasswordType || this.isLikePasswordField(field);
  };

  /**
   * Validates the provided field as a field to indicate if the
   * field potentially acts as a password field.
   *
   * @param field - The field to validate
   */
  private isLikePasswordField(field: AutofillField): boolean {
    if (field.type !== "text") {
      return false;
    }

    // WHATWG autofill tokens. Catches sites with a show password toggle
    // that flips the type to text while preserving autocomplete.
    if (
      AutofillService.autoCompleteTypeIncludesToken(
        field.autoCompleteType,
        AutoFillConstants.AutocompleteCurrentPassword,
      ) ||
      AutofillService.autoCompleteTypeIncludesToken(
        field.autoCompleteType,
        AutoFillConstants.AutocompleteNewPassword,
      )
    ) {
      return true;
    }

    const testedValues = [
      field.htmlID,
      field.htmlName,
      field.placeholder,
      field["label-aria"],
      field["label-tag"],
      field["label-top"],
    ];
    for (let i = 0; i < testedValues.length; i++) {
      const attributeValueToMatch = testedValues[i];

      if (typeof attributeValueToMatch !== "string" || !attributeValueToMatch) {
        continue;
      }

      if (this.valueIsLikePassword(attributeValueToMatch)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Validates the provided value to indicate if the value is like a password.
   *
   * @param value - The value to validate
   */
  private valueIsLikePassword(value: string): boolean {
    if (value == null) {
      return false;
    }
    // Removes all whitespace, _ and - characters
    const cleanedValue = value.toLowerCase().replace(/[\s_-]/g, "");

    if (!AutoFillConstants.PasswordFieldNameTokens.some((t) => cleanedValue.indexOf(t) > -1)) {
      return false;
    }

    return !AutoFillConstants.PasswordFieldExcludeList.some((i) => cleanedValue.indexOf(i) > -1);
  }

  /**
   * Validates whether the provided field is a TOTP field.
   *
   * @param field - The field to validate
   */
  isTotpField = (field: AutofillField): boolean => {
    if (fieldContainsKeyword(field, [...AutoFillConstants.RecoveryCodeFieldNames])) {
      return false;
    }

    if (this.fieldContainsAutocompleteValues(field, this.totpFieldAutocompleteValue)) {
      return true;
    }

    return (
      !this.isExcludedFieldType(field, this.excludedAutofillFieldTypesSet) &&
      fieldContainsKeyword(field, AutoFillConstants.TotpFieldNames)
    );
  };

  /**
   * Validates the provided field to indicate if the field has a
   * disqualifying attribute that would impede autofill entirely.
   *
   * @param field - The field to validate
   */
  private fieldHasDisqualifyingAttributeValue(field: AutofillField): boolean {
    const checkedAttributeValues = [field.htmlID, field.htmlName, field.placeholder];

    for (let i = 0; i < checkedAttributeValues.length; i++) {
      const checkedAttributeValue = checkedAttributeValues[i];
      const cleanedValue = checkedAttributeValue?.toLowerCase().replace(/[\s_-]/g, "");

      if (cleanedValue && this.fieldIgnoreListString.indexOf(cleanedValue) > -1) {
        return true;
      }
    }

    return false;
  }

  /**
   * Validates the provided field to indicate if the field is excluded from autofill.
   *
   * @param field - The field to validate
   * @param excludedTypes - The set of excluded types
   */
  private isExcludedFieldType(field: AutofillField, excludedTypes: Set<string>): boolean {
    const fieldType = field.type;

    if (fieldType && excludedTypes.has(fieldType)) {
      return true;
    }

    return this.isSearchField(field);
  }

  /**
   * Validates the provided field to indicate if the field is a search field.
   *
   * @param field - The field to validate
   */
  private isSearchField(field: AutofillField): boolean {
    const matchFieldAttributeValues = [field.type, field.htmlName, field.htmlID, field.placeholder];
    for (let attrIndex = 0; attrIndex < matchFieldAttributeValues.length; attrIndex++) {
      const attributeValueToMatch = matchFieldAttributeValues[attrIndex];

      if (!attributeValueToMatch) {
        continue;
      }

      // Separate camel case words and case them to lower case values
      const camelCaseSeparatedFieldAttribute = attributeValueToMatch
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .toLowerCase();
      // Split the attribute by non-alphabetical characters to get the keywords
      const attributeKeywords = camelCaseSeparatedFieldAttribute.split(/[^a-z]/gi);

      for (let keywordIndex = 0; keywordIndex < attributeKeywords.length; keywordIndex++) {
        if (this.searchFieldNamesSet.has(attributeKeywords[keywordIndex])) {
          return true;
        }
      }
    }

    return false;
  }

  /**
   * Validates the provided field to indicate if the field is a submit button for a login form.
   *
   * @param element - The element to validate
   */
  isElementLoginSubmitButton = (element: HTMLElement): boolean => {
    const keywordValues = this.getSubmitButtonKeywords(element);
    return SubmitLoginButtonNames.some((keyword) => keywordValues.indexOf(keyword) > -1);
  };

  /**
   * Validates the provided field to indicate if the field is a submit button for a change password form.
   *
   * @param element - The element to validate
   */
  isElementChangePasswordSubmitButton = (element: HTMLElement): boolean => {
    const keywordValues = this.getSubmitButtonKeywords(element);
    return SubmitChangePasswordButtonNames.some((keyword) => keywordValues.indexOf(keyword) > -1);
  };

  /**
   * Gather the keywords from the provided element to validate the submit button.
   *
   * @param element - The element to validate
   */
  private getSubmitButtonKeywords(element: HTMLElement): string {
    if (!this.submitButtonKeywordsMap.has(element)) {
      const keywordsSet = getSubmitButtonKeywordsSet(element);
      this.submitButtonKeywordsMap.set(element, Array.from(keywordsSet).join(","));
    }

    return this.submitButtonKeywordsMap.get(element) || "";
  }

  /**
   * Separates the provided field data into space-separated values and checks if any
   * of the values are present in the provided set of autocomplete values.
   *
   * @param autofillFieldData - The field autocomplete value to validate
   * @param compareValues - The set of autocomplete values to check against
   */
  private fieldContainsAutocompleteValues(
    autofillFieldData: AutofillField,
    compareValues: string | Set<string>,
  ) {
    const fieldAutocompleteValue = autofillFieldData.autoCompleteType;
    if (!fieldAutocompleteValue || typeof fieldAutocompleteValue !== "string") {
      return false;
    }

    if (typeof compareValues === "string") {
      return AutofillService.autoCompleteTypeIncludesToken(fieldAutocompleteValue, compareValues);
    }

    for (const token of compareValues) {
      if (AutofillService.autoCompleteTypeIncludesToken(fieldAutocompleteValue, token)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Validates the provided field has `current-password` attribute
   *
   * * @param field - The field to validate
   */
  hasCurrentPasswordAutocomplete = (field: AutofillField): boolean => {
    return this.fieldContainsAutocompleteValues(field, this.currentPasswordAutocompleteValue);
  };
}
