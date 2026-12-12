import { BehaviorSubject, Observable } from "rxjs";

import { measured, PerfTrackGroup } from "@bitwarden/logging";

import { I18nService } from "../../platform/abstractions/i18n.service";
import { LogService } from "../../platform/abstractions/log.service";
import { uuidAsString } from "../../platform/abstractions/sdk/sdk.service";
import { SendView } from "../../tools/send/models/view/send.view";
import { OrganizationId, UserId } from "../../types/guid";
import { SearchService as SearchServiceAbstraction } from "../abstractions/search.service";
import { FieldType } from "../enums/field-type.enum";
import { CipherViewLike, CipherViewLikeUtils } from "../utils/cipher-view-like-utils";

import { LunrSearchService } from "./lunr-search.service";

// Time to wait before performing a search after the user stops typing.
export const SearchTextDebounceInterval = 100; // milliseconds

const PERF_TRACK_GROUP = PerfTrackGroup.Search;
const PERF_TRACK = "Basic";

export class SearchService implements SearchServiceAbstraction {
  private readonly immediateSearchLocales: string[] = ["zh-CN", "zh-TW", "ja", "ko", "vi"];
  // Immediately search for CJK characters as they can represent complete search terms, regardless of the active locale.
  private readonly immediateSearchQueryRegex =
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
  private readonly defaultSearchableMinLength: number = 2;
  private searchableMinLength: number = this.defaultSearchableMinLength;

  private _isCipherSearching$ = new BehaviorSubject<boolean>(false);
  isCipherSearching$: Observable<boolean> = this._isCipherSearching$.asObservable();

  private _isSendSearching$ = new BehaviorSubject<boolean>(false);
  isSendSearching$: Observable<boolean> = this._isSendSearching$.asObservable();

  private lunrSearchService: LunrSearchService;

  constructor(
    private logService: LogService,
    private i18nService: I18nService,
  ) {
    this.lunrSearchService = new LunrSearchService(this.logService);
    this.i18nService.locale$.subscribe((locale) => {
      if (this.immediateSearchLocales.indexOf(locale) !== -1) {
        this.searchableMinLength = 1;
      } else {
        this.searchableMinLength = this.defaultSearchableMinLength;
      }
    });
  }

  async isSearchable(query: string | null): Promise<boolean> {
    if (query == null || query.trim() === "") {
      return false;
    }

    query = normalizeSearchQuery(query);

    if (this.immediateSearchQueryRegex.test(query)) {
      return true;
    }

    // Regular queries only require a minimum length
    return query.length >= this.searchableMinLength;
  }

  private isLunrQuery(query: string): boolean {
    return query != null && query.length > 1 && query.indexOf(">") === 0;
  }

  async searchCiphers<C extends CipherViewLike>(
    userId: UserId,
    organizationId: OrganizationId | null,
    query: string,
    ciphers: C[],
  ): Promise<C[]> {
    // Callers may still pass in null even though they are not supposed to per the parameter type
    if (query == null || query.trim() === "") {
      return ciphers;
    }

    this._isCipherSearching$.next(true);
    query = normalizeSearchQuery(query.trim().toLowerCase());
    if (!(await this.isSearchable(query))) {
      this._isCipherSearching$.next(false);
      return ciphers;
    }

    // Important: Only ever route to the lunr service when this is actually a lunr query.
    // Lunr is very performance heavy, and querying it will invoke an index build.
    if (this.isLunrQuery(query)) {
      const lunrResults = await this.lunrSearchService.searchCiphers(
        userId,
        organizationId,
        query,
        ciphers,
      );
      this._isCipherSearching$.next(false);
      return lunrResults;
    } else {
      // Use basic search if the query is not a lunr query
      const basicResults = this.searchCiphersBasic(ciphers, query);
      this._isCipherSearching$.next(false);
      return basicResults;
    }
  }

  @measured(PERF_TRACK_GROUP, PERF_TRACK)
  searchCiphersBasic<C extends CipherViewLike>(ciphers: C[], query: string) {
    // Basic search works by splitting the query into parts. Each part must occur somewhere in the vault item:
    // its name, URI hostnames, subtitle, notes or text custom fields. Order does not matter, so
    // "mycomp mail" matches "Email Work MyCompany" and "alice archived" matches by username and notes.
    //
    // Matches are ranked so the item the user means comes first: a name equal to or starting with the
    // query, then every part starting a word of the name, then parts anywhere in the name, then the
    // hostname, subtitle, and finally notes or fields. The sort is stable, so each rank keeps the
    // caller's order (by name).
    const terms = normalizeSearchQuery(query.trim().toLowerCase()).split(/\s+/).filter(Boolean);
    const phrase = terms.join(" ");
    const ranked: { cipher: C; rank: number }[] = [];
    for (const cipher of ciphers) {
      const rank = this.rankCipher(cipher, terms, phrase);
      if (rank != null) {
        ranked.push({ cipher, rank });
      }
    }
    return ranked.sort((a, b) => a.rank - b.rank).map((r) => r.cipher);
  }

  /** Lower is better; null when a query part matches nothing in the item. */
  private rankCipher(c: CipherViewLike, terms: string[], phrase: string): number | null {
    const norm = (s: string | null | undefined) => (s ? normalizeSearchQuery(s.toLowerCase()) : "");
    const name = norm(c.name);
    if (name.startsWith(phrase)) {
      return name === phrase ? 0 : 1;
    }
    const nameWords = " " + name.replace(/[^\p{L}\p{N}]+/gu, " ");
    // Hostnames, subtitle, then notes + text fields (ranks 4, 5, 6); only built when the name misses.
    let others: string[] | undefined;
    let worst = 2;
    for (const term of terms) {
      let rank = nameWords.includes(" " + term) ? 2 : name.includes(term) ? 3 : -1;
      if (rank < 0) {
        others ??= [
          (CipherViewLikeUtils.getLogin(c)?.uris ?? [])
            .map((u) => norm(u?.uri ? CipherViewLikeUtils.getUriHostname(u) : null))
            .join(" "),
          norm(CipherViewLikeUtils.subtitle(c)),
          norm(
            [
              CipherViewLikeUtils.getNotes(c),
              ...(CipherViewLikeUtils.getFields(c) ?? [])
                // Never match hidden values; list views only carry text values, full views carry all.
                .filter((f) =>
                  [undefined, FieldType.Text].includes((f as { type?: FieldType }).type),
                )
                .map((f) => f.value),
            ].join(" "),
          ),
        ];
        const i = others.findIndex((target) => target.includes(term));
        rank = i >= 0 ? 4 + i : term.length >= 8 && uuidAsString(c.id).startsWith(term) ? 6 : -1;
      }
      if (rank < 0) {
        return null;
      }
      worst = Math.max(worst, rank);
    }
    return worst;
  }

  searchSends(sends: SendView[], query: string) {
    this._isSendSearching$.next(true);
    query = normalizeSearchQuery(query.trim().toLocaleLowerCase());
    if (query === null) {
      this._isSendSearching$.next(false);
      return sends;
    }
    const sendsMatched: SendView[] = [];
    const lowPriorityMatched: SendView[] = [];
    sends.forEach((s) => {
      if (s.name != null && s.name.toLowerCase().indexOf(query) > -1) {
        sendsMatched.push(s);
      } else if (
        query.length >= 8 &&
        (s.id.startsWith(query) ||
          s.accessId.toLocaleLowerCase().startsWith(query) ||
          (s.file?.id != null && s.file.id.startsWith(query)))
      ) {
        lowPriorityMatched.push(s);
      } else if (s.notes != null && s.notes.toLowerCase().indexOf(query) > -1) {
        lowPriorityMatched.push(s);
      } else if (s.text?.text != null && s.text.text.toLowerCase().indexOf(query) > -1) {
        lowPriorityMatched.push(s);
      } else if (s.file?.fileName != null && s.file.fileName.toLowerCase().indexOf(query) > -1) {
        lowPriorityMatched.push(s);
      }
    });
    this._isSendSearching$.next(false);
    return sendsMatched.concat(lowPriorityMatched);
  }
}

// Remove accents/diacritics characters from text. This regex is equivalent to the Diacritic unicode property escape, i.e. it will match all diacritic characters.
export function normalizeSearchQuery(query: string): string {
  return query?.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
