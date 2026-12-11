import { Params } from "@angular/router";

/** The `queryParam` namespace the members table mirrors its state under. */
export const MEMBERS_FILTER_NAMESPACE = "members";

/**
 * The plain keys Event Logs links to the members page with. A URL carrying either states what it
 * wants shown, so the remembered view must not be layered over it.
 */
const DEEP_LINK_KEYS: readonly string[] = ["search", "viewEvents"];

/**
 * Whether a URL already states its own view, and so shouldn't have the remembered one applied over
 * it: any `members.*` param, including a page number, or an Event Logs deep link.
 */
export function hasFilterParams(params: Params): boolean {
  return Object.keys(params).some(
    (key) => key.startsWith(`${MEMBERS_FILTER_NAMESPACE}.`) || DEEP_LINK_KEYS.includes(key),
  );
}
