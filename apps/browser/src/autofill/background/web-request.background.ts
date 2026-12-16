import {
  catchError,
  distinctUntilChanged,
  filter,
  firstValueFrom,
  map,
  merge,
  Observable,
  of,
  Subject,
  Subscription,
  switchMap,
  take,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { getOptionalUserId } from "@bitwarden/common/auth/services/account.service";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import {
  hasOptedInToHTTPAuthentication,
  isEligibleForHTTPAuthentication,
} from "@bitwarden/common/autofill/utils/http-authentication-eligibility";
import { EventCollectionService, EventType } from "@bitwarden/common/dirt/event-logs";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { isExternalMessage, MessageListener } from "@bitwarden/common/platform/messaging";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { newGuid } from "@bitwarden/guid";

import { BrowserApi } from "../../platform/browser/browser-api";
import { getWebExtSender } from "../../platform/utils/web-ext-sender";
import { windowRemoved$ } from "../rx";
import { CipherUse, FillCipherPolicy } from "../services/abstractions/fill-cipher-policy";
import {
  closeAllHttpAuthenticationPopouts,
  closeHttpAuthenticationPopout,
  HTTP_AUTHENTICATION_SELECTION_RESPONSE_COMMAND,
  isHttpAuthenticationPopoutSender,
  isHttpAuthenticationSelectionResponse,
  openHttpAuthenticationPopout,
} from "../utils/http-authentication-popout";

const webRequestUrlFilter: chrome.webRequest.RequestFilter = {
  urls: ["http://*/*", "https://*/*"],
};

/**
 * Authentication schemes answered from the vault.
 *
 * `ntlm` and `negotiate` are excluded. They negotiate with operating system
 * credentials over a multi-message handshake rather than submitting a single
 * username and password, so answering them with a vault item hands the
 * challenger material the scheme was never meant to carry.
 */
const ANSWERABLE_AUTH_SCHEMES: ReadonlySet<string> = new Set(["basic", "digest"]);

/**
 * Non-navigation request types answered from the vault, and then only when the
 * request comes from the tab's top-level document and that document is the same
 * origin as the challenger.
 *
 * A subresource request is issued without the user acting, so answering one
 * releases a credential for something the user did not ask for. Restricting the
 * list to same-origin requests bounds who receives the credential, and the
 * popout still puts the release in front of the user.
 *
 * `xmlhttprequest` is included because a device administration page is commonly a
 * script application served unauthenticated over a path that raises no challenge,
 * with the first challenge in the protection space raised by the API call the
 * application makes after it loads. Nothing has authenticated that space, so the
 * browser has no cached credential to send preemptively, and the challenge never
 * reaches a navigation.
 *
 * `sub_frame` is excluded. The initiator of a frame request is the embedding
 * page, so a same-origin comparison there attributes the request to a document
 * the user may never have looked at.
 *
 * Passive assets such as images and stylesheets are excluded. They sit in a realm
 * their own page has already authenticated, so a challenge on one is not a first
 * challenge and does not need answering.
 */
const ANSWERABLE_SUBRESOURCE_TYPES: ReadonlySet<string> = new Set<string>(["xmlhttprequest"]);

const DEFAULT_PORT_BY_PROTOCOL: Record<string, number> = {
  "http:": 80,
  "https:": 443,
};

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/** `URL.hostname` brackets IPv6 literals while `challenger.host` does not. */
function normalizeHost(host: string): string {
  return host.replace(/^\[|\]$/g, "").toLowerCase();
}

function challengerIsRequestHost(
  challenger: chrome.webRequest.OnAuthRequiredDetails["challenger"],
  requestUrl: URL,
): boolean {
  if (challenger?.host == null) {
    return false;
  }

  if (normalizeHost(challenger.host) !== normalizeHost(requestUrl.hostname)) {
    return false;
  }

  // The port is compared only when the browser reports a usable one. Firefox
  // reports -1 rather than the scheme's default port, so treating an
  // unreadable value as a mismatch would reject challenges whose host already
  // matches. Proxy challenges, the case this comparison exists to catch, are
  // rejected by `isProxy` before reaching here.
  const challengerPort = Number(challenger.port);
  if (!Number.isInteger(challengerPort) || challengerPort <= 0) {
    return true;
  }

  const requestPort =
    requestUrl.port === ""
      ? DEFAULT_PORT_BY_PROTOCOL[requestUrl.protocol]
      : Number(requestUrl.port);

  return challengerPort === requestPort;
}

/** Fields Firefox supplies on this event that the Chrome typings do not describe. */
interface FirefoxAuthRequiredDetails {
  originUrl?: string;
  documentUrl?: string;
}

/**
 * The origin of the context that issued the request, or null when the browser
 * did not report one.
 *
 * Chrome supplies a bare origin in `initiator`. Firefox instead supplies the
 * full URL of the initiating document in `originUrl`, with `documentUrl` naming
 * the document the resource loads into.
 */
export function getInitiatorOrigin(
  details: chrome.webRequest.OnAuthRequiredDetails,
): string | null {
  const firefoxDetails = details as FirefoxAuthRequiredDetails;
  const initiator = details.initiator ?? firefoxDetails.originUrl ?? firefoxDetails.documentUrl;

  // An opaque initiator serializes as the string "null" and cannot be compared.
  if (initiator == null || initiator === "null") {
    return null;
  }

  return parseUrl(initiator)?.origin ?? null;
}

/**
 * A page can reference any URL as a subresource, and those requests are
 * issued without user action. Only a page the user navigated to, or an
 * `ANSWERABLE_SUBRESOURCE_TYPES` request issued by that page itself, are
 * answered.
 */
function isTopLevelNavigationOrSameOriginSubresource(
  details: chrome.webRequest.OnAuthRequiredDetails,
  requestUrl: URL,
): boolean {
  if (details.type === "main_frame") {
    return true;
  }

  if (!ANSWERABLE_SUBRESOURCE_TYPES.has(details.type)) {
    return false;
  }

  // A subresource is answered only when it comes from the tab's top-level
  // document, which `frameId` 0 identifies. The origin comparison below holds for
  // any same-origin document, including one an unrelated page embedded, because
  // the initiator of that document's own request is the document itself.
  if (details.frameId !== 0) {
    return false;
  }

  return getInitiatorOrigin(details) === requestUrl.origin;
}

/**
 * Decides whether a challenge is one the extension answers from the vault.
 *
 * Every branch fails closed, so a challenge that cannot be attributed with
 * confidence is left for the browser to handle.
 *
 * Note: The user confirms each answer in a popout, and these conditions also bound
 * when that popout opens, since a page can raise challenges without the user acting.
 */
export function shouldAnswerAuthChallenge(
  details: chrome.webRequest.OnAuthRequiredDetails,
): boolean {
  // Note, we do not constrain by the lack of SSL. Responding to insecure
  // HTTP auth challenges carries inherent risk in the response transport.
  // However, this is a common usecase for local networks.
  // FIXME We should consider if this case needs a different UX

  // On a 407 the challenge comes from the proxy while `url` stays the
  // destination, so a credential matched against the destination would be
  // delivered to whoever is proxying the connection.
  if (details.isProxy) {
    return false;
  }

  const scheme = details.scheme?.toLowerCase() ?? "";
  if (!ANSWERABLE_AUTH_SCHEMES.has(scheme)) {
    return false;
  }

  // A request with no owning tab is not something the user is looking at.
  if (details.tabId == null || details.tabId < 0) {
    return false;
  }

  const requestUrl = parseUrl(details.url);
  if (requestUrl == null) {
    return false;
  }

  // The credential is matched against the request URL, so the party issuing the
  // challenge has to be that same host.
  if (!challengerIsRequestHost(details.challenger, requestUrl)) {
    return false;
  }

  return isTopLevelNavigationOrSameOriginSubresource(details, requestUrl);
}

export default class WebRequestBackground {
  private pendingAuthRequests: Set<string> = new Set<string>([]);
  private isFirefox: boolean;
  private isSafari: boolean;
  private listenersRegistered = false;
  private httpAuthenticationAvailableSubscription?: Subscription;
  /** Emits the id of each request that completes or fails while the listeners are registered. */
  private readonly requestEnded$ = new Subject<string>();
  /** Emits when the listeners are removed, so open popouts resolve without credentials. */
  private readonly listenersUnregistered$ = new Subject<void>();

  constructor(
    platformUtilsService: PlatformUtilsService,
    private fillCipherPolicy: FillCipherPolicy,
    private authService: AuthService,
    private accountService: AccountService,
    private readonly webRequest: typeof chrome.webRequest,
    private autofillSettingsService: AutofillSettingsServiceAbstraction,
    private eventCollectionService: EventCollectionService,
    private logService: LogService,
    private messageListener: MessageListener,
  ) {
    this.isFirefox = platformUtilsService.isFirefox();
    this.isSafari = platformUtilsService.isSafari();
  }

  /**
   * Keeps the handler that answers HTTP auth challenges registered only while HTTP authentication
   * is available for the active user. Which logins are offered is checked when a challenge arrives.
   *
   * While registered, `webRequest.onAuthRequired` fires for any request that receives a 401.
   */
  startListening() {
    // Safari does not dispatch `webRequest.onAuthRequired` for HTTP auth challenges,
    // nor support the `blocking`/`asyncBlocking` options needed to answer one, so no
    // listeners are registered there.
    if (this.isSafari) {
      return;
    }

    this.httpAuthenticationAvailableSubscription?.unsubscribe();
    this.httpAuthenticationAvailableSubscription = this.httpAuthenticationAvailable$().subscribe(
      (httpAuthenticationAvailable) => {
        if (httpAuthenticationAvailable) {
          this.registerListeners();
        } else {
          this.unregisterListeners();
        }
      },
    );
  }

  /**
   * Emits `true` only when HTTP authentication is available for the active user.
   *
   * Fails closed: no active user, or an error resolving availability, emits `false`.
   */
  private httpAuthenticationAvailable$(): Observable<boolean> {
    // Availability is resolved inside a `switchMap` on the active account so that an
    // error is caught for that account alone and availability is resolved again on
    // the next account change; catching downstream would end the subscription and
    // leave the listeners unregistered for the life of the background context.
    return this.accountService.activeAccount$.pipe(
      getOptionalUserId,
      switchMap((userId) =>
        userId == null
          ? of(false)
          : this.autofillSettingsService.httpAuthenticationAvailable$.pipe(
              map((available) => available === true),
              catchError(() => of(false)),
            ),
      ),
      catchError(() => of(false)),
      distinctUntilChanged(),
    );
  }

  /**
   * Whether HTTP authentication is available for the active user, and that user is still the
   * given one once availability has been read. Availability follows whichever user is active, so
   * a change of active user during the read would otherwise apply one user's availability to
   * another user's vault.
   *
   * Fails closed on error.
   */
  private async httpAuthenticationAvailableForUser(userId: UserId): Promise<boolean> {
    try {
      const available = await firstValueFrom(this.httpAuthenticationAvailable$());
      const activeUserIdAfterCheck = await firstValueFrom(
        this.accountService.activeAccount$.pipe(getOptionalUserId),
      );

      return available && activeUserIdAfterCheck === userId;
    } catch {
      return false;
    }
  }

  private registerListeners() {
    if (this.listenersRegistered) {
      return;
    }

    this.webRequest.onAuthRequired.addListener(
      this.handleAuthRequired as any,
      webRequestUrlFilter,
      [this.isFirefox ? "blocking" : "asyncBlocking"],
    );
    this.webRequest.onCompleted.addListener(this.completeAuthRequest, webRequestUrlFilter);
    this.webRequest.onErrorOccurred.addListener(this.completeAuthRequest, webRequestUrlFilter);

    this.listenersRegistered = true;
  }

  private unregisterListeners() {
    if (!this.listenersRegistered) {
      return;
    }

    this.webRequest.onAuthRequired.removeListener(this.handleAuthRequired as any);
    this.webRequest.onCompleted.removeListener(this.completeAuthRequest);
    this.webRequest.onErrorOccurred.removeListener(this.completeAuthRequest);
    this.pendingAuthRequests.clear();
    this.listenersUnregistered$.next();

    this.listenersRegistered = false;
  }

  /**
   * Answers an auth challenge on both listener contracts: Chrome's `asyncBlocking`
   * passes a callback, while Firefox, which does not support `asyncBlocking`,
   * passes none and reads the promise this returns under `blocking`.
   */
  private handleAuthRequired = async (
    details: chrome.webRequest.OnAuthRequiredDetails,
    callback?: (response: chrome.webRequest.BlockingResponse) => void,
  ): Promise<chrome.webRequest.BlockingResponse> => {
    const response = await this.getAuthChallengeResponse(details);

    if (callback) {
      callback(response);
    }

    return response;
  };

  /**
   * Resolves to the credentials of the vault login the user selects in the popout, or to an
   * empty response that leaves the challenge to the browser.
   */
  private async getAuthChallengeResponse(
    details: chrome.webRequest.OnAuthRequiredDetails,
  ): Promise<chrome.webRequest.BlockingResponse> {
    if (
      !details.url ||
      this.pendingAuthRequests.has(details.requestId) ||
      !shouldAnswerAuthChallenge(details)
    ) {
      return {};
    }

    this.pendingAuthRequests.add(details.requestId);

    const activeUserId = await firstValueFrom(
      this.accountService.activeAccount$.pipe(getOptionalUserId),
    );

    if (activeUserId == null) {
      return {};
    }

    // Listener removal trails the state it reacts to, so a challenge can arrive
    // after the active account changes to one without HTTP authentication available.
    if (!(await this.httpAuthenticationAvailableForUser(activeUserId))) {
      return {};
    }

    const authStatus = await firstValueFrom(this.authService.authStatusFor$(activeUserId));

    if (authStatus < AuthenticationStatus.Unlocked) {
      return {};
    }

    try {
      const candidates = await this.getCandidateCiphers(details.url, activeUserId);

      if (candidates.length === 0) {
        return {};
      }

      const selectedCipherId = await this.requestCipherSelection(
        details,
        activeUserId,
        candidates.map((candidate) => candidate.id),
      );

      if (selectedCipherId == null) {
        return {};
      }

      // The user, availability, lock state and vault can all change while the popout is open, so
      // each is checked again and the selected login is looked up afresh rather than held,
      // decrypted, for the life of the popout.
      if (!(await this.httpAuthenticationAvailableForUser(activeUserId))) {
        return {};
      }

      const authStatusAfterSelection = await firstValueFrom(
        this.authService.authStatusFor$(activeUserId),
      );

      if (authStatusAfterSelection < AuthenticationStatus.Unlocked) {
        return {};
      }

      const cipher = (await this.getCandidateCiphers(details.url, activeUserId)).find(
        (candidate) => candidate.id === selectedCipherId,
      );
      const username = cipher?.login?.username;
      const password = cipher?.login?.password;

      if (cipher == null || username == null || password == null) {
        return {};
      }

      // The release is recorded before the credential leaves the extension.
      if (!(await this.recordCredentialRelease(cipher))) {
        return {};
      }

      return {
        authCredentials: {
          username,
          password,
        },
      };
    } catch (error) {
      this.logService.error(error);
      return {};
    }
  }

  /**
   * The logins that may be offered for a challenge: those matching the request URL with HTTP
   * authentication turned on in their own settings.
   */
  private async getCandidateCiphers(url: string, userId: UserId): Promise<CipherView[]> {
    const ciphers = await this.fillCipherPolicy.ciphersForUrl(url, userId, CipherUse.AutomaticFill);

    return (ciphers ?? []).filter(
      (cipher) => isEligibleForHTTPAuthentication(cipher) && hasOptedInToHTTPAuthentication(cipher),
    );
  }

  /**
   * Opens a popout listing the offered logins and resolves to the id of the one the user selects.
   * Resolves to null when the user declines or closes the popout, the request ends, the listeners
   * are removed, the user's vault locks, the active account changes to another user, or the popout
   * can't be opened. There is no time limit: neither Chrome nor Firefox expires a challenge held by
   * `onAuthRequired`, so the popout stays open until one of those happens.
   *
   * Any HTTP authentication popout already open is closed first, so only one is open at a time.
   * Only a selection from this session's popout counts, and only for a login that was offered.
   */
  private async requestCipherSelection(
    details: chrome.webRequest.OnAuthRequiredDetails,
    userId: UserId,
    offeredCipherIds: string[],
  ): Promise<string | null> {
    const sessionId = newGuid();
    const offered = new Set(offeredCipherIds);
    const popoutOpenFailed$ = new Subject<void>();
    let popoutWindowId: number | undefined;

    const selection = firstValueFrom(
      merge(
        this.messageListener.messages$(HTTP_AUTHENTICATION_SELECTION_RESPONSE_COMMAND).pipe(
          filter(
            (message) =>
              isExternalMessage(message) &&
              isHttpAuthenticationSelectionResponse(message) &&
              message.sessionId === sessionId &&
              isHttpAuthenticationPopoutSender(getWebExtSender(message)?.url, sessionId),
          ),
          map(({ cipherId }) => (cipherId != null && offered.has(cipherId) ? cipherId : null)),
        ),
        windowRemoved$().pipe(
          filter((windowId) => popoutWindowId != null && windowId === popoutWindowId),
          map((): null => null),
        ),
        this.requestEnded$.pipe(
          filter((requestId) => requestId === details.requestId),
          map((): null => null),
        ),
        this.listenersUnregistered$.pipe(map((): null => null)),
        this.authService.authStatusFor$(userId).pipe(
          filter((authStatus) => authStatus < AuthenticationStatus.Unlocked),
          map((): null => null),
        ),
        this.accountService.activeAccount$.pipe(
          getOptionalUserId,
          filter((activeUserId) => activeUserId !== userId),
          map((): null => null),
        ),
        popoutOpenFailed$.pipe(map((): null => null)),
      ).pipe(
        take(1),
        catchError(() => of(null)),
      ),
      { defaultValue: null },
    );

    try {
      await closeAllHttpAuthenticationPopouts();

      const senderTab = await BrowserApi.getTab(details.tabId);
      popoutWindowId = await openHttpAuthenticationPopout({
        sessionId,
        senderWindowId: senderTab?.windowId,
        requestOrigin: new URL(details.url).origin,
        cipherIds: offeredCipherIds,
      });

      if (popoutWindowId == null) {
        popoutOpenFailed$.next();
      }
    } catch (error) {
      this.logService.error(error);
      popoutOpenFailed$.next();
    }

    try {
      return await selection;
    } finally {
      await closeHttpAuthenticationPopout(sessionId);
    }
  }

  /**
   * Records the release of a cipher's credential to the event log and resolves to
   * whether the release may proceed.
   */
  private async recordCredentialRelease(cipher: CipherView): Promise<boolean> {
    // Event logs are organization audit records, so personal vault ciphers are never
    // recorded and always proceed. An organization cipher whose release cannot be
    // recorded does not proceed.
    if (cipher.organizationId == null) {
      return true;
    }

    try {
      await this.eventCollectionService.collect(EventType.Cipher_ClientHttpAuthReleased, cipher.id);
      return true;
    } catch (error) {
      this.logService.error(
        "Declined an HTTP auth challenge because the credential release could not be recorded.",
        error,
      );
      return false;
    }
  }

  private completeAuthRequest = (details: chrome.webRequest.WebRequestDetails) => {
    this.pendingAuthRequests.delete(details.requestId);
    this.requestEnded$.next(details.requestId);
  };
}
