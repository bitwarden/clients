import { Injectable } from "@angular/core";

/**
 * Whether the desktop renderer can run the WebAuthn ceremonies that account settings need.
 *
 * Both are off today. The renderer is served from `bw-desktop-file://bundle` (or `file://`), so
 * `navigator.credentials.create/get` for the server's relying party ID (the web vault host) fails the
 * WebAuthn RP ID check, and the server would reject a client data origin that is not the web vault.
 * The only WebAuthn path desktop has, the web vault connector iframe used for two-step login, only
 * calls `navigator.credentials.get` and returns no PRF output.
 *
 * Flip these once a create-capable connector (or a native main-process ceremony) exists, so every
 * card gated on them lights up together.
 */
@Injectable({ providedIn: "root" })
export class DesktopWebAuthnCapabilityService {
  /** Registering a new passkey or security key (`navigator.credentials.create` with PRF). */
  readonly credentialCreation: boolean = false;

  /** Asserting an existing passkey to read its PRF output (`navigator.credentials.get` with PRF). */
  readonly prfAssertion: boolean = false;
}
