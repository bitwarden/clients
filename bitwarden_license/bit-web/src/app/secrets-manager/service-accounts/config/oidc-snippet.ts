export const OIDC_TOKEN_EXPIRATION_SECONDS = 600;

/** Builds the Kubernetes projected-volume YAML used to mint a workload identity token. */
export function buildProjectedVolumeSnippet(audience: string): string {
  return [
    "volumes:",
    "  - name: sm-oidc-token",
    "    projected:",
    "      sources:",
    "        - serviceAccountToken:",
    `            audience: ${JSON.stringify(audience)}`,
    `            expirationSeconds: ${OIDC_TOKEN_EXPIRATION_SECONDS}`,
    "            path: token",
    "",
  ].join("\n");
}
