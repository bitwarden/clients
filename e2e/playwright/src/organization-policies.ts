import { expect, request } from "@playwright/test";

import { IS_DEV_SERVER, WEB_VAULT_URL } from "./server";

/** The server's `Bit.Core.AdminConsole.Enums.PolicyType`, which the public API reads as numbers. */
export const PolicyType = Object.freeze({
  SingleOrg: 3,
  ResetPassword: 8,
} as const);
export type PolicyType = (typeof PolicyType)[keyof typeof PolicyType];

/**
 * Turns on an organization policy through the public API, which the SeederApi cannot do yet.
 *
 * @param apiKey - `SingleOrganizationScene`'s `apiKey`.
 */
export async function enableOrganizationPolicy(
  organizationId: string,
  apiKey: string,
  type: PolicyType,
  data: Record<string, unknown>,
): Promise<void> {
  const api = await request.newContext({ ignoreHTTPSErrors: IS_DEV_SERVER });
  try {
    const token = await api.post(`${WEB_VAULT_URL}/identity/connect/token`, {
      form: {
        grant_type: "client_credentials",
        scope: "api.organization",
        client_id: `organization.${organizationId}`,
        client_secret: apiKey,
      },
    });
    expect(token.ok(), await token.text()).toBe(true);
    const { access_token } = await token.json();

    const policy = await api.put(`${WEB_VAULT_URL}/api/public/policies/${type}`, {
      headers: { Authorization: `Bearer ${access_token}` },
      data: { enabled: true, data },
    });
    expect(policy.ok(), await policy.text()).toBe(true);
  } finally {
    await api.dispose();
  }
}
