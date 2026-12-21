import { SafeInjectionToken } from "@bitwarden/ui-common";

/**
 * Admin Console path of the commercial Access Intelligence page, relative to `/organizations/{id}`.
 * Injected optionally: an OSS-only build mounts no Access Intelligence page, so nothing provides
 * it and the Admin Console nav leaves the item out.
 */
export const ACCESS_INTELLIGENCE_ROUTE = new SafeInjectionToken<string>("AccessIntelligenceRoute");
