import { SafeProvider, safeProvider } from "@bitwarden/ui-common";
import { ACCESS_INTELLIGENCE_ROUTE } from "@bitwarden/web-vault/app/dirt/access-intelligence/access-intelligence-route.token";

/** Access Intelligence's root-level providers, including every OSS seam it fills. */
export function provideAccessIntelligence(): SafeProvider[] {
  return [
    // Must match the path the commercial `OrganizationsRoutingModule` mounts the page at.
    safeProvider({
      provide: ACCESS_INTELLIGENCE_ROUTE,
      useValue: "access-intelligence",
    }),
  ];
}
