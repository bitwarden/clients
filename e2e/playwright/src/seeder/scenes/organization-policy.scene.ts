import { SceneTemplate } from "../scene";

/** The server's `Bit.Core.AdminConsole.Enums.PolicyType`, which the SeederApi reads as numbers. */
export const PolicyType = Object.freeze({
  SingleOrg: 3,
  ResetPassword: 8,
} as const);
export type PolicyType = (typeof PolicyType)[keyof typeof PolicyType];

/** See `OrganizationPolicyScene.Request` in the server's util/Seeder/Scenes. */
export type OrganizationPolicyArgs = {
  organizationId: string;
  type: PolicyType;
  enabled: boolean;
  /** The policy's settings. Unset resets them to the default. */
  data?: Record<string, unknown>;
};

/**
 * Turns a policy of an existing organization on or off. The server rejects a policy that needs
 * the single organization policy until that one is on.
 */
export class OrganizationPolicyScene extends SceneTemplate<OrganizationPolicyArgs, null> {
  readonly template = "OrganizationPolicyScene";
}
