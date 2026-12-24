import { allowlistMatches, isFeatureAllowedByPolicy } from "./permissions-policy-semantics";
import { ResolvedPermissionsPolicy } from "./types";

/**
 * One frame in the chain. `parent` is null for the top-level frame.
 *
 * - `origin`        — the frame's document origin (ASCII serialization).
 * - `declared`      — the parsed `Permissions-Policy` response header (or empty
 *                     Map when no header was received).
 * - `container`     — the parsed `allow=` attribute from the parent's iframe
 *                     element (or empty Map for the top-level frame, and for
 *                     sub-frames whose iframe element has no `allow=`).
 * - `parent`        — the FrameNode for the parent frame, or null at top level.
 */
export type FrameNode = {
  readonly origin: string;
  readonly declared: ResolvedPermissionsPolicy;
  readonly container: ResolvedPermissionsPolicy;
  readonly parent: FrameNode | null;
};

/**
 * Each document must be allowed to use the feature before it can delegate it.
 * At each boundary the parent's header and the iframe's `allow` attribute apply
 * to the direct child's origin. Only the result carries over to the next frame.
 *
 * @see https://www.w3.org/TR/permissions-policy/#define-inherited-policy-in-container
 */
export function isWebAuthnFeatureAllowedForFrame(frame: FrameNode, feature: string): boolean {
  if (!isFeatureAllowedByPolicy(frame.declared, feature, frame.origin)) {
    return false;
  }

  const parent = frame.parent;
  if (parent == null) {
    return true;
  }

  if (!isFeatureAllowedByPolicy(parent.declared, feature, frame.origin)) {
    return false;
  }

  // WebAuthn defaults to same-origin when the container omits the feature.
  const directive = frame.container.get(feature);
  const delegated =
    directive == null
      ? parent.origin === frame.origin
      : allowlistMatches(directive.allowlist, frame.origin);

  return delegated && isWebAuthnFeatureAllowedForFrame(parent, feature);
}
