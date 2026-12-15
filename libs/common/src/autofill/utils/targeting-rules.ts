import { SUPPORTED_FORMS_MAP_VERSION } from "../constants";
import {
  FormContent,
  Fragment,
  Pathname,
  TargetingRulesByDomain,
  UserTargetingRules,
} from "../types";

import { punycodeToUnicode } from "./punycode";

type HostRules = TargetingRulesByDomain[string];

/**
 * Finds the host entry for a parsed URL within a single rule set. Lookup tries the exact host,
 * then the non-`www.` host, then the unicode form of a punycode host (with the same `www.`
 * equivalence).
 *
 * @returns `{ found: false }` when the rule set has no entry for the host; otherwise the entry,
 *          which may be `null` (host blocklisted).
 */
function findHostRules(
  rules: TargetingRulesByDomain | null,
  parsedUrl: URL,
): { found: true; hostRules: HostRules } | { found: false } {
  if (!rules || Object.keys(rules).length === 0) {
    return { found: false };
  }

  const candidateHosts = [parsedUrl.host];

  // www subdomain equivalence: if no entry for www.example.com, try example.com
  if (parsedUrl.host.startsWith("www.")) {
    candidateHosts.push(parsedUrl.host.slice(4));
  }

  // If the direct punycode lookup missed, try the unicode form of the host.
  // This handles rule providers that use unicode host keys (e.g. "münchen.de"
  // instead of "xn--mnchen-3ya.de").
  if (parsedUrl.host.includes("xn--")) {
    const unicodeHost = punycodeToUnicode(parsedUrl.host);
    candidateHosts.push(unicodeHost);

    // www subdomain equivalence on the unicode form
    if (unicodeHost.startsWith("www.")) {
      candidateHosts.push(unicodeHost.slice(4));
    }
  }

  for (const host of candidateHosts) {
    const hostRules = rules[host];
    if (hostRules !== undefined) {
      return { found: true, hostRules };
    }
  }

  return { found: false };
}

/**
 * Resolves a single host entry against a parsed URL. The URL resolves to its most specific
 * matching entry, in order: page fragment, page forms, site-wide fragment, then hostname-level
 * forms.
 */
function resolveHostRules(hostRules: HostRules, parsedUrl: URL): FormContent[] | null {
  // Hostname blocklisted (null or empty): suppress autofill on all paths
  if (
    hostRules == null ||
    (!hostRules.forms?.length && !hostRules.pathnames && !hostRules.fragments)
  ) {
    return [];
  }

  const fragment = parsedUrl.hash as Fragment | "";
  let siteWideFragmentForms: FormContent[] | undefined;
  if (fragment && hostRules.fragments != null && fragment in hostRules.fragments) {
    const forms = hostRules.fragments[fragment]?.forms;
    siteWideFragmentForms = forms?.length ? forms : [];
  }

  // Check for pathname-specific rules
  // Fall back to root path `/` to enable checking cases where
  // a rule signals a form that is ONLY on the domain's root page
  const pathname = (parsedUrl.pathname.replace(/\/+$/, "") || "/") as Pathname;
  if (hostRules.pathnames != null && pathname in hostRules.pathnames) {
    const pathnameEntry = hostRules.pathnames[pathname];

    // Pathname blocklisted (null/undefined/empty): suppress autofill on this path
    if (
      pathnameEntry == null ||
      (pathnameEntry.forms == null && !Object.keys(pathnameEntry.fragments ?? {}).length)
    ) {
      return [];
    }

    if (fragment && pathnameEntry.fragments != null && fragment in pathnameEntry.fragments) {
      const forms = pathnameEntry.fragments[fragment]?.forms;
      return forms?.length ? forms : [];
    }

    if (pathnameEntry.forms != null) {
      return pathnameEntry.forms.length ? pathnameEntry.forms : [];
    }

    return siteWideFragmentForms ?? null;
  }

  if (siteWideFragmentForms !== undefined) {
    return siteWideFragmentForms;
  }

  // No pathname-specific rule; fall back to hostname-level forms
  return hostRules.forms?.length ? hostRules.forms : null;
}

/**
 * Determines which targeting rules apply to a URL across ordered rule-set layers. The first
 * layer with an entry for the URL's host (including `www.` and IDN equivalents) is used
 * exclusively for that URL; entries for the same host are never merged across layers. Layers
 * without an entry for the host are skipped.
 *
 * @param layers rule sets in descending precedence
 * @returns `FormContent[]` with entries for targeted fill,
 *          `[]` (empty) if the URL is blocklisted (suppress autofill),
 *          `null` if no rules exist (fall through to heuristics)
 */
export function matchLayeredTargetingRulesForUrl(
  layers: (TargetingRulesByDomain | null)[],
  url: string,
): FormContent[] | null {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return null;
  }

  for (const rules of layers) {
    const lookup = findHostRules(rules, parsedUrl);
    if (lookup.found) {
      return resolveHostRules(lookup.hostRules, parsedUrl);
    }
  }

  // No rules for this host; fall through to heuristics
  return null;
}

/**
 * Pure matcher that determines which targeting rules apply to a URL, given an already-resolved
 * {@link TargetingRulesByDomain} set. A URL resolves to its most specific matching entry, in order:
 * page fragment, page forms, site-wide fragment, then hostname-level forms.
 *
 * @returns `FormContent[]` with entries for targeted fill,
 *          `[]` (empty) if the URL is blocklisted (suppress autofill),
 *          `null` if no rules exist (fall through to heuristics)
 */
export function matchTargetingRulesForUrl(
  rules: TargetingRulesByDomain | null,
  url: string,
): FormContent[] | null {
  return matchLayeredTargetingRulesForUrl([rules], url);
}

/**
 * Returns the host rules of stored user targeting rules when they were validated against the
 * Forms Map version this client supports, or `null` when there are no applicable user rules.
 */
export function getApplicableUserTargetingRules(
  userTargetingRules: UserTargetingRules | null | undefined,
): TargetingRulesByDomain | null {
  if (userTargetingRules?.validatedSchemaVersion !== SUPPORTED_FORMS_MAP_VERSION) {
    return null;
  }

  return userTargetingRules.hosts ?? null;
}
