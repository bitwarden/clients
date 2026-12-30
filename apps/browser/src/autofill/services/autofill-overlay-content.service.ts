import "@webcomponents/custom-elements";
import "lit/polyfill-support.js";
import { FocusableElement, tabbable } from "tabbable";

import {
  AutofillTargetingRuleTypes,
  AUTOFILL_OVERLAY_HANDLE_REPOSITION,
  AUTOFILL_OVERLAY_HANDLE_SCROLL,
  AUTOFILL_TRIGGER_FORM_FIELD_SUBMIT,
  EVENTS,
} from "@bitwarden/common/autofill/constants";
import { AutofillTargetingRuleType } from "@bitwarden/common/autofill/types";
import { CipherType } from "@bitwarden/common/vault/enums";

import { ModifyLoginCipherFormData } from "../background/abstractions/overlay-notifications.background";
import {
  FocusedFieldData,
  NewCardCipherData,
  NewIdentityCipherData,
  NewLoginCipherData,
  SubFrameOffsetData,
} from "../background/abstractions/overlay.background";
import { AutofillExtensionMessage } from "../content/abstractions/autofill-init";
import { AutofillFieldQualifier, AutofillFieldQualifierType } from "../enums/autofill-field.enums";
import {
  AutofillOverlayElement,
  InlineMenuAccountCreationFieldType,
  InlineMenuFillTypes,
  MAX_SUB_FRAME_DEPTH,
  RedirectFocusDirection,
} from "../enums/autofill-overlay.enum";
import { forgetMenuOffers, MenuOffers, menuOffersFor } from "../field-scoring/menu-offers";
import { groupFields } from "../field-scoring/signals";
import { FieldRole } from "../field-scoring/types";
import AutofillField from "../models/autofill-field";
import AutofillPageDetails from "../models/autofill-page-details";
import { AutofillInlineMenuContentService } from "../overlay/inline-menu/abstractions/autofill-inline-menu-content.service";
import { ElementWithOpId, FillableFormFieldElement, FormFieldElement } from "../types";
import {
  currentlyInSandboxedIframe,
  debounce,
  elementIsFillableFormField,
  elementIsSelectElement,
  getAttributeBoolean,
  isReadonlyOrDisabledFormFieldElement,
  isSubFramePositioningMessageData,
  elementIsAnchorElement,
  elementIsButtonElement,
  elementIsTypeSubmitElement,
  sendExtensionMessage,
  throttle,
} from "../utils";
import { EventSecurity } from "../utils/event-security";
import { getSubFrameUrlVariations } from "../utils/url-variations";

import {
  AutofillOverlayContentExtensionMessageHandlers,
  AutofillOverlayContentService as AutofillOverlayContentServiceInterface,
  SubFrameOffsetWindowMessageData,
} from "./abstractions/autofill-overlay-content.service";
import { DomElementVisibilityService } from "./abstractions/dom-element-visibility.service";
import { DomQueryService } from "./abstractions/dom-query.service";
import { InlineMenuFieldQualificationService } from "./abstractions/inline-menu-field-qualifications.service";
import {
  AutoFillConstants,
  loginQualifiers,
  cardQualifiers,
  identityQualifiers,
  targetedFormCategoryFillTypes,
} from "./autofill-constants";

/**
 * Where a value typed into a field with this role is kept for a new vault item. A username, an email
 * and a phone number also count as a login's username, see `storeQualifiedUserFilledField`.
 */
const qualifierForRole: Partial<Record<FieldRole, AutofillFieldQualifierType>> = {
  username: AutofillFieldQualifier.identityUsername,
  password: AutofillFieldQualifier.password,
  newPassword: AutofillFieldQualifier.newPassword,

  cardholderName: AutofillFieldQualifier.cardholderName,
  cardNumber: AutofillFieldQualifier.cardNumber,
  cardExpirationMonth: AutofillFieldQualifier.cardExpirationMonth,
  cardExpirationYear: AutofillFieldQualifier.cardExpirationYear,
  cardExpirationDate: AutofillFieldQualifier.cardExpirationDate,
  cardCvv: AutofillFieldQualifier.cardCvv,

  honorificPrefix: AutofillFieldQualifier.identityTitle,
  firstName: AutofillFieldQualifier.identityFirstName,
  middleName: AutofillFieldQualifier.identityMiddleName,
  lastName: AutofillFieldQualifier.identityLastName,
  fullName: AutofillFieldQualifier.identityFullName,
  streetAddress: AutofillFieldQualifier.identityAddress1,
  addressLine1: AutofillFieldQualifier.identityAddress1,
  addressLine2: AutofillFieldQualifier.identityAddress2,
  addressLine3: AutofillFieldQualifier.identityAddress3,
  addressLevel2: AutofillFieldQualifier.identityCity,
  addressLevel1: AutofillFieldQualifier.identityState,
  postalCode: AutofillFieldQualifier.identityPostalCode,
  country: AutofillFieldQualifier.identityCountry,
  organization: AutofillFieldQualifier.identityCompany,
  phone: AutofillFieldQualifier.identityPhone,
  email: AutofillFieldQualifier.identityEmail,
};

export class AutofillOverlayContentService implements AutofillOverlayContentServiceInterface {
  pageDetailsUpdateRequired = false;
  private showInlineMenuIdentities: boolean = false;
  private showInlineMenuCards: boolean = false;
  private inlineMenuFilteringIsEnabled: boolean = false;
  private showInlineMenuSshKeys: boolean = false;
  private fieldScoringRequest?: Promise<void>;
  private fieldScoring: boolean = false;
  private verificationCodesAllowed: boolean = false;
  private readonly findTabs = tabbable;
  private readonly sendExtensionMessage = sendExtensionMessage;
  private formFieldElements: Map<ElementWithOpId<FormFieldElement>, AutofillField> = new Map();
  private hiddenFormFieldElements: WeakMap<ElementWithOpId<FormFieldElement>, AutofillField> =
    new WeakMap();
  /** The page details used last, and the element of each field, to decide again on a form. */
  private latestPageDetails: AutofillPageDetails | null = null;
  private elementsByField: WeakMap<AutofillField, ElementWithOpId<FormFieldElement>> =
    new WeakMap();
  private formElements: Set<HTMLFormElement> = new Set();
  private submitElements: Set<HTMLElement> = new Set();
  private fieldsWithSubmitElements: WeakMap<FillableFormFieldElement, HTMLElement> = new WeakMap();
  private ignoredFieldTypes: Set<string> = new Set(AutoFillConstants.ExcludedInlineMenuTypes);
  private userFilledFields: Record<string, FillableFormFieldElement> | null = {};
  private focusableElements: FocusableElement[] = [];
  private mostRecentlyFocusedField: ElementWithOpId<FormFieldElement> | null = null;
  private focusedFieldData: FocusedFieldData | null = null;
  private closeInlineMenuOnRedirectTimeout: number | NodeJS.Timeout | null = null;
  private focusInlineMenuListTimeout: number | NodeJS.Timeout | null = null;
  private eventHandlersMemo: { [key: string]: EventListener } = {};
  private readonly extensionMessageHandlers: AutofillOverlayContentExtensionMessageHandlers = {
    addNewVaultItemFromOverlay: ({ message }) => this.addNewVaultItem(message),
    focusMostRecentlyFocusedField: () => this.focusMostRecentlyFocusedField(),
    blurMostRecentlyFocusedField: () => this.blurMostRecentlyFocusedField(),
    unsetMostRecentlyFocusedField: () => this.unsetMostRecentlyFocusedField(),
    checkIsMostRecentlyFocusedFieldWithinViewport: () =>
      this.checkIsMostRecentlyFocusedFieldWithinViewport(),
    bgVaultItemRepromptPopoutOpened: () => this.blurMostRecentlyFocusedField(true),
    bgUnlockPopoutOpened: () => this.blurMostRecentlyFocusedField(true),
    redirectAutofillInlineMenuFocusOut: ({ message }) =>
      this.redirectInlineMenuFocusOut(message?.data?.direction),
    getSubFrameOffsets: ({ message }) => this.getSubFrameOffsets(message),
    getSubFrameOffsetsFromWindowMessage: ({ message }) =>
      this.getSubFrameOffsetsFromWindowMessage(message),
    checkMostRecentlyFocusedFieldHasValue: () => this.mostRecentlyFocusedFieldHasValue(),
    setupRebuildSubFrameOffsetsListeners: () => this.setupRebuildSubFrameOffsetsListeners(),
    destroyAutofillInlineMenuListeners: () => this.destroy(),
    getInlineMenuFormFieldData: ({ message }) =>
      this.handleGetInlineMenuFormFieldDataMessage(message),
    generatedPasswordModifyLogin: () => this.sendGeneratedPasswordModifyLogin(),
  };
  private readonly loginFieldQualifiers: Record<string, CallableFunction> = {
    [AutofillFieldQualifier.username]: this.inlineMenuFieldQualificationService.isUsernameField,
    [AutofillFieldQualifier.password]:
      this.inlineMenuFieldQualificationService.isCurrentPasswordField,
  };
  private readonly accountCreationFieldQualifiers: Record<string, CallableFunction> = {
    [AutofillFieldQualifier.username]: this.inlineMenuFieldQualificationService.isUsernameField,
    [AutofillFieldQualifier.newPassword]:
      this.inlineMenuFieldQualificationService.isNewPasswordField,
  };
  private readonly cardFieldQualifiers: Record<string, CallableFunction> = {
    [AutofillFieldQualifier.cardholderName]:
      this.inlineMenuFieldQualificationService.isFieldForCardholderName,
    [AutofillFieldQualifier.cardNumber]:
      this.inlineMenuFieldQualificationService.isFieldForCardNumber,
    [AutofillFieldQualifier.cardExpirationMonth]:
      this.inlineMenuFieldQualificationService.isFieldForCardExpirationMonth,
    [AutofillFieldQualifier.cardExpirationYear]:
      this.inlineMenuFieldQualificationService.isFieldForCardExpirationYear,
    [AutofillFieldQualifier.cardExpirationDate]:
      this.inlineMenuFieldQualificationService.isFieldForCardExpirationDate,
    [AutofillFieldQualifier.cardCvv]: this.inlineMenuFieldQualificationService.isFieldForCardCvv,
  };
  private readonly identityFieldQualifiers: Record<string, CallableFunction> = {
    [AutofillFieldQualifier.identityTitle]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityTitle,
    [AutofillFieldQualifier.identityFirstName]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityFirstName,
    [AutofillFieldQualifier.identityMiddleName]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityMiddleName,
    [AutofillFieldQualifier.identityLastName]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityLastName,
    [AutofillFieldQualifier.identityFullName]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityFullName,
    [AutofillFieldQualifier.identityAddress1]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityAddress1,
    [AutofillFieldQualifier.identityAddress2]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityAddress2,
    [AutofillFieldQualifier.identityAddress3]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityAddress3,
    [AutofillFieldQualifier.identityCity]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityCity,
    [AutofillFieldQualifier.identityState]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityState,
    [AutofillFieldQualifier.identityPostalCode]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityPostalCode,
    [AutofillFieldQualifier.identityCountry]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityCountry,
    [AutofillFieldQualifier.identityCompany]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityCompany,
    [AutofillFieldQualifier.identityPhone]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityPhone,
    [AutofillFieldQualifier.identityEmail]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityEmail,
    [AutofillFieldQualifier.identityUsername]:
      this.inlineMenuFieldQualificationService.isFieldForIdentityUsername,
  };

  private isMonitoring = false;
  /** Counts how often monitoring stopped, to notice a stop while waiting for an answer. */
  private monitoringStops = 0;

  constructor(
    private domQueryService: DomQueryService,
    private domElementVisibilityService: DomElementVisibilityService,
    private inlineMenuFieldQualificationService: InlineMenuFieldQualificationService,
    private inlineMenuContentService?: AutofillInlineMenuContentService,
  ) {}

  /**
   * Attaches the global event listeners that drive inline menu placement and
   * focus tracking. Defers attachment until DOMContentLoaded when the page
   * is still loading. Idempotent.
   */
  startMonitoring(): void {
    if (this.isMonitoring) {
      return;
    }
    this.isMonitoring = true;
    void this.getInlineMenuCardsVisibility();
    void this.getFilterInlineMenuSettingValue();
    void this.getInlineMenuIdentitiesVisibility();
    void this.getInlineMenuSshKeysVisibility();

    if (globalThis.document.readyState === "loading") {
      globalThis.document.addEventListener(EVENTS.DOMCONTENTLOADED, this.setupGlobalEventListeners);
      return;
    }

    this.setupGlobalEventListeners();
  }

  /**
   * Detaches global and per-field event listeners, clears monitoring-scoped
   * timers and caches, and resets focus tracking so a future
   * `startMonitoring()` begins fresh. Idempotent.
   */
  stopMonitoring(): void {
    this.isMonitoring = false;
    this.monitoringStops++;
    globalThis.document.removeEventListener(
      EVENTS.DOMCONTENTLOADED,
      this.setupGlobalEventListeners,
    );
    globalThis.removeEventListener(EVENTS.MESSAGE, this.handleWindowMessageEvent);
    globalThis.document.removeEventListener(
      EVENTS.VISIBILITYCHANGE,
      this.handleVisibilityChangeEvent,
    );
    globalThis.removeEventListener(EVENTS.FOCUSOUT, this.handleWindowFocusOutEvent);
    this.removeOverlayRepositionEventListeners();
    this.removeRebuildSubFrameOffsetsListeners();
    this.removeSubFrameFocusOutListeners();
    this.formFieldElements.forEach((_autofillField, formFieldElement) =>
      this.removeFormFieldElementEventListeners(formFieldElement),
    );
    this.clearFocusInlineMenuListTimeout();
    this.clearCloseInlineMenuOnRedirectTimeout();

    // Clear caches so that message handlers that arrive while monitoring is stopped
    // short-circuit on empty state instead of walking stale data.
    this.formFieldElements.clear();
    this.latestPageDetails = null;
    this.formElements.clear();
    this.submitElements.clear();
    this.focusableElements = [];
    this.clearUserFilledFields();
    this.mostRecentlyFocusedField = null;
    this.focusedFieldData = null;
    this.pageDetailsUpdateRequired = false;
  }

  /**
   * Getter used to access the extension message handlers associated
   * with the autofill overlay content service.
   */
  get messageHandlers(): AutofillOverlayContentExtensionMessageHandlers {
    return this.extensionMessageHandlers;
  }

  /**
   * Sets up the autofill inline menu listener on the form field element. This method is called
   * during the page details collection process.
   *
   * @param formFieldElement - Form field elements identified during the page details collection process.
   * @param autofillFieldData - Autofill field data captured from the form field element.
   * @param pageDetails - The collected page details from the tab.
   */
  async setupOverlayListeners(
    formFieldElement: ElementWithOpId<FormFieldElement>,
    autofillFieldData: AutofillField,
    pageDetails: AutofillPageDetails,
  ) {
    if (currentlyInSandboxedIframe()) {
      return;
    }

    const monitoringStops = this.monitoringStops;
    await this.loadFieldScoring();
    if (monitoringStops !== this.monitoringStops) {
      return;
    }

    this.latestPageDetails = pageDetails;
    this.elementsByField.set(autofillFieldData, formFieldElement);

    // Checked after the wait, so that of two collections waiting for the answer only one goes on.
    if (this.formFieldElements.has(formFieldElement)) {
      return;
    }

    if (this.isIgnoredField(autofillFieldData, pageDetails)) {
      if (this.fieldScoring) {
        // The field may have been hidden and offered something in an earlier collection.
        this.removeHiddenFieldFallbackListener(formFieldElement);
      }
      return;
    }

    if (this.isHiddenField(formFieldElement, autofillFieldData)) {
      return;
    }

    if (isReadonlyOrDisabledFormFieldElement(formFieldElement, autofillFieldData)) {
      return;
    }

    await this.setupOverlayListenersOnQualifiedField(formFieldElement, autofillFieldData);
  }

  async updateOffersBeside(shownFields: AutofillField[]) {
    const monitoringStops = this.monitoringStops;
    await this.loadFieldScoring();
    const pageDetails = this.latestPageDetails;
    if (monitoringStops !== this.monitoringStops || !this.fieldScoring || !pageDetails) {
      return;
    }

    forgetMenuOffers(pageDetails);
    // The background decides what to fill with a copy of its own.
    this.pageDetailsUpdateRequired = true;

    const besideShown = groupFields(pageDetails)
      .map(({ fields }) => fields)
      .filter((fields) => fields.some((field) => shownFields.includes(field)))
      .flat();
    await Promise.all(besideShown.map((field) => this.updateOffer(field, pageDetails)));
  }

  /** Decides again what the inline menu offers on a field, and adds or removes the menu for it. */
  private async updateOffer(autofillFieldData: AutofillField, pageDetails: AutofillPageDetails) {
    const formFieldElement = this.elementsByField.get(autofillFieldData);
    if (!formFieldElement) {
      return;
    }
    if (!this.formFieldElements.has(formFieldElement)) {
      await this.setupOverlayListeners(formFieldElement, autofillFieldData, pageDetails);
      return;
    }

    const { inlineMenuFillType, accountCreationFieldType } = autofillFieldData;
    const ignored = this.isIgnoredField(autofillFieldData, pageDetails);
    if (ignored) {
      this.removeFormFieldElementEventListeners(formFieldElement);
      this.formFieldElements.delete(formFieldElement);
    }

    const changed =
      ignored ||
      inlineMenuFillType !== autofillFieldData.inlineMenuFillType ||
      accountCreationFieldType !== autofillFieldData.accountCreationFieldType;
    if (!changed || !this.isFocused(formFieldElement)) {
      return;
    }
    if (ignored) {
      await this.sendExtensionMessage("closeAutofillInlineMenu", { forceCloseInlineMenu: true });
    } else {
      await this.triggerFormFieldFocusedAction(formFieldElement);
    }
  }

  private isFocused(formFieldElement: ElementWithOpId<FormFieldElement>): boolean {
    return (
      globalThis.document.hasFocus() &&
      this.getRootNodeActiveElement(formFieldElement) === formFieldElement
    );
  }

  /**
   * Removes focus from the most recently focused field element.
   */
  async blurMostRecentlyFocusedField(isClosingInlineMenu: boolean = false) {
    this.mostRecentlyFocusedField?.blur();

    if (isClosingInlineMenu) {
      await this.sendExtensionMessage("closeAutofillInlineMenu", { forceCloseInlineMenu: true });
    }
  }

  refreshMenuLayerPosition = () => this.inlineMenuContentService?.refreshTopLayerPosition();

  isElementInlineMenu = (element: Element): boolean =>
    this.inlineMenuContentService?.isElementInlineMenu(element) ?? false;

  getUnownedTopLayerItems = (includeCandidates?: boolean) =>
    this.inlineMenuContentService?.getUnownedTopLayerItems(includeCandidates);

  /**
   * Clears all cached user filled fields.
   */
  clearUserFilledFields() {
    if (!this.userFilledFields) {
      return;
    }
    this.userFilledFields = {};
  }

  /**
   * On password generation, send form field data i.e. modified login data
   */
  sendGeneratedPasswordModifyLogin = async () => {
    await this.sendExtensionMessage("generatedPasswordFilled", this.getFormFieldData());
  };

  /**
   * Formats any found user filled fields for a login cipher and sends a message
   * to the background script to add a new cipher.
   */
  private async addNewVaultItem({ addNewCipherType }: AutofillExtensionMessage) {
    const command = "autofillOverlayAddNewVaultItem";
    const password =
      this.userFilledFields?.["newPassword"]?.value || this.userFilledFields?.["password"]?.value;

    if (addNewCipherType === CipherType.Login) {
      const login: NewLoginCipherData = {
        username: this.userFilledFields?.["username"]?.value || "",
        password: password || "",
        uri: globalThis.document.URL,
        hostname: globalThis.document.location.hostname,
      };

      await this.sendExtensionMessage(command, { addNewCipherType, login });

      return;
    }

    if (addNewCipherType === CipherType.Card) {
      const card: NewCardCipherData = {
        cardholderName: this.userFilledFields?.["cardholderName"]?.value || "",
        number: this.userFilledFields?.["cardNumber"]?.value || "",
        expirationMonth: this.userFilledFields?.["cardExpirationMonth"]?.value || "",
        expirationYear: this.userFilledFields?.["cardExpirationYear"]?.value || "",
        expirationDate: this.userFilledFields?.["cardExpirationDate"]?.value || "",
        cvv: this.userFilledFields?.["cardCvv"]?.value || "",
      };

      await this.sendExtensionMessage(command, { addNewCipherType, card });

      return;
    }

    if (addNewCipherType === CipherType.Identity) {
      const identity: NewIdentityCipherData = {
        title: this.userFilledFields?.["identityTitle"]?.value || "",
        firstName: this.userFilledFields?.["identityFirstName"]?.value || "",
        middleName: this.userFilledFields?.["identityMiddleName"]?.value || "",
        lastName: this.userFilledFields?.["identityLastName"]?.value || "",
        fullName: this.userFilledFields?.["identityFullName"]?.value || "",
        address1: this.userFilledFields?.["identityAddress1"]?.value || "",
        address2: this.userFilledFields?.["identityAddress2"]?.value || "",
        address3: this.userFilledFields?.["identityAddress3"]?.value || "",
        city: this.userFilledFields?.["identityCity"]?.value || "",
        state: this.userFilledFields?.["identityState"]?.value || "",
        postalCode: this.userFilledFields?.["identityPostalCode"]?.value || "",
        country: this.userFilledFields?.["identityCountry"]?.value || "",
        company: this.userFilledFields?.["identityCompany"]?.value || "",
        phone: this.userFilledFields?.["identityPhone"]?.value || "",
        email: this.userFilledFields?.["identityEmail"]?.value || "",
        username: this.userFilledFields?.["identityUsername"]?.value || "",
      };

      await this.sendExtensionMessage(command, { addNewCipherType, identity });

      return;
    }

    if (addNewCipherType === CipherType.SshKey) {
      // SSH keys cannot be captured from the page, so open a blank add/edit item.
      await this.sendExtensionMessage(command, { addNewCipherType });
    }
  }

  /**
   * Focuses the most recently focused field element.
   */
  private focusMostRecentlyFocusedField() {
    this.mostRecentlyFocusedField?.focus();
  }

  /**
   * Sets the most recently focused field within the current frame to a `null` value.
   */
  private unsetMostRecentlyFocusedField() {
    this.mostRecentlyFocusedField = null;
  }

  /**
   * Redirects the keyboard focus out of the inline menu, selecting the element that is
   * either previous or next in the tab order. If the direction is current, the most
   * recently focused field will be focused.
   *
   * @param direction - The direction to redirect the focus out.
   */
  private async redirectInlineMenuFocusOut(direction?: string) {
    if (!direction || !this.mostRecentlyFocusedField || !(await this.isInlineMenuListVisible())) {
      return;
    }

    if (direction === RedirectFocusDirection.Current) {
      this.focusMostRecentlyFocusedField();
      this.closeInlineMenuOnRedirectTimeout = globalThis.setTimeout(
        () => void this.sendExtensionMessage("closeAutofillInlineMenu"),
        100,
      );
      return;
    }

    if (!this.focusableElements.length) {
      this.focusableElements = this.findTabs(globalThis.document.body, { getShadowRoot: true });
    }

    const focusedElementIndex = this.focusableElements.findIndex(
      (element) => element === this.mostRecentlyFocusedField,
    );

    const indexOffset = direction === RedirectFocusDirection.Previous ? -1 : 1;
    const redirectFocusElement = this.focusableElements[focusedElementIndex + indexOffset];
    if (redirectFocusElement) {
      redirectFocusElement.focus();
      return;
    }

    this.focusMostRecentlyFocusedField();
  }

  /**
   * Sets up the event listeners that facilitate interaction with the form field elements.
   * Will clear any cached form field element handlers that are encountered when setting
   * up a form field element.
   *
   * @param formFieldElement - The form field element to set up the event listeners for.
   */
  private setupFormFieldElementEventListeners(formFieldElement: ElementWithOpId<FormFieldElement>) {
    this.removeCachedFormFieldEventListeners(formFieldElement);

    formFieldElement.addEventListener(
      EVENTS.INPUT,
      this.handleFormFieldInputEvent(formFieldElement),
    );
    formFieldElement.addEventListener(
      EVENTS.FOCUS,
      this.handleFormFieldFocusEvent(formFieldElement),
    );

    if (elementIsSelectElement(formFieldElement)) {
      return;
    }

    formFieldElement.addEventListener(EVENTS.BLUR, this.handleFormFieldBlurEvent);
    formFieldElement.addEventListener(EVENTS.KEYUP, this.handleFormFieldKeyupEventAsListener);
    formFieldElement.addEventListener(
      EVENTS.CLICK,
      this.handleFormFieldClickEvent(formFieldElement),
    );
  }

  /** Removes every listener that `setupFormFieldElementEventListeners` adds. */
  private removeFormFieldElementEventListeners(
    formFieldElement: ElementWithOpId<FormFieldElement>,
  ) {
    this.removeCachedFormFieldEventListeners(formFieldElement);
    formFieldElement.removeEventListener(EVENTS.BLUR, this.handleFormFieldBlurEvent);
    formFieldElement.removeEventListener(EVENTS.KEYUP, this.handleFormFieldKeyupEventAsListener);
  }

  /**
   * Removes any cached form field element handlers that are encountered
   * when setting up a form field element to present the inline menu.
   *
   * @param formFieldElement - The form field element to remove the cached handlers for.
   */
  private removeCachedFormFieldEventListeners(formFieldElement: ElementWithOpId<FormFieldElement>) {
    const handlers = [EVENTS.INPUT, EVENTS.CLICK, EVENTS.FOCUS];
    for (let index = 0; index < handlers.length; index++) {
      const event = handlers[index];
      const memoIndex = this.getFormFieldHandlerMemoIndex(formFieldElement, event);
      const existingHandler = this.eventHandlersMemo[memoIndex];
      if (!existingHandler) {
        // continue, not return: a missing memo for one event must not skip the others.
        continue;
      }

      formFieldElement.removeEventListener(event, existingHandler);
      delete this.eventHandlersMemo[memoIndex];
    }
  }

  /**
   * Sets up listeners on the submit button that triggers a submission of the field's form.
   *
   * @param formFieldElement - The form field element to set up the submit button listeners for.
   * @param autofillFieldData - Autofill field data captured from the form field element.
   */
  private async setupFormSubmissionEventListeners(
    formFieldElement: ElementWithOpId<FormFieldElement>,
    autofillFieldData: AutofillField,
  ) {
    if (
      !elementIsFillableFormField(formFieldElement) ||
      autofillFieldData.inlineMenuFillType === CipherType.Card
    ) {
      return;
    }

    if (autofillFieldData.form) {
      await this.setupSubmitListenerOnFieldWithForms(formFieldElement);
      return;
    }

    await this.setupSubmitListenerOnFormlessField(formFieldElement);
    return;
  }

  /**
   * Sets up the submit listener on the form field element that contains a form element.
   * Will establish on submit event listeners on the form element and click listeners on
   * the submit button element that triggers the submission of the form.
   *
   * @param formFieldElement - The form field element to set up the submit listener for.
   */
  private async setupSubmitListenerOnFieldWithForms(formFieldElement: FillableFormFieldElement) {
    const formElement = formFieldElement.form;
    if (formElement && !this.formElements.has(formElement)) {
      this.formElements.add(formElement);
      formElement.addEventListener(EVENTS.SUBMIT, this.handleFormFieldSubmitEvent);

      const closestSubmitButton = await this.findSubmitButton(formElement);

      // If we cannot find a submit button within the form, check for a submit button outside the form.
      if (!closestSubmitButton) {
        await this.setupSubmitListenerOnFormlessField(formFieldElement);
        return;
      }

      this.setupSubmitButtonEventListeners(closestSubmitButton);
      return;
    }
  }

  /**
   * Sets up the submit listener on the form field element that does not contain a form element.
   * Will establish a submit button event listener on the closest formless submit button element.
   *
   * @param formFieldElement - The form field element to set up the submit listener for.
   */
  private async setupSubmitListenerOnFormlessField(formFieldElement: FillableFormFieldElement) {
    if (formFieldElement && !this.fieldsWithSubmitElements.has(formFieldElement)) {
      const closestSubmitButton = await this.findClosestFormlessSubmitButton(formFieldElement);

      if (closestSubmitButton) {
        this.setupSubmitButtonEventListeners(closestSubmitButton);
      }
    }
    return;
  }

  /**
   * Finds the closest formless submit button element to the form field element.
   *
   * @param formFieldElement - The form field element to find the closest formless submit button for.
   */
  private async findClosestFormlessSubmitButton(
    formFieldElement: FillableFormFieldElement,
  ): Promise<HTMLElement | null> {
    let currentElement: HTMLElement | null = formFieldElement;

    while (currentElement && currentElement.tagName !== "HTML") {
      const element: HTMLElement = currentElement;
      const submitButton = await this.findSubmitButton(element);
      if (submitButton) {
        this.formFieldElements.forEach((_, fieldElement) => {
          if (element.contains(fieldElement)) {
            this.fieldsWithSubmitElements.set(
              fieldElement as FillableFormFieldElement,
              submitButton,
            );
          }
        });
        return submitButton;
      }

      if (!element.parentElement && element.getRootNode() instanceof ShadowRoot) {
        currentElement = (element.getRootNode() as ShadowRoot).host as HTMLElement;
        continue;
      }

      currentElement = element.parentElement;
    }

    return null;
  }

  /**
   * Finds the submit button element within the provided element. Will attempt to find a generic
   * submit element before attempting to find a button or button-like element.
   *
   * @param element - The element to find the submit button within.
   */
  private async findSubmitButton(element: HTMLElement): Promise<HTMLElement | null> {
    const genericSubmitElement = await this.querySubmitButtonElement(
      element,
      "[type='submit']",
      (element) => elementIsTypeSubmitElement(element),
    );
    if (genericSubmitElement) {
      return genericSubmitElement;
    }

    const submitButtonElement = await this.querySubmitButtonElement(
      element,
      "button, [type='button']",
      (element) => elementIsButtonElement(element),
    );
    if (submitButtonElement) {
      return submitButtonElement;
    }

    // If the submit button is not a traditional button element, check for an anchor element that contains submission keywords.
    const submitAnchorElement = await this.querySubmitButtonElement(element, "a", (element) =>
      elementIsAnchorElement(element),
    );
    if (submitAnchorElement) {
      return submitAnchorElement;
    }

    return null;
  }

  /**
   * Queries the provided element for a submit button element using the provided selector.
   *
   * @param element - The element to query for a submit button.
   * @param selector - The selector to use to query the element for a submit button.
   * @param treeWalkerFilter - The tree walker filter to use when querying the element.
   */
  private async querySubmitButtonElement(
    element: HTMLElement,
    selector: string,
    treeWalkerFilter: (element: Element) => boolean,
  ) {
    const submitButtonElements = this.domQueryService.query<HTMLButtonElement>(
      element,
      selector,
      treeWalkerFilter,
    );
    for (let index = 0; index < submitButtonElements.length; index++) {
      const submitElement = submitButtonElements[index];
      if (
        this.isElementSubmitButton(submitElement) &&
        (await this.domElementVisibilityService.isElementViewable(submitElement))
      ) {
        return submitElement;
      }
    }
  }

  /**
   * Determines if the provided element is a submit button element.
   *
   * @param element - The element to determine if it is a submit button.
   */
  private isElementSubmitButton(element: HTMLElement) {
    return (
      this.inlineMenuFieldQualificationService.isElementLoginSubmitButton(element) ||
      this.inlineMenuFieldQualificationService.isElementChangePasswordSubmitButton(element)
    );
  }

  /**
   * Sets up the event listeners that trigger an indication that a form has been submitted.
   *
   * @param submitButton - The submit button element to set up the event listeners for.
   */
  private setupSubmitButtonEventListeners = (submitButton: HTMLElement) => {
    if (!submitButton || this.submitElements.has(submitButton)) {
      return;
    }

    this.submitElements.add(submitButton);

    const handler = this.useEventHandlersMemo(
      throttle(
        this.handleSubmitButtonInteraction as (...args: unknown[]) => unknown,
        150,
      ) as EventListener,
      AUTOFILL_TRIGGER_FORM_FIELD_SUBMIT,
    );
    submitButton.addEventListener(EVENTS.KEYUP, handler);
    globalThis.document.addEventListener(EVENTS.CLICK, handler);
    globalThis.document.addEventListener(EVENTS.MOUSEUP, handler);
  };

  /**
   * Handles click and keyup events that trigger behavior for a submit button element.
   *
   * @param event - The event that triggered the submit button interaction.
   */
  private handleSubmitButtonInteraction = (event: PointerEvent) => {
    if (
      /**
       * Reject synthetic events (not originating from the user agent)
       */
      !EventSecurity.isEventTrusted(event) ||
      !this.submitElements.has(event.target as HTMLElement) ||
      (event.type === "keyup" &&
        !["Enter", "Space"].includes((event as unknown as KeyboardEvent).code))
    ) {
      return;
    }

    this.handleFormFieldSubmitEvent();
  };

  /**
   * Handles the repositioning of the autofill overlay when the form is submitted.
   */
  private handleFormFieldSubmitEvent = () => {
    void this.sendExtensionMessage("formFieldSubmitted", this.getFormFieldData());
  };

  /**
   * Handles capturing the form field data for a notification message. Will not trigger this behavior
   * in the case where the user is still typing in the field unless the focus is ignored.
   */
  private handleGetInlineMenuFormFieldDataMessage = async ({
    ignoreFieldFocus,
  }: AutofillExtensionMessage) => {
    if (!ignoreFieldFocus && (await this.isFieldCurrentlyFocused())) {
      return;
    }

    return this.getFormFieldData();
  };

  /**
   * Returns the form field data used for add login and change password notifications.
   */
  private getFormFieldData = (): ModifyLoginCipherFormData => {
    return {
      uri: globalThis.document.URL,
      username: this.userFilledFields?.["username"]?.value || "",
      password: this.userFilledFields?.["password"]?.value || "",
      newPassword: this.userFilledFields?.["newPassword"]?.value || "",
    };
  };

  /**
   * Helper method that facilitates registration of an event handler to a form field element.
   *
   * @param eventHandler - The event handler to memoize.
   * @param memoIndex - The memo index to use for the event handler.
   */
  private useEventHandlersMemo = (eventHandler: EventListener, memoIndex: string) => {
    return this.eventHandlersMemo[memoIndex] || (this.eventHandlersMemo[memoIndex] = eventHandler);
  };

  /**
   * Formats the memoIndex for the form field event handler.
   *
   * @param formFieldElement - The form field element to format the memo index for.
   * @param event - The event to format the memo index for.
   */
  private getFormFieldHandlerMemoIndex(
    formFieldElement: ElementWithOpId<FormFieldElement>,
    event: string,
  ) {
    return `${formFieldElement.opid}-${formFieldElement.id}-${event}-handler`;
  }

  /**
   * Form Field blur event handler. Updates the value identifying whether
   * the field is focused and sends a message to check if the inline menu itself
   * is currently focused.
   */
  private handleFormFieldBlurEvent = () => {
    void this.updateIsFieldCurrentlyFocused(false);
    void this.sendExtensionMessage("checkAutofillInlineMenuFocused");
  };

  private handleFormFieldKeyupEventAsListener: EventListener = (e) => {
    void this.handleFormFieldKeyupEvent(e as globalThis.KeyboardEvent);
  };

  /**
   * Form field keyup event handler. Facilitates the ability to remove the
   * autofill inline menu using the escape key, focusing the inline menu list using
   * the ArrowDown key, and ensuring that the inline menu is repositioned when
   * the form is submitted using the Enter key.
   *
   * @param event - The keyup event.
   */
  private handleFormFieldKeyupEvent = async (event: globalThis.KeyboardEvent) => {
    /**
     * Reject synthetic events (not originating from the user agent)
     */
    if (!EventSecurity.isEventTrusted(event)) {
      return;
    }

    const eventCode = event.code;
    if (eventCode === "Escape") {
      void this.sendExtensionMessage("closeAutofillInlineMenu", {
        forceCloseInlineMenu: true,
      });
      return;
    }

    if (eventCode === "Enter" && !(await this.isFieldCurrentlyFilling())) {
      void this.handleOverlayRepositionEvent();
      return;
    }

    if (eventCode === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();

      void this.focusInlineMenuList();
    }
  };

  /**
   * Triggers a focus of the inline menu list, if it is visible. If the list is not visible,
   * the inline menu will be opened and the list will be focused after a short delay. Ensures
   * that the inline menu list is focused when the user presses the down arrow key.
   */
  private async focusInlineMenuList() {
    if (this.mostRecentlyFocusedField && !(await this.isInlineMenuListVisible())) {
      if (isReadonlyOrDisabledFormFieldElement(this.mostRecentlyFocusedField)) {
        return;
      }
      this.clearFocusInlineMenuListTimeout();
      await this.updateMostRecentlyFocusedField(this.mostRecentlyFocusedField);
      await this.sendExtensionMessage("openAutofillInlineMenu", { isOpeningFullInlineMenu: true });
      this.focusInlineMenuListTimeout = globalThis.setTimeout(
        () => this.sendExtensionMessage("focusAutofillInlineMenuList"),
        125,
      );
      return;
    }

    void this.sendExtensionMessage("focusAutofillInlineMenuList");
  }

  /**
   * Sets up and memoizes the form field input event handler.
   *
   * @param formFieldElement - The form field element that triggered the input event.
   */
  private handleFormFieldInputEvent = (formFieldElement: ElementWithOpId<FormFieldElement>) => {
    const debouncedFormFieldInput = debounce(
      (event: Event) => this.triggerFormFieldInput(formFieldElement, event),
      100,
      true,
    );
    const memoIndex = this.getFormFieldHandlerMemoIndex(formFieldElement, EVENTS.INPUT);

    return this.useEventHandlersMemo(debouncedFormFieldInput, memoIndex);
  };

  /**
   * Triggers when the form field element receives an input event. This method will
   * store the modified form element data for use when the user attempts to add a new
   * vault item. It also acts to remove the inline menu list while the user is typing.
   *
   * @param formFieldElement - The form field element that triggered the input event.
   * @param event - The input event. The field value is only shared with the background for events
   * that originated from the user agent, so page script cannot drive the inline menu filter by
   * setting field values or dispatching synthetic events.
   */
  private async triggerFormFieldInput(
    formFieldElement: ElementWithOpId<FormFieldElement>,
    event: Event,
  ) {
    if (!elementIsFillableFormField(formFieldElement)) {
      return;
    }
    if (isReadonlyOrDisabledFormFieldElement(formFieldElement)) {
      return;
    }

    this.storeModifiedFormElement(formFieldElement);
    if (elementIsSelectElement(formFieldElement)) {
      return;
    }

    const isTrustedEvent = EventSecurity.isEventTrusted(event);
    const filterableFieldValue = isTrustedEvent
      ? this.getFilterableFieldValue(formFieldElement)
      : undefined;
    if (filterableFieldValue !== undefined) {
      await this.sendExtensionMessage("updateFocusedFieldValue", {
        focusedFieldValue: filterableFieldValue,
      });
    } else {
      await this.sendExtensionMessage("closeAutofillInlineMenu", {
        overlayElement: AutofillOverlayElement.List,
        forceCloseInlineMenu: true,
      });
    }

    if (!formFieldElement?.value) {
      await this.sendExtensionMessage("openAutofillInlineMenu");
    }
  }

  /**
   * Stores the modified form element data for use when the user attempts to add a new
   * vault item. This method will also store the most recently focused field, if it is
   * not already stored.
   *
   * @param formFieldElement
   * @private
   */
  private storeModifiedFormElement(formFieldElement: ElementWithOpId<FillableFormFieldElement>) {
    if (formFieldElement !== this.mostRecentlyFocusedField) {
      void this.updateMostRecentlyFocusedField(formFieldElement);
    }

    const autofillFieldData = this.formFieldElements.get(formFieldElement);
    if (!autofillFieldData) {
      return;
    }

    // With field scoring the qualifier follows from the role and was set with the menu.
    if (!autofillFieldData.fieldQualifier && !this.fieldScoring) {
      switch (autofillFieldData.inlineMenuFillType) {
        case CipherType.Login:
        case InlineMenuFillTypes.CurrentPasswordUpdate:
          this.qualifyUserFilledField(autofillFieldData, this.loginFieldQualifiers);
          break;
        case InlineMenuFillTypes.AccountCreationUsername:
        case InlineMenuFillTypes.PasswordGeneration:
          this.qualifyUserFilledField(autofillFieldData, this.accountCreationFieldQualifiers);
          break;
        case CipherType.Card:
          this.qualifyUserFilledField(autofillFieldData, this.cardFieldQualifiers);
          break;
        case CipherType.Identity:
          this.qualifyUserFilledField(autofillFieldData, this.identityFieldQualifiers);
          break;
      }
    }

    this.storeQualifiedUserFilledField(formFieldElement, autofillFieldData);
  }

  /**
   * Handles qualification of the user filled field based on the field qualifiers provided.
   *
   * @param autofillFieldData - Autofill field data captured from the form field element.
   * @param qualifiers - The field qualifiers to use when qualifying the user filled field.
   */
  private qualifyUserFilledField = (
    autofillFieldData: AutofillField,
    qualifiers: Record<string, CallableFunction>,
  ) => {
    for (const [fieldQualifier, fieldQualifierFunction] of Object.entries(qualifiers)) {
      if (fieldQualifierFunction(autofillFieldData)) {
        autofillFieldData.fieldQualifier = fieldQualifier as AutofillFieldQualifierType;
        return;
      }
    }
  };

  /**
   * Stores the qualified user filled filed to allow for referencing its value when adding a new vault item.
   *
   * @param formFieldElement - The form field element that triggered the input event.
   * @param autofillFieldData - Autofill field data captured from the form field element.
   */
  private storeQualifiedUserFilledField(
    formFieldElement: ElementWithOpId<FillableFormFieldElement>,
    autofillFieldData: AutofillField,
  ) {
    if (!autofillFieldData.fieldQualifier) {
      return;
    }

    const clonedNode = formFieldElement.cloneNode(true) as FillableFormFieldElement;
    // Identifier fields that double as the login username when saving a login.
    // Heuristic (identity) and targeting-rule (email/phone) qualifiers both flow
    // through here, so both namespaces are listed; targeting `username` already
    // stores directly under the username key below.
    const identityLoginFields: (AutofillFieldQualifierType | AutofillTargetingRuleType)[] = [
      AutofillFieldQualifier.identityUsername,
      AutofillFieldQualifier.identityEmail,
      AutofillFieldQualifier.identityPhone,
      AutofillTargetingRuleTypes.email,
      AutofillTargetingRuleTypes.phone,
    ];
    if (!this.userFilledFields) {
      return;
    }
    if (identityLoginFields.includes(autofillFieldData.fieldQualifier)) {
      this.userFilledFields[AutofillFieldQualifier.username] = clonedNode;
    }

    this.userFilledFields[autofillFieldData.fieldQualifier] = clonedNode;
  }

  /**
   * Sets up and memoizes the form field click event handler.
   *
   * @param formFieldElement - The form field element that triggered the click event.
   */
  private handleFormFieldClickEvent = (formFieldElement: ElementWithOpId<FormFieldElement>) => {
    return this.useEventHandlersMemo(
      () => this.triggerFormFieldClickedAction(formFieldElement),
      this.getFormFieldHandlerMemoIndex(formFieldElement, EVENTS.CLICK),
    );
  };

  /**
   * Triggers when the form field element receives a click event. This method will
   * trigger the focused action for the form field element if the inline menu is not visible.
   *
   * @param formFieldElement - The form field element that triggered the click event.
   */
  private async triggerFormFieldClickedAction(formFieldElement: ElementWithOpId<FormFieldElement>) {
    if (isReadonlyOrDisabledFormFieldElement(formFieldElement)) {
      return;
    }

    if ((await this.isInlineMenuButtonVisible()) || (await this.isInlineMenuListVisible())) {
      return;
    }

    await this.triggerFormFieldFocusedAction(formFieldElement);
  }

  /**
   * Sets up and memoizes the form field focus event handler.
   *
   * @param formFieldElement - The form field element that triggered the focus event.
   */
  private handleFormFieldFocusEvent = (formFieldElement: ElementWithOpId<FormFieldElement>) => {
    return this.useEventHandlersMemo(
      () => this.triggerFormFieldFocusedAction(formFieldElement),
      this.getFormFieldHandlerMemoIndex(formFieldElement, EVENTS.FOCUS),
    );
  };

  /**
   * Triggers when the form field element receives a focus event. This method will
   * update the most recently focused field and open the autofill inline menu if the
   * autofill process is not currently active.
   *
   * @param formFieldElement - The form field element that triggered the focus event.
   */
  private async triggerFormFieldFocusedAction(formFieldElement: ElementWithOpId<FormFieldElement>) {
    if (await this.isFieldCurrentlyFilling()) {
      return;
    }
    if (isReadonlyOrDisabledFormFieldElement(formFieldElement)) {
      return;
    }

    if (this.pageDetailsUpdateRequired) {
      await this.sendExtensionMessage("bgCollectPageDetails", {
        sender: "autofillOverlayContentService",
      });
      this.pageDetailsUpdateRequired = false;
    }

    if (elementIsSelectElement(formFieldElement)) {
      await this.sendExtensionMessage("closeAutofillInlineMenu", {
        forceCloseInlineMenu: true,
      });
      return;
    }

    await this.updateIsFieldCurrentlyFocused(true);
    await this.updateMostRecentlyFocusedField(formFieldElement);
    await this.sendExtensionMessage("openAutofillInlineMenu");
  }

  /**
   * Triggers an update in the background script focused status of the form field element.
   *
   * @param isFieldCurrentlyFocused - The focused status of the form field element.
   */
  private updateIsFieldCurrentlyFocused = async (isFieldCurrentlyFocused: boolean) => {
    await this.sendExtensionMessage("updateIsFieldCurrentlyFocused", { isFieldCurrentlyFocused });
  };

  /**
   * Updates the data used to position the inline menu elements in relation
   * to the most recently focused form field.
   *
   * @param formFieldElement - The form field element that triggered the focus event.
   */
  private async updateMostRecentlyFocusedField(
    formFieldElement: ElementWithOpId<FormFieldElement> | null,
  ) {
    if (
      !formFieldElement ||
      !elementIsFillableFormField(formFieldElement) ||
      elementIsSelectElement(formFieldElement)
    ) {
      return;
    }

    this.mostRecentlyFocusedField = formFieldElement;
    const { paddingRight, paddingLeft } = globalThis.getComputedStyle(formFieldElement);
    const { width, height, top, left } =
      await this.getMostRecentlyFocusedFieldRects(formFieldElement);
    const autofillFieldData = this.formFieldElements.get(formFieldElement);

    this.focusedFieldData = {
      focusedFieldStyles: { paddingRight, paddingLeft },
      focusedFieldRects: { width, height, top, left },
      inlineMenuFillType: autofillFieldData?.inlineMenuFillType,
      showPasskeys: !!autofillFieldData?.showPasskeys,
      accountCreationFieldType: autofillFieldData?.accountCreationFieldType,
      focusedFieldForm: autofillFieldData?.form ?? undefined,
      focusedFieldOpid: autofillFieldData?.opid,
      ...(this.fieldScoring && { fieldScoring: true }),
    };

    const allFields = this.formFieldElements;
    const allFieldsRect = [];

    for (const key of allFields.keys()) {
      const rect = await this.getMostRecentlyFocusedFieldRects(key);
      allFieldsRect.push({ ...allFields.get(key), rect }); // Add the combined result to the array
    }

    await this.sendExtensionMessage("updateFocusedFieldData", {
      focusedFieldData: this.focusedFieldData,
      allFieldsRect,
    });
  }

  /**
   * Gets the bounding client rects for the most recently focused field. This method will
   * attempt to use an intersection observer to get the most recently focused field's
   * bounding client rects. If the intersection observer is not supported, or the
   * intersection observer does not return a valid bounding client rect, the form
   * field element's bounding client rect will be used.
   *
   * @param formFieldElement - The form field element that triggered the focus event.
   */
  private async getMostRecentlyFocusedFieldRects(
    formFieldElement: ElementWithOpId<FormFieldElement>,
  ) {
    const focusedFieldRects =
      await this.getBoundingClientRectFromIntersectionObserver(formFieldElement);
    if (focusedFieldRects) {
      return focusedFieldRects;
    }

    return formFieldElement.getBoundingClientRect();
  }

  /**
   * Gets the bounds of the form field element from the IntersectionObserver API.
   *
   * @param formFieldElement - The form field element that triggered the focus event.
   */
  private async getBoundingClientRectFromIntersectionObserver(
    formFieldElement: ElementWithOpId<FormFieldElement>,
  ): Promise<DOMRectReadOnly | null> {
    if (!("IntersectionObserver" in globalThis) && !("IntersectionObserverEntry" in globalThis)) {
      return null;
    }

    return new Promise((resolve) => {
      const intersectionObserver = new IntersectionObserver(
        (entries) => {
          let fieldBoundingClientRects: DOMRectReadOnly | null =
            entries[0]?.boundingClientRect ?? null;
          if (
            fieldBoundingClientRects &&
            (!fieldBoundingClientRects.width || !fieldBoundingClientRects.height)
          ) {
            fieldBoundingClientRects = null;
          }

          intersectionObserver.disconnect();
          resolve(fieldBoundingClientRects);
        },
        {
          root: globalThis.document.body,
          rootMargin: "0px",
          threshold: 0.9999, // Safari doesn't seem to function properly with a threshold of 1
        },
      );
      intersectionObserver.observe(formFieldElement);
    });
  }

  /**
   * Identifies if the field should have the autofill inline menu setup on it. Currently, this is mainly
   * determined by whether the field correlates with a login cipher. This method will need to be
   * updated in the future to support other types of forms.
   *
   * @param autofillFieldData - Autofill field data captured from the form field element.
   * @param pageDetails - The collected page details from the tab.
   */
  private isIgnoredField(
    autofillFieldData: AutofillField,
    pageDetails: AutofillPageDetails,
  ): boolean {
    /**
     * This check comes first because a targeting rule is an
     * authoritative override for subsequent checks
     */
    if (autofillFieldData.targeted) {
      this.setTargetedFieldFillType(autofillFieldData);
      return false;
    }

    // SSH key fields must be checked before the ignored-types early return, since the SSH
    // public key field is a textarea (which is otherwise an ignored inline menu field type).
    if (
      this.showInlineMenuSshKeys &&
      this.inlineMenuFieldQualificationService.isFieldForSshKeyForm(autofillFieldData, pageDetails)
    ) {
      autofillFieldData.inlineMenuFillType = CipherType.SshKey;
      return false;
    }

    if (autofillFieldData.type != null && this.ignoredFieldTypes.has(autofillFieldData.type)) {
      return true;
    }

    if (this.fieldScoring) {
      return !this.setClassifiedOffer(autofillFieldData, pageDetails);
    }

    if (
      this.inlineMenuFieldQualificationService.isFieldForLoginForm(autofillFieldData, pageDetails)
    ) {
      void this.setQualifiedLoginFillType(autofillFieldData);
      return false;
    }

    if (
      this.showInlineMenuCards &&
      this.inlineMenuFieldQualificationService.isFieldForCreditCardForm(
        autofillFieldData,
        pageDetails,
      )
    ) {
      autofillFieldData.inlineMenuFillType = CipherType.Card;
      return false;
    }

    if (
      this.inlineMenuFieldQualificationService.isFieldForAccountCreationForm(
        autofillFieldData,
        pageDetails,
      )
    ) {
      this.setQualifiedAccountCreationFillType(autofillFieldData);
      return false;
    }

    if (
      this.showInlineMenuIdentities &&
      this.inlineMenuFieldQualificationService.isFieldForIdentityForm(
        autofillFieldData,
        pageDetails,
      )
    ) {
      autofillFieldData.inlineMenuFillType = CipherType.Identity;
      return false;
    }

    return true;
  }

  /**
   * Sets what the inline menu offers on a field according to its classification. Returns `false` if
   * the field gets no menu, either because it wants nothing or because the user has turned off what
   * it wants. Nothing else is offered in its place.
   *
   * @param autofillFieldData - Autofill field data captured from the form field element.
   * @param pageDetails - The collected page details from the tab.
   */
  private setClassifiedOffer(
    autofillFieldData: AutofillField,
    pageDetails: AutofillPageDetails,
  ): boolean {
    // The collector reuses this object, so an answer from an earlier collection may still be on it.
    autofillFieldData.inlineMenuFillType = undefined;
    autofillFieldData.accountCreationFieldType = undefined;
    autofillFieldData.fieldQualifier = undefined;
    autofillFieldData.showPasskeys = false;

    const fieldOffer = menuOffersFor(pageDetails).get(autofillFieldData);
    if (!fieldOffer) {
      return false;
    }

    switch (fieldOffer.offer) {
      case MenuOffers.Card:
        if (!this.showInlineMenuCards) {
          return false;
        }
        autofillFieldData.inlineMenuFillType = CipherType.Card;
        break;
      case MenuOffers.Identity:
        if (!this.showInlineMenuIdentities) {
          return false;
        }
        autofillFieldData.inlineMenuFillType = CipherType.Identity;
        break;
      case MenuOffers.VerificationCode:
        if (!this.verificationCodesAllowed) {
          return false;
        }
        autofillFieldData.inlineMenuFillType = CipherType.Login;
        autofillFieldData.accountCreationFieldType = InlineMenuAccountCreationFieldType.Totp;
        break;
      case MenuOffers.CurrentPasswordUpdate:
        autofillFieldData.inlineMenuFillType = InlineMenuFillTypes.CurrentPasswordUpdate;
        break;
      case MenuOffers.PasswordGeneration:
        autofillFieldData.inlineMenuFillType = InlineMenuFillTypes.PasswordGeneration;
        autofillFieldData.accountCreationFieldType = InlineMenuAccountCreationFieldType.Password;
        break;
      case MenuOffers.AccountCreationUsername:
        autofillFieldData.inlineMenuFillType = InlineMenuFillTypes.AccountCreationUsername;
        // Identities are listed only for a field with this type.
        if (this.showInlineMenuIdentities) {
          autofillFieldData.accountCreationFieldType =
            fieldOffer.offerRole === AutofillTargetingRuleTypes.email
              ? InlineMenuAccountCreationFieldType.Email
              : InlineMenuAccountCreationFieldType.Text;
        }
        break;
      case MenuOffers.Login:
        autofillFieldData.inlineMenuFillType = CipherType.Login;
        autofillFieldData.showPasskeys = !!autofillFieldData.autoCompleteType?.includes("webauthn");
        break;
    }

    autofillFieldData.fieldQualifier = qualifierForRole[fieldOffer.typedRole];
    return true;
  }

  /**
   * Maps a targeted field's qualifier to the correct inline menu fill type,
   * bypassing heuristic qualification.
   */
  private setTargetedFieldFillType(autofillFieldData: AutofillField): void {
    // Targeted fields use AutofillTargetingRuleType values in fieldQualifier,
    // which are distinct from the heuristic AutofillFieldQualifierType values.
    const qualifier = autofillFieldData.fieldQualifier as AutofillTargetingRuleType;

    // A oneTimeCode field needs the TOTP sub-type marker so the inline menu
    // activates its TOTP flow, in addition to the cipher-type routing below.
    if (qualifier === AutofillTargetingRuleTypes.oneTimeCode) {
      autofillFieldData.accountCreationFieldType = InlineMenuAccountCreationFieldType.Totp;
    }

    if (qualifier === AutofillTargetingRuleTypes.newPassword) {
      autofillFieldData.inlineMenuFillType = InlineMenuFillTypes.PasswordGeneration;
      return;
    }

    // The form category is authoritative for single-cipher-type forms, so it
    // takes precedence over inferring the cipher type from the individual field
    // qualifier. This is what routes an account-login form's email/phone field
    // to Login rather than Identity. Categories needing qualifier-level fill
    // sub-types fall through to the qualifier checks below.
    const categoryFillType =
      autofillFieldData.formCategory != null
        ? targetedFormCategoryFillTypes[autofillFieldData.formCategory]
        : undefined;

    if (categoryFillType != null) {
      autofillFieldData.inlineMenuFillType = categoryFillType;
      return;
    }

    if (loginQualifiers.includes(qualifier)) {
      autofillFieldData.inlineMenuFillType = CipherType.Login;
      return;
    }

    if (cardQualifiers.includes(qualifier)) {
      autofillFieldData.inlineMenuFillType = CipherType.Card;
      return;
    }

    if (identityQualifiers.includes(qualifier)) {
      autofillFieldData.inlineMenuFillType = CipherType.Identity;
      return;
    }

    // Fallback: default to Login to avoid inline menu re-render churn that
    // occurs when `inlineMenuFillType` is left undefined.
    autofillFieldData.inlineMenuFillType = CipherType.Login;
  }

  /**
   * Sets the autofill field data that indicates this field is part of a login form
   *
   * @param autofillFieldData - Autofill field data captured from the form field element.
   */
  private async setQualifiedLoginFillType(autofillFieldData: AutofillField) {
    // Check if this is a current password field in a password change form
    if (this.inlineMenuFieldQualificationService.isUpdateCurrentPasswordField(autofillFieldData)) {
      autofillFieldData.inlineMenuFillType = InlineMenuFillTypes.CurrentPasswordUpdate;
      return;
    }

    autofillFieldData.inlineMenuFillType = CipherType.Login;
    autofillFieldData.showPasskeys = (
      autofillFieldData.autoCompleteType || ([] as string[])
    ).includes("webauthn");

    if (
      this.inlineMenuFieldQualificationService.hasCurrentPasswordAutocomplete(autofillFieldData)
    ) {
      return;
    }

    this.qualifyAccountCreationFieldType(autofillFieldData);
  }

  /**
   * Sets the autofill field data that indicates this field is part of an account creation or update form.
   *
   * @param autofillFieldData - Autofill field data captured from the form field element.
   */
  private setQualifiedAccountCreationFillType(autofillFieldData: AutofillField) {
    if (this.inlineMenuFieldQualificationService.isNewPasswordField(autofillFieldData)) {
      autofillFieldData.inlineMenuFillType = InlineMenuFillTypes.PasswordGeneration;
      this.qualifyAccountCreationFieldType(autofillFieldData);
      return;
    }

    if (this.inlineMenuFieldQualificationService.isUpdateCurrentPasswordField(autofillFieldData)) {
      autofillFieldData.inlineMenuFillType = InlineMenuFillTypes.CurrentPasswordUpdate;
      return;
    }

    if (this.inlineMenuFieldQualificationService.isUsernameField(autofillFieldData)) {
      autofillFieldData.inlineMenuFillType = InlineMenuFillTypes.AccountCreationUsername;
      this.qualifyAccountCreationFieldType(autofillFieldData);
    }
  }

  /**
   * Sets the account creation field type for the autofill field data based on the field's attributes.
   *
   * @param autofillFieldData - Autofill field data captured from the form field element.
   */
  private qualifyAccountCreationFieldType(autofillFieldData: AutofillField) {
    if (this.inlineMenuFieldQualificationService.isTotpField(autofillFieldData)) {
      autofillFieldData.accountCreationFieldType = InlineMenuAccountCreationFieldType.Totp;
      return;
    }

    if (!this.inlineMenuFieldQualificationService.isUsernameField(autofillFieldData)) {
      autofillFieldData.accountCreationFieldType = InlineMenuAccountCreationFieldType.Password;
      return;
    }

    if (!this.showInlineMenuIdentities) {
      return;
    }

    if (this.inlineMenuFieldQualificationService.isEmailField(autofillFieldData)) {
      autofillFieldData.accountCreationFieldType = InlineMenuAccountCreationFieldType.Email;
      return;
    }

    autofillFieldData.accountCreationFieldType = InlineMenuAccountCreationFieldType.Text;
  }

  /**
   * Validates whether a field is considered to be "hidden" based on the field's attributes.
   * If the field is hidden, a fallback listener will be set up to ensure that the
   * field will have the inline menu set up on it when it becomes visible.
   *
   * @param formFieldElement - The form field element that triggered the focus event.
   * @param autofillFieldData - Autofill field data captured from the form field element.
   */
  private isHiddenField(
    formFieldElement: ElementWithOpId<FormFieldElement>,
    autofillFieldData: AutofillField,
  ): boolean {
    if (!autofillFieldData.readonly && !autofillFieldData.disabled && autofillFieldData.viewable) {
      this.removeHiddenFieldFallbackListener(formFieldElement);
      return false;
    }

    this.setupHiddenFieldFallbackListener(formFieldElement, autofillFieldData);
    return true;
  }

  /**
   * Sets up a fallback listener that will facilitate setting up the
   * inline menu on the field when it becomes visible and focused.
   *
   * @param formFieldElement - The form field element that triggered the focus event.
   * @param autofillFieldData - Autofill field data captured from the form field element.
   */
  private setupHiddenFieldFallbackListener(
    formFieldElement: ElementWithOpId<FormFieldElement>,
    autofillFieldData: AutofillField,
  ) {
    this.hiddenFormFieldElements.set(formFieldElement, autofillFieldData);
    formFieldElement.addEventListener(EVENTS.FOCUS, this.handleHiddenFieldFocusEventAsListener);
    formFieldElement.addEventListener(EVENTS.INPUT, this.handleHiddenFieldInputEventAsListener);
  }

  /**
   * Removes the fallback listener that facilitates setting up the inline
   *  menu on the field when it becomes visible and focused.
   *
   * @param formFieldElement - The form field element that triggered the focus event.
   */
  private removeHiddenFieldFallbackListener(formFieldElement: ElementWithOpId<FormFieldElement>) {
    formFieldElement.removeEventListener(EVENTS.FOCUS, this.handleHiddenFieldFocusEventAsListener);
    formFieldElement.removeEventListener(EVENTS.INPUT, this.handleHiddenFieldInputEventAsListener);
    this.hiddenFormFieldElements.delete(formFieldElement);
  }

  private handleHiddenFieldFocusEventAsListener: EventListener = (e) =>
    this.handleHiddenFieldFocusEvent(e as globalThis.FocusEvent);

  /**
   * Handles the focus event on a hidden field. When
   * triggered, the inline menu is set up on the field.
   *
   * @param event - The focus event.
   */
  private handleHiddenFieldFocusEvent = (event: globalThis.FocusEvent) => {
    const formFieldElement = event.target as ElementWithOpId<FormFieldElement>;
    if (!(formFieldElement instanceof Element)) {
      return;
    }
    this.handleHiddenElementFallbackEvent(formFieldElement);
  };

  private handleHiddenFieldInputEventAsListener: EventListener = (e) => {
    void this.handleHiddenFieldInputEvent(e as globalThis.InputEvent);
  };

  /**
   * Handles an input event on a hidden field. When triggered, the inline menu is set up on the
   * field. We also capture the input value for the field to facilitate presentation of the value
   * for the field in the notification bar.
   *
   * @param event - The input event.
   */
  private handleHiddenFieldInputEvent = async (event: globalThis.InputEvent) => {
    const formFieldElement = event.target as ElementWithOpId<FormFieldElement>;
    if (!(formFieldElement instanceof Element)) {
      return;
    }
    this.handleHiddenElementFallbackEvent(formFieldElement);
    await this.triggerFormFieldInput(formFieldElement, event);
  };

  /**
   * Handles updating the hidden element when a fallback event is triggered.
   *
   * @param formFieldElement - The form field element that triggered the focus event.
   */
  private handleHiddenElementFallbackEvent = (
    formFieldElement: ElementWithOpId<FormFieldElement>,
  ) => {
    const autofillFieldData = this.hiddenFormFieldElements.get(formFieldElement);
    if (autofillFieldData) {
      autofillFieldData.readonly =
        Boolean((formFieldElement as HTMLInputElement | HTMLTextAreaElement).readOnly) ||
        getAttributeBoolean(formFieldElement, "aria-readonly", true);
      autofillFieldData.disabled = getAttributeBoolean(formFieldElement, "disabled");
      autofillFieldData.viewable = true;

      void this.setupOverlayListenersOnQualifiedField(formFieldElement, autofillFieldData).then(
        () => this.updateOffersBeside([autofillFieldData]),
      );
    }

    this.removeHiddenFieldFallbackListener(formFieldElement);
  };

  /**
   * Sets up the inline menu on a qualified form field element.
   *
   * @param formFieldElement - The form field element to set up the inline menu on.
   * @param autofillFieldData - Autofill field data captured from the form field element.
   */
  private async setupOverlayListenersOnQualifiedField(
    formFieldElement: ElementWithOpId<FormFieldElement>,
    autofillFieldData: AutofillField,
  ) {
    this.formFieldElements.set(formFieldElement, autofillFieldData);

    if (elementIsFillableFormField(formFieldElement) && !!formFieldElement.value) {
      this.storeModifiedFormElement(formFieldElement);
    }

    this.setupFormFieldElementEventListeners(formFieldElement);
    await this.setupFormSubmissionEventListeners(formFieldElement, autofillFieldData);

    if (this.isFocused(formFieldElement)) {
      await this.triggerFormFieldFocusedAction(formFieldElement);
    }
  }

  /**
   * Finds out whether this frame chooses its menus by field scoring. Asked once per frame, so that
   * an open page keeps its behavior until it is loaded again.
   */
  private loadFieldScoring(): Promise<void> {
    this.fieldScoringRequest ??= this.requestFieldScoring();
    return this.fieldScoringRequest;
  }

  /**
   * Queries the background script for the field scoring flag, and if it is on, for the user's
   * entitlement to verification codes. No answer counts as no.
   */
  private async requestFieldScoring() {
    this.fieldScoring = await this.isAnsweredWithTrue("getInlineMenuFieldScoringFlag");
    if (this.fieldScoring) {
      this.verificationCodesAllowed = await this.isAnsweredWithTrue("getUserPremiumStatus");
    }
  }

  private async isAnsweredWithTrue(command: string): Promise<boolean> {
    try {
      return (await this.sendExtensionMessage(command))?.result === true;
    } catch {
      return false;
    }
  }

  /**
   * Queries the background script for the autofill inline menu's Cards visibility setting.
   * If the setting is not found, a default value of true will be used
   * @private
   */
  private async getInlineMenuCardsVisibility() {
    const inlineMenuCardsVisibility = await this.sendExtensionMessage(
      "getInlineMenuCardsVisibility",
    );
    this.showInlineMenuCards = inlineMenuCardsVisibility ?? true;
  }

  /**
   * Queries the background script for the setting that filters the inline menu
   * ciphers by the value entered in the focused field. Defaults to false.
   * @private
   */
  private async getFilterInlineMenuSettingValue() {
    this.inlineMenuFilteringIsEnabled =
      (await this.sendExtensionMessage("getFilterInlineMenuSettingValue")) === true;
  }

  /**
   * Gets the value of a username/email field that is filled by login ciphers. Returns
   * undefined unless inline menu filtering is enabled, so the value is not shared otherwise.
   * Callers must only use this in response to a trusted user event.
   *
   * @param formFieldElement - The form field element to get the value of.
   */
  private getFilterableFieldValue(
    formFieldElement: ElementWithOpId<FormFieldElement>,
  ): string | undefined {
    const autofillFieldData = this.formFieldElements.get(formFieldElement);
    if (
      !this.inlineMenuFilteringIsEnabled ||
      !elementIsFillableFormField(formFieldElement) ||
      autofillFieldData?.inlineMenuFillType !== CipherType.Login ||
      !this.inlineMenuFieldQualificationService.isUsernameField(autofillFieldData)
    ) {
      return undefined;
    }

    return formFieldElement.value;
  }

  /**
   * Queries the background script for the autofill inline menu's Identities visibility setting.
   * If the setting is not found, a default value of true will be used
   * @private
   */
  private async getInlineMenuIdentitiesVisibility() {
    const inlineMenuIdentitiesVisibility = await this.sendExtensionMessage(
      "getInlineMenuIdentitiesVisibility",
    );
    this.showInlineMenuIdentities = inlineMenuIdentitiesVisibility ?? true;
  }

  /**
   * Queries the background script for the autofill inline menu's SSH keys visibility setting.
   * If the setting is not found, a default value of true will be used
   * @private
   */
  private async getInlineMenuSshKeysVisibility() {
    const inlineMenuSshKeysVisibility = await this.sendExtensionMessage(
      "getInlineMenuSshKeysVisibility",
    );
    this.showInlineMenuSshKeys = inlineMenuSshKeysVisibility ?? true;
  }

  /**
   * Indicates whether the most recently focused field has a value.
   */
  private mostRecentlyFocusedFieldHasValue() {
    return Boolean((this.mostRecentlyFocusedField as FillableFormFieldElement)?.value);
  }

  /**
   * Checks if a field is currently filling within an frame in the tab.
   */
  private async isFieldCurrentlyFilling() {
    return (await this.sendExtensionMessage("checkIsFieldCurrentlyFilling")) === true;
  }

  /**
   * Checks if the inline menu button is visible at the top frame.
   */
  private async isInlineMenuButtonVisible() {
    return (await this.sendExtensionMessage("checkIsAutofillInlineMenuButtonVisible")) === true;
  }

  /**
   * Checks if the inline menu list if visible at the top frame.
   */
  private async isInlineMenuListVisible() {
    return (await this.sendExtensionMessage("checkIsAutofillInlineMenuListVisible")) === true;
  }

  /**
   * Checks if the field is currently focused within the top frame.
   */
  private async isFieldCurrentlyFocused() {
    return (await this.sendExtensionMessage("checkIsFieldCurrentlyFocused")) === true;
  }

  /**
   * Gets the root node of the passed element and returns the active element within that root node.
   *
   * @param element - The element to get the root node active element for.
   */
  private getRootNodeActiveElement(element: Element): Element | null {
    if (!element) {
      return null;
    }

    const documentRoot = element.getRootNode() as ShadowRoot | Document;
    return documentRoot?.activeElement;
  }

  /**
   * Queries all iframe elements within the document and returns the
   * sub frame offsets for each iframe element.
   *
   * @param message - The message object from the extension.
   */
  private async getSubFrameOffsets(
    message: AutofillExtensionMessage,
  ): Promise<SubFrameOffsetData | null> {
    const { subFrameUrl } = message;

    const subFrameUrlVariations = subFrameUrl && getSubFrameUrlVariations(subFrameUrl);
    if (!subFrameUrlVariations) {
      return null;
    }

    let iframeElement: HTMLIFrameElement | null = null;
    const iframeElements = globalThis.document.getElementsByTagName("iframe");

    for (let iframeIndex = 0; iframeIndex < iframeElements.length; iframeIndex++) {
      const iframe = iframeElements[iframeIndex];
      if (!subFrameUrlVariations.has(iframe.src)) {
        continue;
      }

      if (iframeElement) {
        return null;
      }

      iframeElement = iframe;
    }

    if (!iframeElement) {
      return null;
    }

    return this.calculateSubFrameOffsets(iframeElement, subFrameUrl);
  }

  /**
   * Posts a message to the parent frame to calculate the sub frame offset of the current frame.
   *
   * @param message - The message object from the extension.
   */
  private getSubFrameOffsetsFromWindowMessage(message: any) {
    // `postMessage` accepts `any` message, which disables typechecking, so typecheck it early
    const subFrameData: SubFrameOffsetWindowMessageData = {
      frameId: message.subFrameId,
      left: 0,
      top: 0,
      parentFrameIds: [0],
      subFrameDepth: 0,
    };

    globalThis.parent.postMessage(
      {
        command: "calculateSubFramePositioning",
        subFrameData,
      },
      "*",
    );
  }

  /**
   * Calculates the bounding rect for the queried frame and returns the
   * offset data for the sub frame.
   *
   * @param iframeElement - The iframe element to calculate the sub frame offsets for.
   * @param subFrameUrl - The URL of the sub frame.
   * @param frameId - The frame ID of the sub frame.
   */
  private calculateSubFrameOffsets(
    iframeElement: HTMLIFrameElement,
    subFrameUrl?: string,
    frameId?: number,
  ): SubFrameOffsetData {
    const iframeRect = iframeElement.getBoundingClientRect();
    const iframeRectHasSize = iframeRect.width > 0 && iframeRect.height > 0;
    const iframeStyles = globalThis.getComputedStyle(iframeElement);
    const paddingLeft = parseInt(iframeStyles.getPropertyValue("padding-left")) || 0;
    const paddingTop = parseInt(iframeStyles.getPropertyValue("padding-top")) || 0;
    const borderWidthLeft = parseInt(iframeStyles.getPropertyValue("border-left-width")) || 0;
    const borderWidthTop = parseInt(iframeStyles.getPropertyValue("border-top-width")) || 0;

    if (!iframeRect || !iframeRectHasSize || !iframeElement.isConnected) {
      return null;
    }

    return {
      url: subFrameUrl,
      frameId,
      top: iframeRect.top + paddingTop + borderWidthTop,
      left: iframeRect.left + paddingLeft + borderWidthLeft,
    };
  }

  /**
   * Calculates the sub frame positioning for the current frame
   * through all parent frames until the top frame is reached.
   *
   * @param event - The message event.
   */
  private calculateSubFramePositioning = async (event: MessageEvent<unknown>) => {
    if (!isSubFramePositioningMessageData(event.data)) {
      return;
    }
    const { subFrameData } = event.data;

    subFrameData.subFrameDepth++;
    if (subFrameData.subFrameDepth >= MAX_SUB_FRAME_DEPTH) {
      void this.sendExtensionMessage("destroyAutofillInlineMenuListeners", { subFrameData });
      return;
    }

    let subFrameOffsets: SubFrameOffsetData;
    const iframes = globalThis.document.querySelectorAll("iframe");
    for (let i = 0; i < iframes.length; i++) {
      if (iframes[i].contentWindow === event.source) {
        const iframeElement = iframes[i];
        subFrameOffsets = this.calculateSubFrameOffsets(
          iframeElement,
          undefined,
          subFrameData.frameId,
        );

        if (!subFrameOffsets) {
          return;
        }

        subFrameData.top += subFrameOffsets.top;
        subFrameData.left += subFrameOffsets.left;

        const parentFrameId = await this.sendExtensionMessage("getCurrentTabFrameId");
        if (typeof parentFrameId !== "undefined") {
          subFrameData.parentFrameIds?.push(parentFrameId);
        }

        break;
      }
    }

    if (globalThis.window.self !== globalThis.window.top) {
      globalThis.parent.postMessage({ command: "calculateSubFramePositioning", subFrameData }, "*");
      return;
    }

    void this.sendExtensionMessage("updateSubFrameData", { subFrameData });
  };

  /**
   * Sets up global event listeners and the mutation
   * observer to facilitate required changes to the
   * overlay elements.
   */
  private setupGlobalEventListeners = () => {
    globalThis.addEventListener(EVENTS.MESSAGE, this.handleWindowMessageEvent);
    globalThis.document.addEventListener(EVENTS.VISIBILITYCHANGE, this.handleVisibilityChangeEvent);
    globalThis.addEventListener(EVENTS.FOCUSOUT, this.handleWindowFocusOutEvent);
    this.setOverlayRepositionEventListeners();
  };

  /**
   * Handles window messages that are sent to the current frame. Will trigger a
   * calculation of the sub frame offsets through the parent frame.
   *
   * @param event - The message event.
   */
  private handleWindowMessageEvent = (event: MessageEvent) => {
    if (event.data?.command === "calculateSubFramePositioning") {
      void this.calculateSubFramePositioning(event);
    }
  };

  /**
   * Handles the window focus out event, triggering a focus check on the
   * inline menu if the document has focus and a closure of the inline
   * menu if it does not have focus.
   */
  private handleWindowFocusOutEvent = () => {
    if (document.hasFocus()) {
      this.handleFormFieldBlurEvent();
      return;
    }

    void this.sendExtensionMessage("closeAutofillInlineMenu", {
      forceCloseInlineMenu: true,
    });
  };

  /**
   * Handles the visibility change event. This method will remove the
   * autofill overlay if the document is not visible.
   */
  private handleVisibilityChangeEvent = () => {
    if (globalThis.document.visibilityState === "hidden") {
      void this.sendExtensionMessage("closeAutofillInlineMenu", {
        forceCloseInlineMenu: true,
      });
    }

    if (this.mostRecentlyFocusedField) {
      this.unsetMostRecentlyFocusedField();
    }
  };

  /**
   * Sets up event listeners that facilitate repositioning
   * the overlay elements on scroll or resize.
   */
  private setOverlayRepositionEventListeners() {
    let currentScrollY = globalThis.scrollY;
    let currentScrollX = globalThis.scrollX;
    let mostRecentTargetScrollY = 0;
    const repositionHandler = this.useEventHandlersMemo(
      throttle(this.handleOverlayRepositionEvent, 250),
      AUTOFILL_OVERLAY_HANDLE_REPOSITION,
    );

    const eventTargetContainsFocusedField = (eventTarget: Element) => {
      if (typeof eventTarget.contains !== "function") {
        return false;
      }

      const targetScrollY = eventTarget.scrollTop;
      if (targetScrollY === mostRecentTargetScrollY) {
        return false;
      }

      if (
        eventTarget === this.mostRecentlyFocusedField ||
        eventTarget.contains(this.mostRecentlyFocusedField)
      ) {
        mostRecentTargetScrollY = targetScrollY;
        return true;
      }

      return false;
    };
    const onScroll = (...args: unknown[]) => {
      const event = args[0];
      const scrollY = globalThis.scrollY;
      const scrollX = globalThis.scrollX;
      if (
        currentScrollY !== scrollY ||
        currentScrollX !== scrollX ||
        (event instanceof Event &&
          event.target instanceof Element &&
          eventTargetContainsFocusedField(event.target))
      ) {
        repositionHandler(event as Event);
      }
      currentScrollY = scrollY;
      currentScrollX = scrollX;
    };
    const scrollHandler = this.useEventHandlersMemo(
      throttle(onScroll, 50) as EventListener,
      AUTOFILL_OVERLAY_HANDLE_SCROLL,
    );

    globalThis.addEventListener(EVENTS.SCROLL, scrollHandler, {
      capture: true,
      passive: true,
    });
    globalThis.addEventListener(EVENTS.RESIZE, repositionHandler);
  }

  /**
   * Removes the listeners that facilitate repositioning
   * the overlay elements on scroll or resize.
   */
  private removeOverlayRepositionEventListeners() {
    globalThis.removeEventListener(
      EVENTS.SCROLL,
      this.eventHandlersMemo[AUTOFILL_OVERLAY_HANDLE_SCROLL],
      {
        capture: true,
      },
    );
    globalThis.removeEventListener(
      EVENTS.RESIZE,
      this.eventHandlersMemo[AUTOFILL_OVERLAY_HANDLE_REPOSITION],
    );

    delete this.eventHandlersMemo[AUTOFILL_OVERLAY_HANDLE_SCROLL];
    delete this.eventHandlersMemo[AUTOFILL_OVERLAY_HANDLE_REPOSITION];
  }

  /**
   * Handles the resize or scroll events that enact
   * repositioning of existing overlay elements.
   */
  private handleOverlayRepositionEvent = async () => {
    await this.sendExtensionMessage("triggerAutofillOverlayReposition");
  };

  /**
   * Sets up listeners that facilitate a rebuild of the sub frame offsets
   * when a user interacts or focuses an element within the frame.
   */
  private setupRebuildSubFrameOffsetsListeners = () => {
    if (globalThis.window.top === globalThis.window || this.formFieldElements.size < 1) {
      return;
    }
    this.removeSubFrameFocusOutListeners();

    globalThis.addEventListener(EVENTS.FOCUS, this.handleSubFrameFocusInEvent);
    globalThis.document.body.addEventListener(EVENTS.MOUSEENTER, this.handleSubFrameFocusInEvent);
  };

  /**
   * Removes the listeners that facilitate a rebuild of the sub frame offsets.
   */
  private removeRebuildSubFrameOffsetsListeners = () => {
    globalThis.removeEventListener(EVENTS.FOCUS, this.handleSubFrameFocusInEvent);
    globalThis.document.body.removeEventListener(
      EVENTS.MOUSEENTER,
      this.handleSubFrameFocusInEvent,
    );
  };

  /**
   * Re-establishes listeners that handle the sub frame offsets rebuild of the frame
   * based on user interaction with the sub frame.
   */
  private setupSubFrameFocusOutListeners = () => {
    globalThis.addEventListener(EVENTS.BLUR, this.setupRebuildSubFrameOffsetsListeners);
    globalThis.document.body.addEventListener(
      EVENTS.MOUSELEAVE,
      this.setupRebuildSubFrameOffsetsListeners,
    );
  };

  /**
   * Removes the listeners that trigger when a user focuses away from the sub frame.
   */
  private removeSubFrameFocusOutListeners = () => {
    globalThis.removeEventListener(EVENTS.BLUR, this.setupRebuildSubFrameOffsetsListeners);
    globalThis.document.body.removeEventListener(
      EVENTS.MOUSELEAVE,
      this.setupRebuildSubFrameOffsetsListeners,
    );
  };

  /**
   * Sends a message to the background script to trigger a rebuild of the sub frame
   * offsets. Will deregister the listeners to ensure that other focus and mouse
   * events do not unnecessarily re-trigger a sub frame rebuild.
   */
  private handleSubFrameFocusInEvent = () => {
    void this.sendExtensionMessage("triggerSubFrameFocusInRebuild");

    this.removeRebuildSubFrameOffsetsListeners();
    this.setupSubFrameFocusOutListeners();
  };

  /**
   * Triggers an update in the most recently focused field's data and returns
   * whether the field is within the viewport bounds. If not within the bounds
   * of the viewport, the inline menu will be closed.
   */
  private async checkIsMostRecentlyFocusedFieldWithinViewport() {
    await this.updateMostRecentlyFocusedField(this.mostRecentlyFocusedField);

    const focusedFieldRectsTop = this.focusedFieldData?.focusedFieldRects?.top;
    const focusedFieldRectsHeight = this.focusedFieldData?.focusedFieldRects?.height;
    if (focusedFieldRectsTop == null || focusedFieldRectsHeight == null) {
      return false;
    }
    const focusedFieldRectsBottom = focusedFieldRectsTop + focusedFieldRectsHeight;
    const viewportHeight = globalThis.innerHeight + globalThis.scrollY;
    return (
      !globalThis.isNaN(focusedFieldRectsTop) &&
      focusedFieldRectsTop >= 0 &&
      focusedFieldRectsTop < viewportHeight &&
      focusedFieldRectsBottom <= viewportHeight
    );
  }

  /**
   * Clears the timeout that triggers a debounced focus of the inline menu list.
   */
  private clearFocusInlineMenuListTimeout() {
    if (this.focusInlineMenuListTimeout) {
      globalThis.clearTimeout(this.focusInlineMenuListTimeout);
    }
  }

  /**
   * Clears the timeout that triggers the closing of the inline menu on a focus redirection.
   */
  private clearCloseInlineMenuOnRedirectTimeout() {
    if (this.closeInlineMenuOnRedirectTimeout) {
      globalThis.clearTimeout(this.closeInlineMenuOnRedirectTimeout);
    }
  }

  /**
   * Stops monitoring (detaching listeners, clearing caches) and releases
   * the userFilledFields reference for terminal disposal.
   */
  destroy() {
    this.stopMonitoring();
    this.userFilledFields = null;
  }
}
