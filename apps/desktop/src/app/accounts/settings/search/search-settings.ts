import { SETTINGS_PAGE_GROUPS, getSettingsPage } from "../settings-pages";

import {
  SettingsSearchEntry,
  SettingsSearchTranslate,
  SettingsSearchVisibility,
} from "./settings-search.registry";

/** How strongly a result matched; lower ranks sort first. */
export const SettingsSearchRank = Object.freeze({
  /** The label starts with the query. */
  LabelPrefix: 0,
  /** Every query word appears in the label. */
  LabelContains: 1,
  /** At least one query word only appears in the description, keywords, or page name. */
  Other: 2,
} as const);
export type SettingsSearchRank = (typeof SettingsSearchRank)[keyof typeof SettingsSearchRank];

export interface SettingsSearchResult {
  readonly entry: SettingsSearchEntry;
  readonly rank: SettingsSearchRank;
  /** Translated label, for display. */
  readonly label: string;
}

/** Lower-cases text and strips diacritics so "Résumé" matches "resume". */
export function normalizeSettingsSearchText(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

function tokenize(normalizedQuery: string): string[] {
  return normalizedQuery.split(" ").filter((token) => token.length > 0);
}

/**
 * Finds the visible settings matching `query`. Every query word must appear somewhere in the
 * translated label, description, keywords, or page name (case and diacritic insensitive).
 * Results are ranked label prefix, then label contains, then other matches. Within a rank, rows
 * that need fewer query words matched only through their description come first, so a row whose
 * label or keywords match outranks one that merely mentions the words in its description. Remaining
 * ties keep the order of `entries`.
 */
export function searchSettings(
  entries: readonly SettingsSearchEntry[],
  query: string,
  translate: SettingsSearchTranslate,
  isVisible: SettingsSearchVisibility,
): SettingsSearchResult[] {
  const normalizedQuery = normalizeSettingsSearchText(query);
  const tokens = tokenize(normalizedQuery);
  if (tokens.length === 0) {
    return [];
  }

  const matches: (SettingsSearchResult & { descriptionOnlyTokens: number })[] = [];
  for (const entry of entries) {
    if (!isVisible(entry.id)) {
      continue;
    }

    const label = translate(entry.labelKey);
    const page = getSettingsPage(entry.page);

    const normalizedLabel = normalizeSettingsSearchText(label);
    // Label, keywords, and page names are deliberate search surface; descriptions are prose that
    // mention other features (e.g. "Recommended when using the SSH agent"), so they match weakest.
    const primaryHaystack = [
      normalizedLabel,
      ...(entry.keywords ?? []).map(translate),
      translate(page.labelKey),
      translate(SETTINGS_PAGE_GROUPS[page.group].labelKey),
    ]
      .map(normalizeSettingsSearchText)
      .join("\n");
    const descriptionHaystack = entry.descriptionKey
      ? normalizeSettingsSearchText(translate(entry.descriptionKey))
      : "";

    let descriptionOnlyTokens = 0;
    let matchesAll = true;
    for (const token of tokens) {
      if (primaryHaystack.includes(token)) {
        continue;
      }
      if (descriptionHaystack.includes(token)) {
        descriptionOnlyTokens++;
      } else {
        matchesAll = false;
        break;
      }
    }
    if (!matchesAll) {
      continue;
    }

    let rank: SettingsSearchRank = SettingsSearchRank.Other;
    if (normalizedLabel.startsWith(normalizedQuery)) {
      rank = SettingsSearchRank.LabelPrefix;
    } else if (tokens.every((token) => normalizedLabel.includes(token))) {
      rank = SettingsSearchRank.LabelContains;
    }

    matches.push({ entry, rank, label, descriptionOnlyTokens });
  }

  // Array.prototype.sort is stable, so equal ranks keep registry order.
  return matches
    .sort((a, b) => a.rank - b.rank || a.descriptionOnlyTokens - b.descriptionOnlyTokens)
    .map(({ descriptionOnlyTokens: _, ...result }) => result);
}
