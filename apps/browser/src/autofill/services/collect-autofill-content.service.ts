import { AUTOFILL_ATTRIBUTES } from "@bitwarden/common/autofill/constants";
import {
  AutofillTargetingRuleType,
  FormContent,
  FormPurposeCategory,
} from "@bitwarden/common/autofill/types";

import AutofillField from "../models/autofill-field";
import AutofillForm from "../models/autofill-form";
import AutofillPageDetails from "../models/autofill-page-details";
import { ElementWithOpId, FillableFormFieldElement, FormFieldElement } from "../types";
import {
  elementIsDescriptionDetailsElement,
  elementIsDescriptionTermElement,
  elementIsFillableFormField,
  elementIsFormElement,
  elementIsInputElement,
  elementIsLabelElement,
  elementIsSelectElement,
  elementIsSpanElement,
  nodeIsElement,
  elementIsTextAreaElement,
  sendExtensionMessage,
  getAttributeBoolean,
  getPropertyOrAttribute,
  requestIdleCallbackPolyfill,
  cancelIdleCallbackPolyfill,
  debounce,
} from "../utils";

import { AutofillOverlayContentService } from "./abstractions/autofill-overlay-content.service";
import {
  AutofillFieldElements,
  AutofillFormElements,
  CollectAutofillContentService as CollectAutofillContentServiceInterface,
  UpdateAutofillDataAttributeParams,
} from "./abstractions/collect-autofill-content.service";
import { DomElementVisibilityService } from "./abstractions/dom-element-visibility.service";
import { DomQueryService } from "./abstractions/dom-query.service";
import {
  InScopeFormsDetection,
  QualificationResult,
  RuleQualificationService,
} from "./abstractions/rule-qualification.service";
import { AutoFillConstants } from "./autofill-constants";
import { ShadowHostHydrationTracker } from "./shadow-host-hydration-tracker";

type ResolveFieldTarget = {
  // Each alternative is either a single selector or a multi-input group of
  // selectors (e.g. a one-time code split across inputs). Matches the canonical
  // FormFields shape in libs/common/src/autofill/types.
  selectorAlternatives: (string | string[])[];
  fieldType: AutofillTargetingRuleType;
  formCategory?: FormPurposeCategory;
};

/**
 * A single targeting-rule field whose selector crosses an iframe boundary and
 * is routed to the sub-frame for local resolution. (mirrors {@link ResolveFieldTarget}).
 */
type IframeTargetedField = {
  selector: string;
  fieldType: AutofillTargetingRuleType;
  formCategory?: FormPurposeCategory;
};

export class CollectAutofillContentService implements CollectAutofillContentServiceInterface {
  private readonly sendExtensionMessage = sendExtensionMessage;
  private readonly getAttributeBoolean = getAttributeBoolean;
  private readonly getPropertyOrAttribute = getPropertyOrAttribute;
  private noFieldsFound = false;
  private domRecentlyMutated = true;
  /**
   * undefined = not yet fetched, null = no rules (use heuristics),
   * [] = blocklisted (suppress autofill), [...] = use targeted fill
   */
  private pageTargetingRules: FormContent[] | null | undefined = undefined;
  // Populated alongside `pageTargetingRules` from the background envelope. Sibling
  // caches that short-circuit the per-call qualification cost (Half 1 + Half 2) on
  // subsequent `getPageDetails()` calls for the same page load.
  private ruleFailureFallback: boolean | undefined = undefined;
  private ruleQualificationResult: QualificationResult | undefined = undefined;
  private ruleQualificationService?: RuleQualificationService;
  // Flipped true when this frame's own `getPageDetails` call resolves page
  // details (targeted, heuristic, or bypass). Not flipped by
  // `applyExternalTargetedFields`, which resolves using a parent frame's
  // rule. Reset on cache-clear and on navigation. Read by the child-frame
  // fallback handler to skip a redundant bypass when the parent dispatched
  // to a frame that already filled from its own rule.
  private resolvedFields = false;
  private _autofillFormElements: AutofillFormElements = new Map();
  private autofillFieldElements: AutofillFieldElements = new Map();
  private autofillFieldsByOpid: Map<string, FormFieldElement> = new Map();
  private currentLocationHref = "";
  private readonly intersectionObserver: IntersectionObserver;
  private elementInitializingIntersectionObserver: Set<Element> = new Set();
  private readonly mutationObserver: MutationObserver;
  private isMonitoring = false;
  private pendingAttributeMutations: Map<Element, Set<string>> = new Map();
  private pendingTopLayerTargets: Set<Element> = new Set();
  // Attach the "toggle" listener at most once per element; WeakSet lets detached nodes GC.
  private topLayerListenedElements = new WeakSet<Element>();
  private pendingChildListUpdate = false;
  private lastDetachedPurgeAt = -Infinity;
  private readonly detachedPurgeThrottleMs = 1000;
  private updateAfterMutationIdleCallback: number | NodeJS.Timeout | null = null;
  private pendingOverlaySetup: Map<Element, NodeJS.Timeout | number> = new Map();
  private readonly overlaySetupDelayMs = 100;
  // Constructed in the constructor body, not here: it closes over a field declared further down.
  private readonly shadowTracker: ShadowHostHydrationTracker;
  private readonly updateAfterMutationTimeout = 1000;
  private readonly shadowDomCheckDebounceMs = 300;
  private lastMutationTimestamp = 0;
  private mutationBurstCount = 0;
  private readonly mutationCooldownMs = 500;
  private readonly maxMutationWaitMs = 5000;
  /** The last collection walk skipped elements it recently saw without a closed root. */
  private walkSkippedRootless = false;
  private rootlessRecheckTimeout: number | NodeJS.Timeout | null = null;
  private lastRootlessRecheckAt = -Infinity;
  private readonly rootlessRecheckQuietMs = 2000;
  private readonly rootlessRecheckIntervalMs = 30000;
  private formFieldQueryString;
  /**
   * Opt-in state for the page-controlled `data-bwignore` and `data-bwautofill`
   * attributes. Both stay `false` until {@link attributeSettingsFetched} resolves,
   * so an unanswered or failed fetch leaves the attributes unhonored.
   */
  private honorBitwardenIgnoreAttribute = false;
  private honorBitwardenAutofillAttribute = false;
  private readonly attributeSettingsFetched: Promise<void>;

  private readonly nonInputFormFieldTags = new Set(["textarea", "select"]);
  private readonly ignoredInputTypes = new Set([
    "hidden",
    "submit",
    "reset",
    "button",
    "image",
    "file",
    "search",
    "url",
    "date",
    "time",
    "datetime", // Note: datetime is deprecated in HTML5; keeping here for backwards compatibility
    "datetime-local",
    "week",
    "color",
    "range",
  ]);

  constructor(
    private domElementVisibilityService: DomElementVisibilityService,
    private domQueryService: DomQueryService,
    private autofillOverlayContentService?: AutofillOverlayContentService,
  ) {
    this.formFieldQueryString = this.buildFormFieldQueryString();
    this.attributeSettingsFetched = this.fetchAndSetBitwardenAttributeSettings();

    this.mutationObserver = new MutationObserver(this.handleMutationObserverMutation);
    this.intersectionObserver = new IntersectionObserver(this.handleFormElementIntersection, {
      root: null,
      rootMargin: "0px",
      // Safari doesn't seem to function properly with a threshold of 1.
      threshold: 0.9999,
    });

    // Match owned inline-menu hosts by identity, not tag name — a tag-name match would
    // over-exclude same-tag page elements and is spoofable by the page.
    this.domQueryService.setOwnedShadowHostPredicate(
      (host) => this.autofillOverlayContentService?.isElementInlineMenu(host) ?? false,
    );

    this.shadowTracker = new ShadowHostHydrationTracker(
      this.domQueryService,
      this.mutationObserver,
      () => this.debouncedRequirePageDetailsUpdate(),
    );
  }

  /**
   * Builds the selector used to find candidate form fields. The page-controlled
   * `data-bwignore` and `data-bwautofill` attributes are only considered when
   * the user has opted into honoring them.
   */
  private buildFormFieldQueryString(): string {
    const ignoreAttributeFilter = this.honorBitwardenIgnoreAttribute ? ":not([data-bwignore])" : "";

    let inputQuery = `input${ignoreAttributeFilter}`;
    for (const type of this.ignoredInputTypes) {
      inputQuery += `:not([type="${type}"])`;
    }

    const selectors = [
      inputQuery,
      `textarea${ignoreAttributeFilter}`,
      `select${ignoreAttributeFilter}`,
    ];

    if (this.honorBitwardenAutofillAttribute) {
      selectors.push("span[data-bwautofill]");
    }

    return selectors.join(", ");
  }

  /**
   * Reads the Bitwarden-attribute opt-in settings once per content-script lifetime.
   * A change to either setting takes effect on the next page load.
   */
  private async fetchAndSetBitwardenAttributeSettings(): Promise<void> {
    let settings;
    try {
      settings = (await this.sendExtensionMessage("getBitwardenAutofillAttributeSettings"))?.result;
    } catch {
      return;
    }

    if (!settings) {
      return;
    }

    this.honorBitwardenIgnoreAttribute = settings.honorBitwardenIgnoreAttribute === true;
    this.honorBitwardenAutofillAttribute = settings.honorBitwardenAutofillAttribute === true;
    this.formFieldQueryString = this.buildFormFieldQueryString();
  }

  /**
   * Attaches the mutation observer to the document. The intersection
   * observer is allocated at construction; it attaches per-field as
   * fields are cached during page-details collection. Idempotent.
   */
  startMonitoring(): void {
    if (this.isMonitoring) {
      return;
    }
    this.isMonitoring = true;
    this.currentLocationHref = globalThis.location.href;
    // FIXME we might be able to use an alternate (less expensive) mutation observer setup when targeting rules are being used
    this.mutationObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: Object.values(AUTOFILL_ATTRIBUTES),
      childList: true,
      subtree: true,
    });
    document.addEventListener("transitionend", this.handleOpacityTransitionEnd, true);
  }

  /**
   * Detaches observers and clears monitoring-scoped state so a future
   * `startMonitoring()` begins fresh against the current page. Idempotent.
   */
  stopMonitoring(): void {
    this.isMonitoring = false;
    if (this.updateAfterMutationIdleCallback !== null) {
      cancelIdleCallbackPolyfill(this.updateAfterMutationIdleCallback);
      this.updateAfterMutationIdleCallback = null;
    }
    this.pendingOverlaySetup.forEach((timeout) => globalThis.clearTimeout(timeout));
    this.pendingOverlaySetup.clear();
    this.cancelRootlessRecheck();
    this.walkSkippedRootless = false;
    this.domQueryService.forgetRootlessElements();
    this.mutationObserver.disconnect();
    document.removeEventListener("transitionend", this.handleOpacityTransitionEnd, true);
    this.clearFieldCache();
    // Shadow-host tracking is monitoring-scoped; clear it so restart drops stale deadlines.
    this.shadowTracker.reset();
    this.noFieldsFound = false;
    this.domRecentlyMutated = true;
    this.currentLocationHref = "";
  }

  get autofillFormElements(): AutofillFormElements {
    return this._autofillFormElements;
  }

  // Only refresh the latch when a fresh walk will consume it. Every arm is load-bearing; see
  // ShadowHostHydrationTracker.hasHostsAwaitingShadowRoot for why parked hosts don't count.
  prepareForExplicitCollection = () => {
    // Unconditional: a walk may already be due without any arm below matching.
    this.domQueryService.forgetRootlessElements();
    if (
      this.noFieldsFound ||
      this.walkSkippedRootless ||
      this.shadowTracker.hasHostsAwaitingShadowRoot()
    ) {
      this.domQueryService.refreshShadowDomStateForUserRequest();
      this.noFieldsFound = false;
      this.domRecentlyMutated = true;
    }
  };

  /** Clears the field cache. */
  private clearFieldCache() {
    this.intersectionObserver.disconnect();
    this._autofillFormElements.clear();
    this.autofillFieldElements.clear();
    this.autofillFieldsByOpid.clear();
    this.elementInitializingIntersectionObserver.clear();
  }

  /**
   * Builds the data for all forms and fields found within the page DOM.
   * Sets up a mutation observer to verify DOM changes and returns early
   * with cached data if no changes are detected.
   * @returns {Promise<AutofillPageDetails>}
   * @public
   */
  async getPageDetails(): Promise<AutofillPageDetails> {
    // Set up listeners on top-layer candidates that predate Mutation Observer setup
    if (this.autofillOverlayContentService) {
      this.setupInitialTopLayerListeners();
    }

    await this.attributeSettingsFetched;

    // Check for targeting rules before running heuristic collection
    if (this.pageTargetingRules === undefined) {
      const { result } = await this.sendExtensionMessage("getUrlAutofillTargetingRules");
      const envelope = result ?? { targetingRules: null, ruleFailureFallback: false };
      this.pageTargetingRules = envelope.targetingRules;
      this.ruleFailureFallback = envelope.ruleFailureFallback;
    }

    const targetingRules = this.pageTargetingRules;

    // Rule qualification branch. When the envelope's `ruleFailureFallback`
    // is set and a non-empty rule matches, run qualification once per page
    // load and route on the result. On miss, pin `pageTargetingRules = null`
    // so later calls on this document skip this branch and run the heuristic
    // path. The null check on `ruleQualificationService` guards against the
    // branch firing before the service is wired by content-script DI setup.
    if (
      this.ruleFailureFallback &&
      targetingRules != null &&
      targetingRules.length > 0 &&
      this.ruleQualificationService
    ) {
      if (this.ruleQualificationResult === undefined) {
        this.ruleQualificationResult = await this.ruleQualificationService.qualifyRule(
          location.href,
          targetingRules,
        );
      }
      const qualification = this.ruleQualificationResult;
      if (qualification.kind === "proceedTargeted") {
        return this.getTargetedPageDetails(targetingRules);
      }
      this.pageTargetingRules = null;
      return qualification.pageDetails;
    }

    if (targetingRules != null) {
      if (targetingRules.length === 0) {
        // Blocklisted; return empty page details, skip heuristics. Flipping
        // the flag keeps the child-frame fallback handler from running a
        // bypass that would clear `pageTargetingRules` and override the
        // blocklist.
        this.resolvedFields = true;
        return this.getFormattedPageDetails({}, []);
      }
      return this.getTargetedPageDetails(targetingRules);
    }

    if (!this.domRecentlyMutated && this.noFieldsFound) {
      return this.getFormattedPageDetails({}, []);
    }

    if (!this.domRecentlyMutated && this.autofillFieldElements.size) {
      await this.updateCachedAutofillFieldVisibility();

      return this.getFormattedPageDetails(
        this.getFormattedAutofillFormsData(),
        this.getFormattedAutofillFieldsData(),
      );
    }

    return this.runHeuristicCollection();
  }

  /**
   * Walks the DOM for forms and fields, builds the page details, and sets up
   * overlay listeners. Shared by `getPageDetails` and
   * `collectHeuristicPageDetailsBypass`.
   */
  private async runHeuristicCollection(): Promise<AutofillPageDetails> {
    const { formElements, formFieldElements } = this.queryAutofillFormAndFieldElements();
    const autofillFormsData: Record<string, AutofillForm> =
      this.buildAutofillFormsData(formElements);
    const autofillFieldsData: AutofillField[] = await this.buildAutofillFieldsData(
      formFieldElements as FormFieldElement[],
    );
    this.sortAutofillFieldElementsMap();

    if (!autofillFieldsData.length) {
      this.noFieldsFound = true;
    }

    this.domRecentlyMutated = false;
    const pageDetails = this.getFormattedPageDetails(autofillFormsData, autofillFieldsData);
    this.setupOverlayListeners(pageDetails);
    this.resolvedFields = true;

    return pageDetails;
  }

  /**
   * Runs the heuristic collection path on the miss path, after clearing any
   * targeted-rule state so the heuristic pass starts fresh. Called by
   * `RuleQualificationService` when a matched rule fails qualification.
   *
   * The `cachedInScopeForms` parameter is reserved for a later optimization
   * that reuses Half 2's field detection within the rule's in-scope forms
   * rather than detecting them again. Not consumed yet; the heuristic walk
   * runs over the full document.
   */
  async collectHeuristicPageDetailsBypass(
    cachedInScopeForms?: InScopeFormsDetection,
  ): Promise<AutofillPageDetails> {
    // Only pin to null when the envelope was already fetched. For the
    // iframe-dispatched fallback path the child may not have fetched its own
    // envelope yet; preserving `undefined` keeps the next `getPageDetails`
    // honoring the child's own blocklist entry.
    if (this.pageTargetingRules !== undefined) {
      this.pageTargetingRules = null;
    }
    this.autofillFieldElements.clear();
    this.autofillFieldsByOpid.clear();
    this.domQueryService.forgetRootlessElements();
    return this.runHeuristicCollection();
  }

  setRuleQualificationService(ruleQualificationService: RuleQualificationService): void {
    this.ruleQualificationService = ruleQualificationService;
  }

  hasResolvedTargetedFields(): boolean {
    return this.resolvedFields;
  }

  async handleRunFillAssistHeuristicFallback(): Promise<void> {
    if (this.resolvedFields) {
      return;
    }
    await this.collectHeuristicPageDetailsBypass();
  }

  /**
   * Find an AutofillField element by its opid, will only return the first
   * element if there are multiple elements with the same opid. If no
   * element is found, null will be returned.
   * @param {string} opid
   * @returns {FormFieldElement | null}
   */
  getAutofillFieldElementByOpid(opid: string): FormFieldElement | null {
    // O(1): Try dual-index lookup first
    const cachedElement = this.autofillFieldsByOpid.get(opid);
    if (cachedElement) {
      // Validate element is still in DOM (not stale)
      if (cachedElement.isConnected) {
        return cachedElement;
      }
      // Stale entry - clean it up
      this.autofillFieldElements.delete(cachedElement as ElementWithOpId<typeof cachedElement>);
      this.autofillFieldsByOpid.delete(opid);
    }

    // Fallback: No cached element or it was stale, query DOM
    const cachedFormFieldElements = Array.from(this.autofillFieldElements.keys());
    const formFieldElements = cachedFormFieldElements?.length
      ? cachedFormFieldElements
      : this.getAutofillFieldElements();
    const fieldElementsWithOpid = formFieldElements.filter(
      (fieldElement) => (fieldElement as ElementWithOpId<FormFieldElement>).opid === opid,
    ) as ElementWithOpId<FormFieldElement>[];

    if (!fieldElementsWithOpid.length) {
      const elementIndex = parseInt(opid.split("__")[1], 10);

      return formFieldElements[elementIndex] || null;
    }

    if (fieldElementsWithOpid.length > 1) {
      // eslint-disable-next-line no-console
      console.warn(`More than one element found with opid ${opid}`);
    }

    return fieldElementsWithOpid[0];
  }

  /**
   * Sorts the AutofillFieldElements map by the elementNumber property.
   * @private
   */
  private sortAutofillFieldElementsMap() {
    if (!this.autofillFieldElements.size) {
      return;
    }

    this.autofillFieldElements = new Map(
      [...this.autofillFieldElements].sort((a, b) => a[1].elementNumber - b[1].elementNumber),
    );
  }

  /**
   * Formats and returns the AutofillPageDetails object
   *
   * @param autofillFormsData - The data for all the forms found in the page
   * @param autofillFieldsData - The data for all the fields found in the page
   */
  private getFormattedPageDetails(
    autofillFormsData: Record<string, AutofillForm>,
    autofillFieldsData: AutofillField[],
  ): AutofillPageDetails {
    return {
      title: document.title,
      url: (document.defaultView || globalThis).location.href,
      documentUrl: document.location.href,
      forms: autofillFormsData,
      fields: autofillFieldsData,
      collectedTimestamp: Date.now(),
    };
  }

  /**
   * Builds page details using targeting rule selectors instead of heuristic
   * detection. Iterates through form definitions, resolving each field type's
   * selector array by trying each `DeepSelector` in order and stopping at the
   * first DOM match.
   */
  private getTargetedPageDetails(forms: FormContent[]): AutofillPageDetails {
    const targets: ResolveFieldTarget[] = forms.flatMap((form) =>
      (Object.entries(form.fields) as Array<[AutofillTargetingRuleType, (string | string[])[]]>)
        .filter(([, alternatives]) => alternatives?.length)
        .map(([fieldType, selectorAlternatives]) => ({
          fieldType,
          selectorAlternatives,
          formCategory: form.category,
        })),
    );

    const { localFields, iframeTargets } = this.resolveTargetedFields(targets);
    this.routeIframeTargets(iframeTargets);

    // If this frame resolved no local targeted fields but already has fields cached
    // from a prior applyExternalTargetedFields call, use those cached fields. This
    // handles the case where an iframe's own getPageDetails() runs the targeting path
    // (because targeting rules apply to the whole tab URL) but all selectors in the
    // rules cross an iframe boundary that doesn't exist inside this frame — so the
    // results are empty, and we must not overwrite the background's page-details entry
    // with an empty payload.
    if (!localFields.length && this.autofillFieldElements.size > 0) {
      this.domRecentlyMutated = false;
      const cachedPageDetails = this.getFormattedPageDetails(
        this.getFormattedAutofillFormsData(),
        this.getFormattedAutofillFieldsData(),
      );
      this.setupOverlayListeners(cachedPageDetails);
      this.resolvedFields = true;
      return cachedPageDetails;
    }

    this.domRecentlyMutated = false;
    /**
     * @TODO check if need to utilize targeting rules for forms/submits within closed
     * shadow roots as well, in order to detect cipher additions/updates
     */
    const pageDetails = this.getFormattedPageDetails({}, localFields);
    this.setupOverlayListeners(pageDetails);
    this.resolvedFields = true;

    return pageDetails;
  }

  /**
   * Applies externally-provided targeting rules to this frame. Called when the
   * background dispatches `applyTargetedFields` after a parent frame's
   * targeting rule selector crossed into this iframe. Resolves each selector
   * locally if possible; if a routed selector itself crosses another iframe
   * (multi-hop chain), re-routes via the background to the next frame.
   * Re-sends collectPageDetailsResponse so the background updates its frame
   * records.
   *
   * @param targetedFields - Selector/fieldType pairs resolved to this frame
   */
  async applyExternalTargetedFields(
    targetedFields: { selector: string; fieldType: string; formCategory?: string }[],
  ): Promise<void> {
    const targets: ResolveFieldTarget[] = targetedFields.map((t) => ({
      selectorAlternatives: [t.selector],
      fieldType: t.fieldType as AutofillTargetingRuleType,
      formCategory: t.formCategory as FormPurposeCategory,
    }));

    const { localFields, iframeTargets } = this.resolveTargetedFields(targets);
    this.routeIframeTargets(iframeTargets);

    // Symmetric to getTargetedPageDetails: if we resolved no local fields but
    // already have cached fields from a prior applyExternalTargetedFields call,
    // re-broadcast those instead of clobbering with an empty payload.
    if (!localFields.length && this.autofillFieldElements.size > 0) {
      this.domRecentlyMutated = false;
      const cachedPageDetails = this.getFormattedPageDetails(
        this.getFormattedAutofillFormsData(),
        this.getFormattedAutofillFieldsData(),
      );
      void this.sendExtensionMessage("collectPageDetailsResponse", {
        details: cachedPageDetails,
        sender: "autofillInit",
      });
      return;
    }

    if (!localFields.length) {
      return;
    }

    this.domRecentlyMutated = false;
    const pageDetails = this.getFormattedPageDetails({}, localFields);
    this.setupOverlayListeners(pageDetails);

    void this.sendExtensionMessage("collectPageDetailsResponse", {
      details: pageDetails,
      sender: "autofillInit",
    });
  }

  /**
   * Resolves a flat list of field targets against the current frame's DOM.
   * For each target, tries each selector alternative in order until one resolves
   * locally or crosses into an iframe. Iframe-crossing selectors are
   * accumulated into `iframeTargets` keyed by the iframe's URL so the caller
   * can route them onward via the background.
   *
   * Termination guarantee: when invoked recursively across frames, each hop
   * strips at least one `>>>` segment from the routed selector, so a selector
   * with N segments terminates after at most N-1 hops.
   */
  private resolveTargetedFields(targets: ResolveFieldTarget[]): {
    localFields: AutofillField[];
    iframeTargets: Map<string, IframeTargetedField[]>;
  } {
    const localFields: AutofillField[] = [];
    // Accumulates targets that live inside iframes, keyed by the iframe's URL.
    // These are routed to the iframe's own content script instead of being
    // collected here, so the existing sub-frame offset infrastructure handles
    // their positioning correctly.
    const iframeTargets = new Map<string, IframeTargetedField[]>();

    for (let targetIndex = 0; targetIndex < targets.length; targetIndex++) {
      const { selectorAlternatives, fieldType, formCategory } = targets[targetIndex];
      if (!selectorAlternatives?.length) {
        continue;
      }

      for (const selectorOrGroup of selectorAlternatives) {
        // An alternative is either a single selector (string) or a multi-input
        // group (string[]). Example: a 6-digit one-time code split across
        // inputs. Normalize to a group so the resolution logic is uniform.
        const groupSelectors = Array.isArray(selectorOrGroup) ? selectorOrGroup : [selectorOrGroup];
        const isMultiInputGroup = groupSelectors.length > 1;
        let matchedInThisAlternative = 0;

        for (const selector of groupSelectors) {
          if (typeof selector !== "string") {
            continue;
          }

          // An iframe-piercing selector is always resolved via routing; local
          // resolution is never attempted on the same selector, even when the
          // iframe isn't reachable (srcdoc, about:blank). The counter only
          // increments on a routed selector so a group of unroutable crossings
          // still falls through to the next alternative.
          const iframeCrossing = this.domQueryService.findIframeCrossing(selector);
          if (iframeCrossing) {
            if (
              this.tryRouteIframeCrossing(iframeCrossing, fieldType, formCategory, iframeTargets)
            ) {
              matchedInThisAlternative++;
            }
            continue;
          }

          // Group members share a target index; a group suffix keeps each
          // member's opid unique. Single-selector targets keep the original
          // opid shape.
          const groupSuffix = isMultiInputGroup ? `_${matchedInThisAlternative}` : "";
          if (
            this.tryResolveLocalSelector(
              selector,
              targetIndex,
              fieldType,
              formCategory,
              groupSuffix,
              localFields,
            )
          ) {
            matchedInThisAlternative++;
          }
        }

        if (matchedInThisAlternative > 0) {
          break;
        }
      }
    }

    return { localFields, iframeTargets };
  }

  /**
   * Queues an iframe-crossing selector for routing to the target frame's
   * content script. Returns true when the iframe reports a routable `src`
   * (so the caller can count a successful match). An iframe with an empty
   * src (srcdoc, about:blank) is deferred — returns false without routing.
   * The caller is responsible for not falling back to local resolution on
   * an iframe-crossing selector regardless of this return value.
   */
  private tryRouteIframeCrossing(
    iframeCrossing: { iframeElement: HTMLIFrameElement; innerSelector: string },
    fieldType: AutofillTargetingRuleType,
    formCategory: FormPurposeCategory | undefined,
    iframeTargets: Map<string, IframeTargetedField[]>,
  ): boolean {
    const { iframeElement, innerSelector } = iframeCrossing;
    const iframeSrc = iframeElement.contentDocument?.location?.href || iframeElement.src;
    if (!iframeSrc) {
      return false;
    }
    if (!iframeTargets.has(iframeSrc)) {
      iframeTargets.set(iframeSrc, []);
    }
    iframeTargets.get(iframeSrc)!.push({
      selector: innerSelector,
      fieldType,
      formCategory,
    });
    return true;
  }

  /**
   * Resolves the selector locally (direct element or shadow DOM). On a match,
   * stamps the element's opid, builds a targeted AutofillField, and caches it.
   * Returns true on a match, false otherwise.
   */
  private tryResolveLocalSelector(
    selector: string,
    targetIndex: number,
    fieldType: AutofillTargetingRuleType,
    formCategory: FormPurposeCategory | undefined,
    groupSuffix: string,
    localFields: AutofillField[],
  ): boolean {
    const matchedElement = this.domQueryService.queryDeepSelector(selector);
    if (!matchedElement) {
      return false;
    }
    const fieldId = `targeted_field_${targetIndex}_${fieldType}${groupSuffix}`;
    const formFieldElement = matchedElement as ElementWithOpId<FormFieldElement>;
    formFieldElement.opid = fieldId;

    const autofillField = this.buildTargetedAutofillField(
      formFieldElement,
      fieldType,
      localFields.length,
      formCategory,
    );
    localFields.push(autofillField);
    this.cacheAutofillFieldElement(localFields.length - 1, formFieldElement, autofillField);
    return true;
  }

  /**
   * Resets the cached targeting-rules. Invoked when the background signals
   * that the user disabled fill assist mid-session.
   */
  clearCachedTargetingRules(): void {
    this.pageTargetingRules = undefined;
    this.ruleFailureFallback = undefined;
    this.ruleQualificationResult = undefined;
    this.resolvedFields = false;
  }

  /**
   * Fire-and-forget dispatch of accumulated iframe-crossing selectors to the
   * background, which routes each batch to the matching frame's content script.
   * The receiving frame's `applyExternalTargetedFields` will resolve locally
   * or re-route onward, enabling multi-hop chains.
   */
  private routeIframeTargets(iframeTargets: Map<string, IframeTargetedField[]>): void {
    for (const [iframeSrc, iframeTargetedFields] of iframeTargets) {
      void this.sendExtensionMessage("routeTargetedFieldsToFrame", {
        iframeSrc,
        iframeTargetedFields,
      }).catch((error: unknown) => {
        // eslint-disable-next-line no-console
        console.warn(
          `[CollectAutofillContent] Failed to route targeted fields for iframe ${iframeSrc}:`,
          error,
        );
      });
    }
  }

  /**
   * Builds a minimal AutofillField for a targeted element, setting the
   * fieldQualifier and targeted flag so the fill pipeline can identify it.
   */
  private buildTargetedAutofillField(
    element: ElementWithOpId<FormFieldElement>,
    fieldType: AutofillTargetingRuleType,
    index: number,
    formCategory?: FormPurposeCategory,
  ): AutofillField {
    const field = new AutofillField();
    field.opid = element.opid;
    field.elementNumber = index;
    // Targeted fields are always treated as viewable regardless of actual
    // visibility. Targeting rules may deliberately select hidden fields
    // (e.g. tabbed forms, fields revealed by user interaction).
    field.viewable = true;
    field.htmlID = element.id || null;
    field.htmlName = (element as HTMLInputElement).name || null;
    field.htmlClass = element.className || null;
    field.tabindex = element.getAttribute("tabindex");
    field.title = element.getAttribute("title");
    field.tagName = element.tagName?.toLowerCase();
    field.type = (element as HTMLInputElement).type?.toLowerCase() || undefined;
    field.fieldQualifier = fieldType;
    field.targeted = true;
    field.formCategory = formCategory;
    return field;
  }

  /**
   * Re-checks the visibility for all form fields and updates the
   * cached data to reflect the most recent visibility state.
   *
   * @private
   */
  private async updateCachedAutofillFieldVisibility() {
    await Promise.all(
      Array.from(this.autofillFieldElements, async ([element, autofillField]) => {
        const previouslyViewable = autofillField.viewable;
        autofillField.viewable = await this.domElementVisibilityService.isElementViewable(element);

        if (!previouslyViewable && autofillField.viewable) {
          this.setupOverlayOnField(element, autofillField);
        }
      }),
    );
  }

  /**
   * Queries the DOM for all the forms elements and
   * returns a collection of AutofillForm objects.
   * @returns {Record<string, AutofillForm>}
   * @private
   */
  private buildAutofillFormsData(formElements: Node[]): Record<string, AutofillForm> {
    for (let index = 0; index < formElements.length; index++) {
      const formElement = formElements[index] as ElementWithOpId<HTMLFormElement>;
      formElement.opid = `__form__${index}`;

      const existingAutofillForm = this._autofillFormElements.get(formElement);
      if (existingAutofillForm) {
        existingAutofillForm.opid = formElement.opid;
        this._autofillFormElements.set(formElement, existingAutofillForm);
        continue;
      }

      this._autofillFormElements.set(formElement, {
        opid: formElement.opid,
        htmlAction: this.getFormActionAttribute(formElement),
        htmlName: this.getPropertyOrAttribute(formElement, AUTOFILL_ATTRIBUTES.NAME),
        htmlClass: this.getPropertyOrAttribute(formElement, "class") ?? "",
        htmlID: this.getPropertyOrAttribute(formElement, AUTOFILL_ATTRIBUTES.ID),
        htmlMethod: this.getPropertyOrAttribute(formElement, AUTOFILL_ATTRIBUTES.METHOD),
        htmlAncestorHeadings: this.getAncestorHeadings(formElement),
      } as AutofillForm);
    }

    return this.getFormattedAutofillFormsData();
  }

  /**
   * Headings inside the form's nearest section/article/main/aside/form ancestor,
   * ordered by depth of common ancestor (closest first). Sibling-form headings skipped.
   */
  private getAncestorHeadings(formElement: HTMLFormElement): string[] {
    const scope = formElement.parentElement?.closest("section, article, main, aside");
    if (!scope) {
      return [];
    }

    const ancestorDepths = new Map<Element, number>();
    let cursor: Element | null = formElement;
    let depth = 0;
    while (cursor) {
      ancestorDepths.set(cursor, depth++);
      if (cursor === scope) {
        break;
      }
      cursor = cursor.parentElement;
    }

    return Array.from(scope.querySelectorAll("h1, h2, h3, h4, h5, h6"))
      .flatMap((heading) => {
        const f = heading.closest("form");
        if (f !== null && f !== formElement) {
          return [];
        }
        const text = this.getTextContentFromElement(heading);
        if (!text) {
          return [];
        }
        // Every retained heading lives under `scope`, and `scope` is in `ancestorDepths`,
        // so the walk always terminates at a known ancestor.
        let ancestor: Element = heading;
        while (!ancestorDepths.has(ancestor)) {
          ancestor = ancestor.parentElement!;
        }
        return [{ text, distance: ancestorDepths.get(ancestor)! }];
      })
      .sort((a, b) => a.distance - b.distance)
      .map((entry) => entry.text);
  }

  /**
   * Returns the action attribute of the form element. If the action attribute
   * is a relative path, it will be converted to an absolute path.
   * @param {ElementWithOpId<HTMLFormElement>} element
   * @returns {string | null}
   * @private
   */
  private getFormActionAttribute(element: ElementWithOpId<HTMLFormElement>): string | null {
    const action = this.getPropertyOrAttribute(element, AUTOFILL_ATTRIBUTES.ACTION);
    if (action === null) {
      return null;
    }
    return new URL(action, globalThis.location.href).href;
  }

  /**
   * Iterates over all known form elements and returns an AutofillForm object
   * containing a key value pair of the form element's opid and the form data.
   * @returns {Record<string, AutofillForm>}
   * @private
   */
  private getFormattedAutofillFormsData(): Record<string, AutofillForm> {
    const autofillForms: Record<string, AutofillForm> = {};
    const autofillFormElements = Array.from(this._autofillFormElements);
    for (let index = 0; index < autofillFormElements.length; index++) {
      const [formElement, autofillForm] = autofillFormElements[index];
      autofillForms[formElement.opid] = autofillForm;
    }

    return autofillForms;
  }

  /**
   * Queries the DOM for all the field elements and
   * returns a list of AutofillField objects.
   * @returns {Promise<AutofillField[]>}
   * @private
   */
  private async buildAutofillFieldsData(
    formFieldElements: FormFieldElement[],
  ): Promise<AutofillField[]> {
    // Maximum number of form fields to process for autofill to prevent performance issues on pages with excessive fields
    const autofillFieldsLimit = 200;
    const autofillFieldElements = this.getAutofillFieldElements(
      autofillFieldsLimit,
      formFieldElements,
    );
    const autofillFieldDataPromises = autofillFieldElements.map(
      (element: FormFieldElement, i: number) =>
        this.buildAutofillFieldItem(element as ElementWithOpId<FormFieldElement>, i),
    );

    const candidates = await Promise.all(autofillFieldDataPromises);
    const autofillFields: AutofillField[] = candidates.filter(
      (field): field is AutofillField => field !== null,
    );
    return autofillFields;
  }

  /**
   * Queries the DOM for all the field elements that can be autofilled,
   * and returns a list limited to the given `fieldsLimit` number that
   * is ordered by priority.
   * @param {number} fieldsLimit - The maximum number of fields to return
   * @param {FormFieldElement[]} previouslyFoundFormFieldElements - The list of all the field elements
   * @returns {FormFieldElement[]}
   * @private
   */
  private getAutofillFieldElements(
    fieldsLimit?: number,
    previouslyFoundFormFieldElements?: FormFieldElement[],
  ): FormFieldElement[] {
    let formFieldElements = previouslyFoundFormFieldElements;
    if (!formFieldElements) {
      formFieldElements = this.domQueryService.query<FormFieldElement>(
        globalThis.document.documentElement,
        this.formFieldQueryString,
        (element: Element) => this.isElementFormFieldElement(element),
        this.mutationObserver,
      );
    }

    if (!fieldsLimit || formFieldElements.length <= fieldsLimit) {
      return formFieldElements;
    }

    const priorityFormFields: FormFieldElement[] = [];
    const unimportantFormFields: FormFieldElement[] = [];
    const unimportantFieldTypesSet = new Set(["checkbox", "radio"]);
    for (const element of formFieldElements) {
      if (priorityFormFields.length >= fieldsLimit) {
        return priorityFormFields;
      }

      const fieldType = this.getPropertyOrAttribute(
        element,
        AUTOFILL_ATTRIBUTES.TYPE,
      )?.toLowerCase();
      if (fieldType !== undefined && unimportantFieldTypesSet.has(fieldType)) {
        unimportantFormFields.push(element);
        continue;
      }

      priorityFormFields.push(element);
    }

    const numberUnimportantFieldsToInclude = fieldsLimit - priorityFormFields.length;
    for (let index = 0; index < numberUnimportantFieldsToInclude; index++) {
      priorityFormFields.push(unimportantFormFields[index]);
    }

    return priorityFormFields;
  }

  /**
   * Builds an AutofillField object from the given form element. Will only return
   * shared field values if the element is a span element. Will not return any label
   * values if the element is a hidden input element.
   *
   * @param element - The form field element to build the AutofillField object from
   * @param index - The index of the form field element
   */
  private buildAutofillFieldItem = async (
    element: ElementWithOpId<FormFieldElement>,
    index: number,
  ): Promise<AutofillField | null> => {
    if (element.closest("button[type='submit']")) {
      return null;
    }

    element.opid = `__${index}`;

    const existingAutofillField = this.autofillFieldElements.get(element);
    if (index >= 0 && existingAutofillField) {
      existingAutofillField.opid = element.opid;
      existingAutofillField.elementNumber = index;
      // A cached field may have been shown or hidden since it was first collected.
      existingAutofillField.viewable =
        await this.domElementVisibilityService.isElementViewable(element);
      this.autofillFieldElements.set(element, existingAutofillField);

      return existingAutofillField;
    }

    const autofillFieldBase: AutofillField = {
      opid: element.opid,
      elementNumber: index,
      maxLength: this.getAutofillFieldMaxLength(element),
      viewable: await this.domElementVisibilityService.isElementViewable(element),
      htmlID: this.getPropertyOrAttribute(element, AUTOFILL_ATTRIBUTES.ID),
      htmlName: this.getPropertyOrAttribute(element, AUTOFILL_ATTRIBUTES.NAME),
      htmlClass: this.getPropertyOrAttribute(element, "class"),
      tabindex: this.getPropertyOrAttribute(element, AUTOFILL_ATTRIBUTES.TABINDEX),
      title: this.getPropertyOrAttribute(element, AUTOFILL_ATTRIBUTES.TITLE),
      tagName: this.getAttributeLowerCase(element, "tagName"),
      dataSetValues: this.getDataSetValues(element),
    };

    // FIXME should a targeted rule be allowed to fill non-viewable fields
    // without waiting for them to enter the viewport?
    if (!autofillFieldBase.viewable) {
      this.elementInitializingIntersectionObserver.add(element);
      this.intersectionObserver.observe(element);
    }

    if (elementIsSpanElement(element)) {
      this.cacheAutofillFieldElement(index, element, autofillFieldBase);
      return autofillFieldBase;
    }

    let autofillFieldLabels = {};
    const elementType = this.getAttributeLowerCase(element, AUTOFILL_ATTRIBUTES.TYPE);
    if (elementType !== "hidden") {
      autofillFieldLabels = {
        "label-tag": this.createAutofillFieldLabelTag(element as FillableFormFieldElement),
        "label-data": this.getPropertyOrAttribute(element, AUTOFILL_ATTRIBUTES.DATA_LABEL),
        "label-aria": this.getPropertyOrAttribute(element, AUTOFILL_ATTRIBUTES.ARIA_LABEL),
        "label-top": this.createAutofillFieldTopLabel(element),
        "label-right": this.createAutofillFieldRightLabel(element),
        "label-left": this.createAutofillFieldLeftLabel(element),
        placeholder: this.getPropertyOrAttribute(element, AUTOFILL_ATTRIBUTES.PLACEHOLDER),
      };
    }

    const fieldFormElement = (element as ElementWithOpId<FillableFormFieldElement>).form;
    const autofillField: AutofillField = {
      ...autofillFieldBase,
      ...autofillFieldLabels,
      rel: this.getPropertyOrAttribute(element, AUTOFILL_ATTRIBUTES.REL),
      type: elementType,
      value: this.getElementValue(element),
      checked: this.getAttributeBoolean(element, AUTOFILL_ATTRIBUTES.CHECKED),
      autoCompleteType: this.getAutoCompleteAttribute(element),
      disabled: this.getAttributeBoolean(element, AUTOFILL_ATTRIBUTES.DISABLED),
      readonly: this.getAttributeBoolean(element, AUTOFILL_ATTRIBUTES.READONLY),
      selectInfo: elementIsSelectElement(element)
        ? this.getSelectElementOptions(element as HTMLSelectElement)
        : null,
      form: fieldFormElement ? this.getPropertyOrAttribute(fieldFormElement, "opid") : null,
      "aria-describedby": this.getPropertyOrAttribute(
        element,
        AUTOFILL_ATTRIBUTES.ARIA_DESCRIBEDBY,
      ),
      "aria-hidden": this.getAttributeBoolean(element, AUTOFILL_ATTRIBUTES.ARIA_HIDDEN, true),
      "aria-disabled": this.getAttributeBoolean(element, AUTOFILL_ATTRIBUTES.ARIA_DISABLED, true),
      "aria-haspopup": this.getAttributeBoolean(element, AUTOFILL_ATTRIBUTES.ARIA_HASPOPUP, true),
      "data-stripe": this.getPropertyOrAttribute(element, AUTOFILL_ATTRIBUTES.DATA_STRIPE),
    };

    this.cacheAutofillFieldElement(index, element, autofillField);
    return autofillField;
  };

  /**
   * Caches the autofill field element and its data.
   *
   * @param index - The index of the autofill field element
   * @param element - The autofill field element to cache
   * @param autofillFieldData - The autofill field data to cache
   */
  private cacheAutofillFieldElement(
    index: number,
    element: ElementWithOpId<FormFieldElement>,
    autofillFieldData: AutofillField,
  ) {
    const opid = autofillFieldData.opid;

    // Remove old element with same opid if it exists
    const oldElement = this.autofillFieldsByOpid.get(opid);
    if (oldElement && oldElement !== element) {
      this.autofillFieldElements.delete(oldElement as ElementWithOpId<typeof oldElement>);
    }

    // Always cache the element, even if index is -1 (for dynamically added fields)
    this.autofillFieldElements.set(element, autofillFieldData);
    this.autofillFieldsByOpid.set(opid, element);
  }

  /**
   * Identifies the autocomplete attribute associated with an element and returns
   * the value of the attribute if it is not set to "off".
   * @param {ElementWithOpId<FormFieldElement>} element
   * @returns {string | null}
   * @private
   */
  private getAutoCompleteAttribute(element: ElementWithOpId<FormFieldElement>): string | null {
    return (
      this.getPropertyOrAttribute(element, AUTOFILL_ATTRIBUTES.AUTOCOMPLETE) ||
      this.getPropertyOrAttribute(element, AUTOFILL_ATTRIBUTES.X_AUTOCOMPLETE_TYPE) ||
      this.getPropertyOrAttribute(element, AUTOFILL_ATTRIBUTES.AUTOCOMPLETE_TYPE)
    );
  }

  /**
   * Returns the attribute of an element as a lowercase value.
   * @param {ElementWithOpId<FormFieldElement>} element
   * @param {string} attributeName
   * @returns {string | undefined}
   * @private
   */
  private getAttributeLowerCase(
    element: ElementWithOpId<FormFieldElement>,
    attributeName: string,
  ): string | undefined {
    return this.getPropertyOrAttribute(element, attributeName)?.toLowerCase();
  }

  /**
   * Returns the value of an element's property or attribute.
   * @returns {AutofillField[]}
   * @private
   */
  private getFormattedAutofillFieldsData(): AutofillField[] {
    return Array.from(this.autofillFieldElements.values());
  }

  /**
   * Creates a label tag used to autofill the element pulled from a label
   * associated with the element's id, name, parent element or from an
   * associated description term element if no other labels can be found.
   * Returns a string containing all the `textContent` or `innerText`
   * values of the label elements.
   * @param {FillableFormFieldElement} element
   * @returns {string}
   * @private
   */
  private createAutofillFieldLabelTag(element: FillableFormFieldElement): string {
    const labelElementsSet: Set<HTMLElement> = new Set(element.labels);
    if (labelElementsSet.size) {
      return this.createLabelElementsTag(labelElementsSet);
    }

    const labelElements = this.queryElementLabels(element);
    if (labelElements?.length) {
      for (const label of labelElements) {
        labelElementsSet.add(label);
      }
    }

    let currentElement: HTMLElement | null = element;
    while (currentElement !== null && currentElement !== document.documentElement) {
      if (elementIsLabelElement(currentElement)) {
        labelElementsSet.add(currentElement);
      }
      currentElement = currentElement.parentElement?.closest("label") ?? null;
    }

    const parentElement = element.parentElement;
    if (
      !labelElementsSet.size &&
      parentElement !== null &&
      elementIsDescriptionDetailsElement(parentElement)
    ) {
      const prevSibling = parentElement.previousElementSibling;
      if (prevSibling instanceof HTMLElement && elementIsDescriptionTermElement(prevSibling)) {
        labelElementsSet.add(prevSibling);
      }
    }

    return this.createLabelElementsTag(labelElementsSet);
  }

  /**
   * Queries the DOM for label elements associated with the given element
   * by id or name. Returns a NodeList of label elements or null if none
   * are found.
   * @param {FillableFormFieldElement} element
   * @returns {NodeListOf<HTMLLabelElement> | null}
   * @private
   */
  private queryElementLabels(
    element: FillableFormFieldElement,
  ): NodeListOf<HTMLLabelElement> | null {
    let labelQuerySelectors = element.id ? `label[for="${element.id}"]` : "";
    if (element.name) {
      const forElementNameSelector = `label[for="${element.name}"]`;
      labelQuerySelectors = labelQuerySelectors
        ? `${labelQuerySelectors}, ${forElementNameSelector}`
        : forElementNameSelector;
    }

    if (!labelQuerySelectors) {
      return null;
    }

    return (element.getRootNode() as Document | ShadowRoot).querySelectorAll(
      labelQuerySelectors.replace(/\n/g, ""),
    );
  }

  /**
   * Map over all the label elements and creates a
   * string of the text content of each label element.
   * @param {Set<HTMLElement>} labelElementsSet
   * @returns {string}
   * @private
   */
  private createLabelElementsTag = (labelElementsSet: Set<HTMLElement>): string => {
    return Array.from(labelElementsSet)
      .map((labelElement) => {
        const textContent: string | null = labelElement
          ? labelElement.textContent || labelElement.innerText
          : null;

        return this.trimAndRemoveNonPrintableText(textContent || "");
      })
      .join("");
  };

  /**
   * Gets the maxLength property of the passed FormFieldElement and
   * returns the value or null if the element does not have a
   * maxLength property. If the element has a maxLength property
   * greater than 999, it will return 999.
   * @param {FormFieldElement} element
   * @returns {number | null}
   * @private
   */
  private getAutofillFieldMaxLength(element: FormFieldElement): number | null {
    const elementHasMaxLengthProperty =
      elementIsInputElement(element) || elementIsTextAreaElement(element);
    const elementMaxLength =
      elementHasMaxLengthProperty && element.maxLength > -1 ? element.maxLength : 999;

    return elementHasMaxLengthProperty ? Math.min(elementMaxLength, 999) : null;
  }

  /**
   * Iterates over the next siblings of the passed element and
   * returns a string of the text content of each element. Will
   * stop iterating if it encounters a new section element.
   * @param {FormFieldElement} element
   * @returns {string}
   * @private
   */
  private createAutofillFieldRightLabel(element: FormFieldElement): string {
    const labelTextContent: string[] = [];
    let currentElement: ChildNode = element;

    while (currentElement && currentElement.nextSibling) {
      currentElement = currentElement.nextSibling;
      if (this.isNewSectionElement(currentElement)) {
        break;
      }

      if (this.containsChildField(currentElement)) {
        break;
      }

      const textContent = this.getTextContentFromElement(currentElement);
      if (textContent) {
        labelTextContent.push(textContent);
      }
    }

    return labelTextContent.join("");
  }

  /**
   * Recursively gets the text content from an element's previous siblings
   * and returns a string of the text content of each element.
   * @param {FormFieldElement} element
   * @returns {string}
   * @private
   */
  private createAutofillFieldLeftLabel(element: FormFieldElement): string {
    const labelTextContent: string[] = this.recursivelyGetTextFromPreviousSiblings(element);

    return labelTextContent.reverse().join("");
  }

  /**
   * Assumes that the input elements that are to be autofilled are within a
   * table structure. Queries the previous sibling of the parent row that
   * the input element is in and returns the text content of the cell that
   * is in the same column as the input element.
   * @param {FormFieldElement} element
   * @returns {string | null}
   * @private
   */
  private createAutofillFieldTopLabel(element: FormFieldElement): string | null {
    const tableDataElement = element.closest("td");
    if (!tableDataElement) {
      return null;
    }

    const tableDataElementIndex = tableDataElement.cellIndex;
    if (tableDataElementIndex < 0) {
      return null;
    }

    const parentSiblingTableRowElement = tableDataElement.closest("tr")
      ?.previousElementSibling as HTMLTableRowElement;

    return parentSiblingTableRowElement?.cells?.length > tableDataElementIndex
      ? this.getTextContentFromElement(parentSiblingTableRowElement.cells[tableDataElementIndex])
      : null;
  }

  /**
   * Checks whether any of an element's descendants are form fields.
   */
  private containsChildField(element: Node): boolean {
    if (nodeIsElement(element)) {
      const fields = AutoFillConstants.FieldElements.join(", ");
      return !!element.querySelector(fields);
    } else {
      return false;
    }
  }

  /**
   * Check if the element's tag indicates that a transition to a new section of the
   * page is occurring. If so, we should not use the element or its children in order
   * to get autofill context for the previous element.
   * @param {HTMLElement} currentElement
   * @returns {boolean}
   * @private
   */
  private isNewSectionElement(currentElement: HTMLElement | Node): boolean {
    if (!currentElement) {
      return true;
    }

    const transitionalElementTagsSet = new Set([
      "html",
      "body",
      "button",
      "form",
      "head",
      "iframe",
      "input",
      "option",
      "script",
      "select",
      "table",
      "textarea",
    ]);
    return (
      "tagName" in currentElement &&
      transitionalElementTagsSet.has(currentElement.tagName.toLowerCase())
    );
  }

  /**
   * Gets the text content from a passed element, regardless of whether it is a
   * text node, an element node or an HTMLElement.
   * @param {Node | HTMLElement} element
   * @returns {string}
   * @private
   */
  private getTextContentFromElement(element: Node | HTMLElement): string | null {
    if (element.nodeType === Node.TEXT_NODE) {
      const nodeValue = element.nodeValue;
      if (nodeValue === null) {
        return null;
      }
      return this.trimAndRemoveNonPrintableText(nodeValue);
    }

    const textContentOrInnerText = element.textContent || (element as HTMLElement).innerText;
    if (textContentOrInnerText === null) {
      return null;
    }
    return this.trimAndRemoveNonPrintableText(textContentOrInnerText);
  }

  /**
   * Removes non-printable characters from the passed text
   * content and trims leading and trailing whitespace.
   * @param {string} textContent
   * @returns {string}
   * @private
   */
  private trimAndRemoveNonPrintableText(textContent: string): string {
    return (textContent || "")
      .replace(/\p{C}+|\s+/gu, " ") // Strip out non-printable characters and replace multiple spaces with a single space
      .trim(); // Trim leading and trailing whitespace
  }

  /**
   * Get the text content from the previous siblings of the element. If
   * no text content is found, recursively get the text content from the
   * previous siblings of the parent element.
   * @param {FormFieldElement} element
   * @returns {string[]}
   * @private
   */
  private recursivelyGetTextFromPreviousSiblings(element: Node | HTMLElement): string[] {
    const textContentItems: string[] = [];
    let currentElement: Node | HTMLElement | null = element;
    while (currentElement !== null && currentElement.previousSibling !== null) {
      // Ensure we are capturing text content from nodes and elements.
      currentElement = currentElement.previousSibling;

      if (this.isNewSectionElement(currentElement)) {
        return textContentItems;
      }

      if (this.containsChildField(currentElement)) {
        return textContentItems;
      }

      const textContent = this.getTextContentFromElement(currentElement);
      if (textContent) {
        textContentItems.push(textContent);
      }
    }

    if (currentElement === null || textContentItems.length > 0) {
      return textContentItems;
    }

    // Prioritize capturing text content from elements rather than nodes.
    const parent =
      currentElement.parentElement !== null
        ? currentElement.parentElement
        : currentElement.parentNode;
    if (parent === null) {
      return textContentItems;
    }
    currentElement = parent;

    let siblingElement: ChildNode | Element | null = nodeIsElement(currentElement)
      ? currentElement.previousElementSibling
      : currentElement.previousSibling;
    while (
      siblingElement !== null &&
      siblingElement.lastChild !== null &&
      !this.isNewSectionElement(siblingElement as Node) &&
      !this.containsChildField(siblingElement)
    ) {
      siblingElement = siblingElement.lastChild;
    }

    if (
      siblingElement === null ||
      this.isNewSectionElement(siblingElement) ||
      this.containsChildField(siblingElement)
    ) {
      return textContentItems;
    }

    const siblingTextContent = this.getTextContentFromElement(siblingElement);
    if (siblingTextContent) {
      textContentItems.push(siblingTextContent);
      return textContentItems;
    }

    return this.recursivelyGetTextFromPreviousSiblings(siblingElement);
  }

  /**
   * Gets the value of the element. If the element is a checkbox, returns a checkmark if the
   * checkbox is checked, or an empty string if it is not checked. If the element is a hidden
   * input, returns the value of the input if it is less than 254 characters, or a truncated
   * value if it is longer than 254 characters.
   * @param {FormFieldElement} element
   * @returns {string}
   * @private
   */
  private getElementValue(element: FormFieldElement): string {
    if (!elementIsFillableFormField(element)) {
      const spanTextContent = element.textContent || element.innerText;
      return spanTextContent || "";
    }

    const elementValue = element.value || "";
    const elementType = String(element.type).toLowerCase();
    if ("checked" in element && elementType === "checkbox") {
      return element.checked ? "✓" : "";
    }

    if (elementType === "hidden") {
      const inputValueMaxLength = 254;

      return elementValue.length > inputValueMaxLength
        ? `${elementValue.substring(0, inputValueMaxLength)}...SNIPPED`
        : elementValue;
    }

    return elementValue;
  }

  /**
   * Captures the `data-*` attribute metadata to help with validating the autofill data.
   *
   * @param element - The form field element to capture the `data-*` attribute metadata from
   */
  private getDataSetValues(element: ElementWithOpId<FormFieldElement>): string {
    let datasetValues = "";
    const dataset = element.dataset;
    for (const key in dataset) {
      datasetValues += `${key}: ${dataset[key]}, `;
    }

    return datasetValues;
  }

  /**
   * Get the options from a select element and return them as an array
   * of arrays indicating the select element option text and value.
   * @param {HTMLSelectElement} element
   * @returns {{options: (string | null)[][]}}
   * @private
   */
  private getSelectElementOptions(element: HTMLSelectElement): { options: (string | null)[][] } {
    const options = Array.from(element.options).map((option) => {
      const optionText = option.text
        ? String(option.text)
            .toLowerCase()
            .replace(/[\s~`!@$%^&#*()\-_+=:;'"[\]|\\,<.>?]/gm, "") // Remove whitespace and punctuation
        : null;

      return [optionText, option.value];
    });

    return { options };
  }

  /**
   * Queries all potential form and field elements from the DOM and returns
   * a collection of form and field elements. Leverages the TreeWalker API
   * to deep query Shadow DOM elements.
   */
  private queryAutofillFormAndFieldElements(): {
    formElements: HTMLFormElement[];
    formFieldElements: FormFieldElement[];
  } {
    const formElements: HTMLFormElement[] = [];
    const formFieldElements: FormFieldElement[] = [];

    // The collection walk is the only enrollment path for hosts that predate the observer.
    const {
      elements: queriedElements,
      unresolvedHosts,
      skippedRootless,
    } = this.domQueryService.queryWithUnresolvedShadowHosts<HTMLElement>(
      globalThis.document.documentElement,
      (element: Element) => {
        if (elementIsFormElement(element)) {
          formElements.push(element);
          return true;
        }

        if (this.isElementFormFieldElement(element)) {
          formFieldElements.push(element as FormFieldElement);
          return true;
        }

        return false;
      },
      this.mutationObserver,
      true,
    );

    this.shadowTracker.reconcileFromScan(unresolvedHosts);
    this.walkSkippedRootless = skippedRootless;
    this.scheduleRootlessRecheck();

    if (formElements.length || formFieldElements.length) {
      return { formElements, formFieldElements };
    }

    for (let index = 0; index < queriedElements.length; index++) {
      const element = queriedElements[index];
      if (elementIsFormElement(element)) {
        formElements.push(element);
        continue;
      }

      if (this.isElementFormFieldElement(element)) {
        formFieldElements.push(element);
      }
    }

    return { formElements, formFieldElements };
  }

  /**
   * A walk that skipped elements is followed by one complete walk after the page settles, so a
   * closed root attached meanwhile is not lost once mutations stop. Each walk pushes it back.
   */
  private scheduleRootlessRecheck(): void {
    this.cancelRootlessRecheck();
    if (!this.walkSkippedRootless || !this.isMonitoring) {
      return;
    }
    const delay = Math.max(
      this.rootlessRecheckQuietMs,
      this.lastRootlessRecheckAt + this.rootlessRecheckIntervalMs - performance.now(),
    );
    this.rootlessRecheckTimeout = setTimeout(() => {
      this.rootlessRecheckTimeout = null;
      this.lastRootlessRecheckAt = performance.now();
      this.domQueryService.forgetRootlessElements();
      this.requirePageDetailsUpdate();
      this.updateAutofillElementsAfterMutation();
    }, delay);
  }

  private cancelRootlessRecheck(): void {
    if (this.rootlessRecheckTimeout !== null) {
      globalThis.clearTimeout(this.rootlessRecheckTimeout);
      this.rootlessRecheckTimeout = null;
    }
  }

  /**
   * Checks if the passed node is a form field element. Mirrors the filter used
   * by the heuristic collection pass: excludes ignored input types and
   * `data-bwignore` elements.
   * @param element the element to check.
   * @returns whether the element is a form field element.
   */
  isElementFormFieldElement(element: Element): boolean {
    const nodeTagName = element.tagName.toLowerCase();

    const nodeIsSpanElementWithAutofillAttribute =
      this.honorBitwardenAutofillAttribute &&
      nodeTagName === "span" &&
      element.hasAttribute("data-bwautofill");
    if (nodeIsSpanElementWithAutofillAttribute) {
      return true;
    }

    const nodeHasBwIgnoreAttribute =
      this.honorBitwardenIgnoreAttribute && element.hasAttribute("data-bwignore");
    const nodeIsValidInputElement =
      nodeTagName === "input" && !this.ignoredInputTypes.has((element as HTMLInputElement).type);
    if (nodeIsValidInputElement && !nodeHasBwIgnoreAttribute) {
      return true;
    }

    return this.nonInputFormFieldTags.has(nodeTagName) && !nodeHasBwIgnoreAttribute;
  }

  private setupInitialTopLayerListeners = () => {
    const unownedTopLayerItems = this.autofillOverlayContentService?.getUnownedTopLayerItems(true);

    if (unownedTopLayerItems?.length) {
      for (const unownedElement of unownedTopLayerItems) {
        if (this.shouldListenToTopLayerCandidate(unownedElement)) {
          this.setupTopLayerCandidateListener(unownedElement);
        }
      }
    }
  };

  private get hasPendingWork(): boolean {
    return (
      this.pendingAttributeMutations.size > 0 ||
      this.pendingTopLayerTargets.size > 0 ||
      this.pendingChildListUpdate
    );
  }

  /**
   * Handles observed DOM mutations and identifies if a mutation is related to
   * an autofill element. If so, it will update the autofill element data.
   * @param {MutationRecord[]} mutations
   * @private
   */
  private handleMutationObserverMutation = (mutations: MutationRecord[]) => {
    if (this.currentLocationHref !== globalThis.location.href) {
      this.handleWindowLocationMutation();

      return;
    }

    // Throttled; runs every wake so detached nodes are reclaimed even when no drain is scheduled.
    this.purgeDetachedNodesIfDue();

    const hasMutationsInShadowRoot = this.domQueryService.checkMutationsInShadowRoots(mutations);

    if (hasMutationsInShadowRoot) {
      this.debouncedRequirePageDetailsUpdate();
    }

    // New-shadow-root detection only runs when a batch actually added nodes;
    // attribute/character-data mutations can't introduce shadow roots.
    const hasAddedNodes = mutations.some((m) => (m.addedNodes?.length ?? 0) > 0);
    if (hasAddedNodes) {
      this.shadowTracker.noteAddedNodes(mutations);
    }

    // Drain only when idle AND this batch added work; no-op drains are pure overhead.
    const queueWasIdle = !this.hasPendingWork;

    for (const mutation of mutations) {
      if (mutation.type === "attributes") {
        if (!nodeIsElement(mutation.target)) {
          continue;
        }
        const attributeName = mutation.attributeName?.toLowerCase();
        if (!attributeName) {
          continue;
        }
        const target = mutation.target;
        let attributeNames = this.pendingAttributeMutations.get(target);
        if (!attributeNames) {
          attributeNames = new Set();
          this.pendingAttributeMutations.set(target, attributeNames);
        }
        attributeNames.add(attributeName);
        if (this.isPopoverAttribute(attributeName)) {
          this.pendingTopLayerTargets.add(target);
        }
      } else if (mutation.type === "childList") {
        // Gate the noFieldsFound-invalidating flag; skip the walk once it's set.
        if (!this.pendingChildListUpdate && this.mutationAddsOrRemovesFormField(mutation)) {
          this.pendingChildListUpdate = true;
        }
        for (const node of mutation.addedNodes ?? []) {
          if (!nodeIsElement(node)) {
            continue;
          }
          if (this.shouldListenToTopLayerCandidate(node)) {
            this.pendingTopLayerTargets.add(node);
          }
          // A popover or dialog nested under a non-candidate added node is still promoted to
          // the top layer, so it can obscure the inline menu. The added node itself is the only
          // thing checked above, so walk its descendants to register nested candidates too.
          for (const descendant of node.querySelectorAll("[popover], dialog")) {
            if (this.shouldListenToTopLayerCandidate(descendant)) {
              this.pendingTopLayerTargets.add(descendant);
            }
          }
        }
      }
    }

    if (queueWasIdle && this.hasPendingWork) {
      requestIdleCallbackPolyfill(this.processMutations, { timeout: 500 });
    }
  };

  /**
   * Handles a mutation to the window location. Clears the autofill elements
   * and updates the autofill elements after a timeout.
   * @private
   */
  private handleWindowLocationMutation() {
    this.currentLocationHref = globalThis.location.href;

    this.domRecentlyMutated = true;
    if (this.autofillOverlayContentService) {
      this.autofillOverlayContentService.pageDetailsUpdateRequired = true;
      this.autofillOverlayContentService.clearUserFilledFields();
      void this.sendExtensionMessage("closeAutofillInlineMenu", { forceCloseInlineMenu: true });
    }
    this.noFieldsFound = false;

    // Targeting rules are URL-scoped and gated by user/feature state at fetch
    // time; the new URL must re-fetch to pick up rule and gate changes.
    this.pageTargetingRules = undefined;
    this.ruleFailureFallback = undefined;
    this.ruleQualificationResult = undefined;
    this.resolvedFields = false;

    this.clearFieldCache();

    // Reset shadow root tracking on navigation
    this.domQueryService.resetObservedShadowRoots();
    this.shadowTracker.reset();

    this.updateAutofillElementsAfterMutation();
  }

  private processMutations = () => {
    // Swap first so reentrant mutations during processing land in fresh structures
    // and drain on the next cycle, mirroring the queue-swap the previous design relied on.
    const drainingAttributeMutations = this.pendingAttributeMutations;
    const drainingTopLayer = this.pendingTopLayerTargets;
    const childListNeeded = this.pendingChildListUpdate;
    this.pendingAttributeMutations = new Map();
    this.pendingTopLayerTargets = new Set();
    this.pendingChildListUpdate = false;

    // Drain-time purge: throttled, so this only does work when the window elapsed since the wake-purge.
    this.purgeDetachedNodesIfDue();

    if (drainingAttributeMutations.size === 0 && drainingTopLayer.size === 0 && !childListNeeded) {
      return;
    }

    requestIdleCallbackPolyfill(
      () => {
        for (const element of drainingTopLayer) {
          this.setupTopLayerCandidateListener(element);
        }
        if (childListNeeded) {
          // Full rebuild re-reads every attribute, so the per-attribute path is redundant here.
          this.requirePageDetailsUpdate();
        } else {
          for (const [target, attributeNames] of drainingAttributeMutations) {
            for (const attributeName of attributeNames) {
              this.applyAttributeMutation(target, attributeName);
            }
          }
        }

        if (this.domRecentlyMutated) {
          this.updateAutofillElementsAfterMutation();
        }
      },
      { timeout: 500 },
    );
  };

  private applyAttributeMutation(target: Element, attributeName: string): void {
    if (!target.isConnected) {
      return;
    }
    const form = this._autofillFormElements.get(target as ElementWithOpId<HTMLFormElement>);
    if (form) {
      this.updateAutofillFormElementData(
        attributeName,
        target as ElementWithOpId<HTMLFormElement>,
        form,
      );
      return;
    }
    const field = this.autofillFieldElements.get(target as ElementWithOpId<FormFieldElement>);
    if (field) {
      this.updateAutofillFieldElementData(
        attributeName,
        target as ElementWithOpId<FormFieldElement>,
        field,
      );
    }
  }

  // One sweep per throttle window; -Infinity start lets the first call always run.
  private purgeDetachedNodesIfDue(): void {
    const now = performance.now();
    if (now - this.lastDetachedPurgeAt < this.detachedPurgeThrottleMs) {
      return;
    }
    this.lastDetachedPurgeAt = now;
    this.purgeDetachedFieldMetadata();
    this.domQueryService.purgeDetachedShadowRoots();
  }

  private purgeDetachedFieldMetadata(): void {
    for (const formElement of this._autofillFormElements.keys()) {
      if (!formElement.isConnected) {
        this._autofillFormElements.delete(formElement);
      }
    }
    for (const fieldElement of this.autofillFieldElements.keys()) {
      if (!fieldElement.isConnected) {
        this.autofillFieldElements.delete(fieldElement);
      }
    }
    for (const [opid, fieldElement] of this.autofillFieldsByOpid) {
      if (!fieldElement.isConnected) {
        this.autofillFieldsByOpid.delete(opid);
      }
    }
  }

  // Flag-only. Callers schedule explicitly so the rebuild funnel stays narrow.
  private requirePageDetailsUpdate() {
    this.domRecentlyMutated = true;
    if (this.autofillOverlayContentService) {
      this.autofillOverlayContentService.pageDetailsUpdateRequired = true;
    }
    this.noFieldsFound = false;
  }

  private debouncedRequirePageDetailsUpdate = debounce(() => {
    this.requirePageDetailsUpdate();
    this.updateAutofillElementsAfterMutation();
  }, this.shadowDomCheckDebounceMs);

  private mutationAddsOrRemovesFormField(mutation: MutationRecord): boolean {
    return (
      this.nodeListContainsFormField(mutation.addedNodes) ||
      this.nodeListContainsFormField(mutation.removedNodes)
    );
  }

  private nodeListContainsFormField(nodes: NodeList | undefined): boolean {
    if (!nodes) {
      return false;
    }
    for (const node of nodes) {
      if (!nodeIsElement(node)) {
        continue;
      }
      if (
        node.matches(this.formFieldQueryString) ||
        node.querySelector(this.formFieldQueryString) !== null
      ) {
        return true;
      }
    }
    return false;
  }

  private setupTopLayerCandidateListener = (element: Element) => {
    const overlayService = this.autofillOverlayContentService;
    if (overlayService !== undefined) {
      if (!overlayService.isElementInlineMenu(element)) {
        if (!this.topLayerListenedElements.has(element)) {
          this.topLayerListenedElements.add(element);
          const toggleListener = (event: Event) => {
            if ((event as ToggleEvent).newState === "open") {
              // Add a slight delay (but faster than a user's reaction), to ensure the layer
              // positioning happens after any triggered toggle has completed.
              setTimeout(() => {
                overlayService.refreshMenuLayerPosition();
              }, 100);
            }
          };
          element.addEventListener("toggle", toggleListener);
        }
        overlayService.refreshMenuLayerPosition();
      }
    }
  };

  private isPopoverAttribute = (attr: string | null) => {
    const popoverAttributes = new Set(["popover", "popovertarget", "popovertargetaction"]);

    return attr && popoverAttributes.has(attr.toLowerCase());
  };

  private shouldListenToTopLayerCandidate = (element: Element) => {
    return (
      // Excluded by element identity, since Firefox renders the inline menu as plain `div`s
      !this.autofillOverlayContentService?.isElementInlineMenu(element) &&
      (element.tagName === "DIALOG" ||
        Array.from(element.attributes || []).some((attribute) =>
          this.isPopoverAttribute(attribute.name),
        ))
    );
  };

  /**
   * Updates the autofill elements after a DOM mutation has occurred.
   * Uses adaptive debouncing - extends timeout if DOM is "hot" (rapid mutations).
   * This prevents premature collection during loading spinners or SPA transitions.
   * @private
   */
  private updateAutofillElementsAfterMutation() {
    if (this.updateAfterMutationIdleCallback !== null) {
      cancelIdleCallbackPolyfill(this.updateAfterMutationIdleCallback);
      this.updateAfterMutationIdleCallback = null;
    }

    const now = Date.now();
    const timeSinceLastMutation = now - this.lastMutationTimestamp;
    this.lastMutationTimestamp = now;

    // Check if mutations are occurring rapidly (DOM is still "hot")
    if (timeSinceLastMutation < this.mutationCooldownMs) {
      this.mutationBurstCount++;
    } else {
      this.mutationBurstCount = 0;
    }

    // Calculate adaptive timeout based on mutation frequency
    // If DOM is "hot" (mutations occurring rapidly), extend the wait time
    let adaptiveTimeout = this.updateAfterMutationTimeout;
    if (this.mutationBurstCount > 0) {
      // Extend timeout proportionally to mutation frequency, up to max wait time
      const extensionMs = Math.min(
        this.mutationBurstCount * this.mutationCooldownMs,
        this.maxMutationWaitMs - this.updateAfterMutationTimeout,
      );
      adaptiveTimeout = this.updateAfterMutationTimeout + extensionMs;
    }

    this.updateAfterMutationIdleCallback = requestIdleCallbackPolyfill(
      this.getPageDetails.bind(this),
      { timeout: adaptiveTimeout },
    );
  }

  /**
   * Updates the autofill form element data based on the passed attribute name.
   * @param {string} attributeName
   * @param {ElementWithOpId<HTMLFormElement>} element
   * @param {AutofillForm} dataTarget
   * @private
   */
  private updateAutofillFormElementData(
    attributeName: string,
    element: ElementWithOpId<HTMLFormElement>,
    dataTarget: AutofillForm,
  ) {
    const updateAttribute = (dataTargetKey: string) => {
      this.updateAutofillDataAttribute({ element, attributeName, dataTarget, dataTargetKey });
    };
    const updateActions: Record<string, CallableFunction> = {
      action: () => {
        const actionUrl = this.getFormActionAttribute(element);
        if (actionUrl !== null) {
          dataTarget.htmlAction = actionUrl;
        }
      },
      name: () => updateAttribute("htmlName"),
      id: () => updateAttribute("htmlID"),
      // Note: `class` is intentionally omitted — it is excluded from the
      // MutationObserver attributeFilter to avoid callback storms on dynamic pages.
      // htmlClass is refreshed on the next full page-detail collection.
      method: () => updateAttribute("htmlMethod"),
    };

    if (!updateActions[attributeName]) {
      return;
    }

    updateActions[attributeName]();
    if (this._autofillFormElements.has(element)) {
      this._autofillFormElements.set(element, dataTarget);
    }
  }

  /**
   * Updates the autofill field element data based on the passed attribute name.
   *
   * @param {string} attributeName
   * @param {ElementWithOpId<FormFieldElement>} element
   * @param {AutofillField} dataTarget
   */
  private updateAutofillFieldElementData(
    attributeName: string,
    element: ElementWithOpId<FormFieldElement>,
    dataTarget: AutofillField,
  ) {
    const updateAttribute = (dataTargetKey: string) => {
      this.updateAutofillDataAttribute({ element, attributeName, dataTarget, dataTargetKey });
    };
    const updateActions: Record<string, CallableFunction> = {
      "aria-describedby": () => updateAttribute(AUTOFILL_ATTRIBUTES.ARIA_DESCRIBEDBY),
      "aria-label": () => updateAttribute("label-aria"),
      "aria-labelledby": () => updateAttribute(AUTOFILL_ATTRIBUTES.ARIA_LABELLEDBY),
      "aria-hidden": () =>
        (dataTarget["aria-hidden"] = this.getAttributeBoolean(
          element,
          AUTOFILL_ATTRIBUTES.ARIA_HIDDEN,
          true,
        )),
      "aria-disabled": () =>
        (dataTarget["aria-disabled"] = this.getAttributeBoolean(
          element,
          AUTOFILL_ATTRIBUTES.ARIA_DISABLED,
          true,
        )),
      "aria-haspopup": () =>
        (dataTarget["aria-haspopup"] = this.getAttributeBoolean(
          element,
          AUTOFILL_ATTRIBUTES.ARIA_HASPOPUP,
          true,
        )),
      autocomplete: () => (dataTarget.autoCompleteType = this.getAutoCompleteAttribute(element)),
      autocompletetype: () =>
        (dataTarget.autoCompleteType = this.getAutoCompleteAttribute(element)),
      "x-autocompletetype": () =>
        (dataTarget.autoCompleteType = this.getAutoCompleteAttribute(element)),
      class: () => updateAttribute("htmlClass"),
      checked: () =>
        (dataTarget.checked = this.getAttributeBoolean(element, AUTOFILL_ATTRIBUTES.CHECKED)),
      "data-label": () => updateAttribute("label-data"),
      "data-stripe": () => updateAttribute(AUTOFILL_ATTRIBUTES.DATA_STRIPE),
      disabled: () =>
        (dataTarget.disabled = this.getAttributeBoolean(element, AUTOFILL_ATTRIBUTES.DISABLED)),
      id: () => updateAttribute("htmlID"),
      maxlength: () => (dataTarget.maxLength = this.getAutofillFieldMaxLength(element)),
      name: () => updateAttribute("htmlName"),
      placeholder: () => updateAttribute(AUTOFILL_ATTRIBUTES.PLACEHOLDER),
      readonly: () =>
        (dataTarget.readonly = this.getAttributeBoolean(element, AUTOFILL_ATTRIBUTES.READONLY)),
      rel: () => updateAttribute(AUTOFILL_ATTRIBUTES.REL),
      tabindex: () => updateAttribute(AUTOFILL_ATTRIBUTES.TABINDEX),
      title: () => updateAttribute(AUTOFILL_ATTRIBUTES.TITLE),
      type: () => (dataTarget.type = this.getAttributeLowerCase(element, AUTOFILL_ATTRIBUTES.TYPE)),
    };

    if (!updateActions[attributeName]) {
      return;
    }

    updateActions[attributeName]();

    if (this.autofillFieldElements.has(element)) {
      this.autofillFieldElements.set(element, dataTarget);
    }
  }

  /**
   * Gets the attribute value for the passed element, and returns it. If the dataTarget
   * and dataTargetKey are passed, it will set the value of the dataTarget[dataTargetKey].
   * @param UpdateAutofillDataAttributeParams
   * @returns {string}
   * @private
   */
  private updateAutofillDataAttribute({
    element,
    attributeName,
    dataTarget,
    dataTargetKey,
  }: UpdateAutofillDataAttributeParams) {
    const attributeValue = this.getPropertyOrAttribute(element, attributeName);
    if (dataTarget && dataTargetKey) {
      dataTarget[dataTargetKey] = attributeValue;
    }

    return attributeValue;
  }

  /**
   * Handles observed form field elements that are not viewable in the viewport.
   * Will re-evaluate the visibility of the element and set up the autofill
   * overlay listeners on the field if it is viewable.
   *
   * @param entries - The entries observed by the IntersectionObserver
   */
  private handleFormElementIntersection = async (entries: IntersectionObserverEntry[]) => {
    for (let entryIndex = 0; entryIndex < entries.length; entryIndex++) {
      const entry = entries[entryIndex];
      const formFieldElement = entry.target as ElementWithOpId<FormFieldElement>;
      if (this.elementInitializingIntersectionObserver.has(formFieldElement)) {
        this.elementInitializingIntersectionObserver.delete(formFieldElement);
        continue;
      }

      const cachedAutofillFieldElement = this.autofillFieldElements.get(formFieldElement);
      if (!cachedAutofillFieldElement) {
        this.intersectionObserver.unobserve(entry.target);
        continue;
      }

      const isViewable = await this.domElementVisibilityService.isElementViewable(formFieldElement);
      if (!isViewable) {
        continue;
      }

      cachedAutofillFieldElement.viewable = true;
      this.setupOverlayOnField(formFieldElement, cachedAutofillFieldElement);

      this.intersectionObserver.unobserve(entry.target);
    }
  };

  /**
   * Handles the end of an opacity transition. Re-evaluates the visibility of non-viewable
   * fields within the transitioned element, as a field collected while fading in will not
   * trigger the IntersectionObserver once it becomes visible.
   *
   * @param event - The transitionend event
   */
  private handleOpacityTransitionEnd = async (event: TransitionEvent) => {
    const target = event.target;
    if (event.propertyName !== "opacity" || !(target instanceof Element)) {
      return;
    }

    for (const [formFieldElement, autofillField] of this.autofillFieldElements) {
      if (
        autofillField.viewable ||
        !target.contains(formFieldElement) ||
        !(await this.domElementVisibilityService.isElementViewable(formFieldElement))
      ) {
        continue;
      }

      autofillField.viewable = true;
      this.setupOverlayOnField(formFieldElement, autofillField);

      this.intersectionObserver.unobserve(formFieldElement);
    }
  };

  /**
   * Iterates over all cached field elements and sets up the inline menu listeners on each field.
   *
   * @param pageDetails - The page details to use for the inline menu listeners
   */
  private setupOverlayListeners(pageDetails: AutofillPageDetails) {
    if (this.autofillOverlayContentService) {
      this.autofillFieldElements.forEach((autofillField, formFieldElement) => {
        this.setupOverlayOnField(formFieldElement, autofillField, pageDetails);
      });
    }
  }

  /**
   * Sets up the inline menu listener on the passed field element.
   * Debounced per-element to prevent excessive setup/teardown during rapid DOM changes.
   *
   * @param formFieldElement - The form field element to set up the inline menu listener on
   * @param autofillField - The metadata for the form field
   * @param pageDetails - The page details to use for the inline menu listeners
   */
  private setupOverlayOnField(
    formFieldElement: ElementWithOpId<FormFieldElement>,
    autofillField: AutofillField,
    pageDetails?: AutofillPageDetails,
  ) {
    if (!this.autofillOverlayContentService) {
      return;
    }

    // Check if there's already a pending debounce for this element
    const existingTimeout = this.pendingOverlaySetup.get(formFieldElement);
    const shouldExecuteImmediately = !existingTimeout;

    // Cancel any pending setup for this element
    if (existingTimeout) {
      globalThis.clearTimeout(existingTimeout);
    }

    // Execute immediately on first call (leading edge), then debounce subsequent calls
    if (shouldExecuteImmediately) {
      this.executeOverlaySetup(formFieldElement, autofillField, pageDetails);
    }

    // Set up debounce timeout that clears the tracking after the delay
    // This allows the next call after the delay to execute immediately again
    const timeoutId = globalThis.setTimeout(() => {
      this.pendingOverlaySetup.delete(formFieldElement);
    }, this.overlaySetupDelayMs);

    this.pendingOverlaySetup.set(formFieldElement, timeoutId);
  }

  /**
   * Executes the overlay setup for a form field element.
   *
   * @param formFieldElement - The form field element to set up the inline menu listener on
   * @param autofillField - The metadata for the form field
   * @param pageDetails - The page details to use for the inline menu listeners
   */
  private executeOverlaySetup(
    formFieldElement: ElementWithOpId<FormFieldElement>,
    autofillField: AutofillField,
    pageDetails?: AutofillPageDetails,
  ) {
    // Verify the field is still in the DOM and cached before setup
    if (
      !formFieldElement.isConnected ||
      !this.autofillFieldElements.has(formFieldElement) ||
      !this.autofillOverlayContentService
    ) {
      return;
    }

    const autofillPageDetails =
      pageDetails ||
      this.getFormattedPageDetails(
        this.getFormattedAutofillFormsData(),
        this.getFormattedAutofillFieldsData(),
      );

    void this.autofillOverlayContentService.setupOverlayListeners(
      formFieldElement,
      autofillField,
      autofillPageDetails,
    );
  }

  /**
   * Validates whether a password field is within the document.
   */
  isPasswordFieldWithinDocument(): boolean {
    return (
      this.domQueryService.query<HTMLInputElement>(
        globalThis.document.documentElement,
        `input[type="password"]`,
        (element: Element) => elementIsInputElement(element) && element.type === "password",
      )?.length > 0
    );
  }
}
