import { PasskeyOpportunity } from "@bitwarden/common/dirt/vault-health/models";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

/**
 * The row's button: "Set up" opens the site's passkey instructions, "Go to site" opens the
 * login's own site when the directory has no instructions for it.
 */
export type PasskeyRowAction = Readonly<{
  kind: "setUp" | "goToSite";
  url: string;
}>;

/** One list row: an opportunity joined to its login, with what the row shows worked out once. */
export type PasskeyListRow = Readonly<{
  /** The cipher id, which is also the opportunity's id. */
  id: string;
  cipher: CipherView;
  name: string;
  /** The username, or the site's hostname when there is none; undefined when neither exists. */
  secondary: string | undefined;
  /** What the row's button does, or undefined when there is nowhere to send the user. */
  action: PasskeyRowAction | undefined;
  folderId: string | null;
  /** Lower-cased name, username and site hostnames, for search. */
  searchText: string;
}>;

/** The list's filter values, keyed as `bit-table-v2` collects them. */
export type PasskeyListFilters = {
  search?: string;
  folder?: string[];
};

const SAFE_PROTOCOLS = new Set(["https:", "http:"]);

function isHttpUrl(value: string | undefined): value is string {
  if (!value) {
    return false;
  }
  try {
    return SAFE_PROTOCOLS.has(new URL(value).protocol);
  } catch {
    return false;
  }
}

function hostnames(cipher: CipherView): string[] {
  return (cipher.login?.uris ?? [])
    .map((loginUri) => (loginUri.uri ? Utils.getHostname(loginUri.uri) : null))
    .filter((host): host is string => !!host);
}

/**
 * What the row's button does: open the site's passkey instructions when the directory has them,
 * otherwise the login's own site, where passkeys are usually added in account settings. Only
 * http(s) links, since the popup launches them. Undefined when there is neither; the row still
 * opens the item.
 */
export function passkeyRowAction(
  opportunity: PasskeyOpportunity,
  cipher: CipherView,
): PasskeyRowAction | undefined {
  if (isHttpUrl(opportunity.instructions)) {
    return { kind: "setUp", url: opportunity.instructions };
  }
  const launchUri = cipher.login?.launchUri;
  return isHttpUrl(launchUri) ? { kind: "goToSite", url: launchUri } : undefined;
}

/**
 * The opportunities that still have a login, as list rows. An opportunity whose login was
 * deleted since the last check drops out here, so the overview count and the page agree.
 */
export function buildPasskeyListRows(
  opportunities: readonly PasskeyOpportunity[],
  ciphers: ReadonlyMap<string, CipherView>,
): PasskeyListRow[] {
  return opportunities.flatMap((opportunity) => {
    const cipher = ciphers.get(opportunity.id);
    if (cipher == null) {
      return [];
    }
    const hosts = hostnames(cipher);
    const username = cipher.login?.username || undefined;
    return [
      {
        id: opportunity.id,
        cipher,
        name: cipher.name ?? "",
        secondary: username ?? hosts[0],
        action: passkeyRowAction(opportunity, cipher),
        folderId: cipher.folderId ?? null,
        searchText: [cipher.name, username, ...hosts].filter(Boolean).join(" ").toLowerCase(),
      },
    ];
  });
}

/** Whether search or a filter narrows the list. */
export function isFilteringPasskeys(filters: PasskeyListFilters): boolean {
  return (filters.search ?? "").trim() !== "" || (filters.folder ?? []).length > 0;
}

/** The list's filter: search over the name, username and site, and the Folder filter. */
export function matchesPasskeyFilters(row: PasskeyListRow, filters: PasskeyListFilters): boolean {
  const search = (filters.search ?? "").trim().toLowerCase();
  if (search !== "" && !row.searchText.includes(search)) {
    return false;
  }
  const folders = filters.folder ?? [];
  return folders.length === 0 || (row.folderId != null && folders.includes(row.folderId));
}

/** Name A to Z with the locale collator, ties broken by the second line. */
export function passkeyComparator(
  collator: Intl.Collator,
): (a: PasskeyListRow, b: PasskeyListRow) => number {
  return (a, b) =>
    collator.compare(a.name, b.name) || collator.compare(a.secondary ?? "", b.secondary ?? "");
}
