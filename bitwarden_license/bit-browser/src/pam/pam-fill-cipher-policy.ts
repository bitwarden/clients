import { firstValueFrom, map, merge, Observable } from "rxjs";

import {
  CipherUse,
  SaveCandidate,
} from "@bitwarden/browser/autofill/services/abstractions/fill-cipher-policy";
import { DefaultFillCipherPolicy } from "@bitwarden/browser/autofill/services/default-fill-cipher-policy";
import { UriMatchStrategySetting } from "@bitwarden/common/models/domain/domain-service";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { SortedCiphersCache } from "@bitwarden/common/vault/models/domain/sorted-ciphers-cache";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

/** The uses that get the revealed views: the ones the user picks a cipher in, and the badge. */
const REVEALED_USES: ReadonlySet<CipherUse> = new Set([
  CipherUse.UserFill,
  CipherUse.PasskeySignIn,
  CipherUse.Badge,
]);

/**
 * Adds the revealed views (see {@link RevealedCipherService}) to user fills, passkey sign-ins and
 * the badge count only. Every other use gets the stored ciphers. Blocks a save prompt for a form
 * that holds a revealed login.
 */
export class PamFillCipherPolicy extends DefaultFillCipherPolicy {
  /** The keyboard shortcut rotations, used only while the user has revealed views. */
  private readonly sortedCiphersCache: SortedCiphersCache;
  /** The ciphers each cached URL or type key was built from, so a change rebuilds the rotation. */
  private readonly cachedSignatures = new Map<string, string>();

  constructor(
    cipherService: CipherService,
    private readonly revealedCipherService: RevealedCipherService,
  ) {
    super(cipherService);
    this.sortedCiphersCache = new SortedCiphersCache((a, b) =>
      this.cipherService.sortCiphersByLastUsed(a, b),
    );
  }

  override changed$(userId: UserId): Observable<void> {
    return merge(
      super.changed$(userId),
      this.revealedCipherService.revealed$(userId).pipe(map((): void => undefined)),
    );
  }

  override async ciphers(userId: UserId, use: CipherUse): Promise<CipherView[]> {
    if (!REVEALED_USES.has(use)) {
      return super.ciphers(userId, use);
    }
    const [ciphers, revealed] = await Promise.all([
      super.ciphers(userId, use),
      this.getRevealed(userId),
    ]);
    return withRevealed(ciphers, revealed);
  }

  override async ciphersForIds(
    userId: UserId,
    ids: string[],
    use: CipherUse,
  ): Promise<CipherView[]> {
    if (!REVEALED_USES.has(use)) {
      return super.ciphersForIds(userId, ids, use);
    }
    const [ciphers, revealed] = await Promise.all([
      super.ciphersForIds(userId, ids, use),
      this.getRevealed(userId),
    ]);
    return withRevealed(
      ciphers,
      revealed.filter((view) => ids.includes(view.id)),
    );
  }

  override async ciphersForUrl(
    url: string,
    userId: UserId,
    use: CipherUse,
    options?: { includeOtherTypes?: CipherType[]; defaultMatch?: UriMatchStrategySetting },
  ): Promise<CipherView[]> {
    if (!REVEALED_USES.has(use)) {
      return super.ciphersForUrl(url, userId, use, options);
    }
    const [ciphers, revealed] = await Promise.all([
      super.ciphersForUrl(url, userId, use, options),
      this.getRevealed(userId),
    ]);
    if (revealed.length === 0) {
      return ciphers;
    }
    const matching = await this.cipherService.filterCiphersForUrl(
      revealed,
      url,
      options?.includeOtherTypes,
      options?.defaultMatch,
    );
    return withRevealed(ciphers, matching);
  }

  override async nextCipherForUrl(url: string, userId: UserId): Promise<CipherView | undefined> {
    if ((await this.getRevealed(userId)).length === 0) {
      return super.nextCipherForUrl(url, userId);
    }

    return this.nextInRotation(url, await this.ciphersForUrl(url, userId, CipherUse.UserFill));
  }

  override async previousCipherForUrl(
    url: string,
    userId: UserId,
  ): Promise<CipherView | undefined> {
    if ((await this.getRevealed(userId)).length === 0) {
      return super.previousCipherForUrl(url, userId);
    }

    return this.previousInRotation(url, await this.ciphersForUrl(url, userId, CipherUse.UserFill));
  }

  override async nextCardCipher(userId: UserId): Promise<CipherView | undefined> {
    if ((await this.getRevealed(userId)).length === 0) {
      return super.nextCardCipher(userId);
    }
    return this.nextOfType(userId, CipherType.Card, "cardCiphers");
  }

  override async nextIdentityCipher(userId: UserId): Promise<CipherView | undefined> {
    if ((await this.getRevealed(userId)).length === 0) {
      return super.nextIdentityCipher(userId);
    }
    return this.nextOfType(userId, CipherType.Identity, "identityCiphers");
  }

  /** Advances both the stored and the revealed rotation. */
  override advanceRotation(url: string): void {
    super.advanceRotation(url);
    this.sortedCiphersCache.updateLastUsedIndex(url);
  }

  /** Moves both the stored and the revealed rotation back one cipher. */
  override reverseRotation(url: string): void {
    super.reverseRotation(url);
    this.sortedCiphersCache.updateLastUsedIndexToPrevious(url);
  }

  /** False when the username, password, or new password of the form is a revealed login for its URL. */
  override async canOfferSave(form: SaveCandidate, userId: UserId): Promise<boolean> {
    const username = form.username?.toLowerCase();
    const passwords = [form.password, form.newPassword].filter((p) => !!p);
    const matches = (await this.getRevealed(userId)).filter((c) => {
      const usernameMatches = !!username && c.login?.username?.toLowerCase() === username;
      const passwordMatches = !!c.login?.password && passwords.includes(c.login.password);
      return usernameMatches || passwordMatches;
    });
    return (
      matches.length === 0 ||
      (await this.cipherService.filterCiphersForUrl(matches, form.uri)).length === 0
    );
  }

  /** The next card or identity rotation entry, from the stored ciphers and the revealed views. */
  private async nextOfType(
    userId: UserId,
    type: CipherType,
    key: string,
  ): Promise<CipherView | undefined> {
    const ciphers = (await this.ciphers(userId, CipherUse.UserFill)).filter(
      (c) => c.type === type && c.deletedDate == null && !c.isArchived,
    );
    return this.nextInRotation(key, ciphers);
  }

  private nextInRotation(key: string, ciphers: CipherView[]): CipherView | undefined {
    return this.cacheRotation(key, ciphers)
      ? (this.sortedCiphersCache.getNext(key) ?? undefined)
      : undefined;
  }

  private previousInRotation(key: string, ciphers: CipherView[]): CipherView | undefined {
    return this.cacheRotation(key, ciphers)
      ? (this.sortedCiphersCache.getPrevious(key) ?? undefined)
      : undefined;
  }

  /** Caches the rotation for `key`, rebuilding it when its ciphers changed. False when there are none. */
  private cacheRotation(key: string, ciphers: CipherView[]): boolean {
    if (ciphers.length === 0) {
      return false;
    }
    // A revealed view that ends, or a stored cipher that changes, rebuilds the rotation.
    const signature = ciphers
      .map((c) => `${c.id}:${c.partial}:${c.revisionDate?.getTime()}`)
      .sort()
      .join();
    if (!this.sortedCiphersCache.isCached(key) || this.cachedSignatures.get(key) !== signature) {
      this.sortedCiphersCache.addCiphers(key, ciphers);
      this.cachedSignatures.set(key, signature);
    }
    return true;
  }

  private async getRevealed(userId: UserId): Promise<CipherView[]> {
    return [...(await firstValueFrom(this.revealedCipherService.revealed$(userId))).values()];
  }
}

/**
 * Appends the revealed views. The stored lookups exclude restricted ciphers, so a stored copy of
 * the same ID is no longer restricted and wins over its old revealed view.
 */
function withRevealed(ciphers: CipherView[], revealed: CipherView[]): CipherView[] {
  const ids = new Set(ciphers.map((cipher) => cipher.id));
  return ciphers.concat(revealed.filter((view) => !ids.has(view.id)));
}
