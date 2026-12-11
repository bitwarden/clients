/** The route `data` key naming path param values that `RouterLogService` may log as written. */
export const LOGGABLE_ROUTE_PARAMS = "loggableRouteParams";

/**
 * Route `data` listing, per path param of that route, the values `RouterLogService` may log as
 * written. Any other value stays hidden behind its `:param` name.
 *
 * List only values written in code and the same for every user, never ids or user data.
 *
 * @example
 * data: { [LOGGABLE_ROUTE_PARAMS]: { vaultId: NAMED_VAULT_ROUTES } } satisfies LoggableRouteParamsData
 */
export type LoggableRouteParamsData = {
  [LOGGABLE_ROUTE_PARAMS]: Readonly<Record<string, readonly string[]>>;
};
