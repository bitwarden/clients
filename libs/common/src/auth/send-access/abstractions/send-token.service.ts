import { Observable } from "rxjs";

import { SendAccessToken } from "../models/send-access-token";
import { GetSendAccessTokenError } from "../types/get-send-access-token-error.type";
import { SendAccessDomainCredentials } from "../types/send-access-domain-credentials.type";
import { TryGetSendAccessTokenError } from "../types/try-get-send-access-token-error.type";

/**
 * Service to manage send access tokens.
 */
export abstract class SendTokenService {
  /**
   * Attempts to retrieve a {@link SendAccessToken} for the given sendId.
   * If the access token is found in session storage and is not expired, then it returns the token.
   * If the access token found in session storage is expired, then it returns a {@link TryGetSendAccessTokenError} expired error and clears the token from storage so that a subsequent call can attempt to retrieve a new token.
   * If an access token is not found in storage, then it attempts to retrieve it from the server (will succeed for sends that don't require any credentials to view).
   * If the access token is successfully retrieved from the server, then it stores the token in session storage and returns it.
   * If an access token cannot be granted b/c the send requires credentials, then it returns a {@link TryGetSendAccessTokenError} indicating which credentials are required.
   * Any submissions of credentials will be handled by the getSendAccessToken$ method.
   * @param sendId The ID of the send to retrieve the access token for.
   * @returns An observable that emits a SendAccessToken if successful, or a TryGetSendAccessTokenError if not.
   */
  abstract tryGetSendAccessToken$: (
    sendId: string,
  ) => Observable<SendAccessToken | TryGetSendAccessTokenError>;

  /**
   * Retrieves a SendAccessToken for the given sendId using the provided credentials.
   * If the access token is successfully retrieved from the server, it stores the token in session storage and returns it.
   * If the access token cannot be granted due to invalid credentials, it returns a {@link GetSendAccessTokenError}.
   * @param sendId The ID of the send to retrieve the access token for.
   * @param sendAccessCredentials The credentials to use for accessing the send.
   * @returns An observable that emits a SendAccessToken if successful, or a GetSendAccessTokenError if not.
   */
  abstract getSendAccessToken$: (
    sendId: string,
    sendAccessCredentials: SendAccessDomainCredentials,
  ) => Observable<SendAccessToken | GetSendAccessTokenError>;

  /**
   * Clears a send access token from storage.
   */
  abstract invalidateSendAccessToken: (sendId: string) => Promise<void>;
}
