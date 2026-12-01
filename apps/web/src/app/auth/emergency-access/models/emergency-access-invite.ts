import { isId } from "@bitwarden/common/types/guid";

/**
 * Documents the URL query param contract emitted by the server for emergency access invite
 * links - specifically `EmergencyAccessInvitedViewModel.Url` in the server repo. All values are
 * strings because they originate from a URL query string. The server does not URL-encode `name`.
 */
export interface EmergencyAccessInviteUrlParams {
  /** The emergency access ID. */
  id: string;
  /** The grantor's display name. */
  name: string;
  /** The invited grantee's email address. */
  email: string;
  /** The single-use invite token. */
  token: string;
}

/**
 * Domain object representing one emergency access invite, hydrated from the server's
 * emailed-link query string via {@link fromUrlParams}.
 */
export class EmergencyAccessInvite {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly token: string;

  constructor(data: EmergencyAccessInviteUrlParams) {
    this.id = data.id;
    this.name = data.name;
    this.email = data.email;
    this.token = data.token;
  }

  /**
   * Hydrates an EmergencyAccessInvite from the URL query params of the emailed invite link.
   * Returns null if any param is missing or empty, or if `id` is not a valid ID - callers
   * should treat null as an invalid link.
   *
   * @see {@link EmergencyAccessInviteUrlParams} for the server contract.
   */
  static fromUrlParams(
    params: Record<string, string | undefined> | null,
  ): EmergencyAccessInvite | null {
    if (!isEmergencyAccessInviteUrlParams(params)) {
      return null;
    }
    return new EmergencyAccessInvite({
      id: params.id,
      // The server does not URL-encode `name`, so a space can arrive as `+`.
      name: params.name.replace(/\+/g, " "),
      email: params.email,
      token: params.token,
    });
  }
}

function isEmergencyAccessInviteUrlParams(
  params: Record<string, string | undefined> | null,
): params is Record<string, string | undefined> & EmergencyAccessInviteUrlParams {
  if (params == null) {
    return false;
  }
  const { id, name, email, token } = params;
  return isId(id) && !!name && !!email && !!token;
}
