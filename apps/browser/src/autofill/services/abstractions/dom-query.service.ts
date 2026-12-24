export type ShadowRootScanResult = { foundNewRoot: boolean; unresolvedHosts: Set<Element> };

export interface DomQueryService {
  query<T>(
    root: Document | ShadowRoot | Element,
    queryString: string,
    treeWalkerFilter: (element: Element) => boolean,
    mutationObserver?: MutationObserver,
    forceDeepQueryAttempt?: boolean,
  ): T[];
  queryWithUnresolvedShadowHosts<T>(
    root: Document | ShadowRoot | Element,
    treeWalkerFilter: (element: Element) => boolean,
    mutationObserver?: MutationObserver,
    trustRecentMisses?: boolean,
  ): { elements: T[]; unresolvedHosts: Set<Element>; skippedRootless: boolean };
  updatePageContainsShadowDom(): boolean;
  refreshShadowDomStateForUserRequest(): void;
  forgetRootlessElements(): void;
  checkMutationsInShadowRoots(mutations: MutationRecord[]): boolean;
  checkForNewShadowRoots(
    addedElements?: Element[],
    mutationObserver?: MutationObserver,
    retryHosts?: Element[],
  ): ShadowRootScanResult;
  setOwnedShadowHostPredicate(predicate: (host: Element) => boolean): void;
  resetObservedShadowRoots(): void;
  purgeDetachedShadowRoots(): void;
  queryDeepSelector(selector: string): Element | null;
  findIframeCrossing(
    selector: string,
  ): { iframeElement: HTMLIFrameElement; innerSelector: string } | null;
}
