import type { PolicyType } from "@bitwarden/sdk-internal";

import { SceneTemplate } from "../scene";

/** See `OrganizationPolicyScene.Request` in the server's util/Seeder/Scenes. */
export type OrganizationPolicyArgs = {
  organizationId: string;
  type: PolicyType;
  enabled: boolean;
  /** The policy's settings. Unset clears them. */
  data?: Record<string, unknown>;
};

/**
 * Turns a policy of an existing organization on or off. The server rejects a policy that needs
 * the single organization policy until that one is on.
 */
export class OrganizationPolicyScene extends SceneTemplate<OrganizationPolicyArgs, null> {
  readonly template = "OrganizationPolicyScene";
}
