import { firstValueFrom, map, merge, Observable } from "rxjs";

import {
  CipherUse,
  SaveCandidate,
} from "@bitwarden/browser/autofill/services/abstractions/fill-cipher-policy";
import { DefaultFillCipherPolicy } from "@bitwarden/browser/autofill/services/default-fill-cipher-policy";
import { UriMatchStrategySetting } from "@bitwarden/common/models/domain/domain-service";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { SortedCiphersCache } from "@bitwarden/common/vault/models/domain/sorted-ciphers-cache";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { RestrictedCipherPolicy } from "@bitwarden/common/vault/utils/restricted-cipher-policy";
import type { RevealableCiphers } from "@bitwarden/vault";

/** The uses that get the revealed views: the ones the user picks a cipher in, and the badge. */
const REVEALED_USES: ReadonlySet<CipherUse> = new Set([
  CipherUse.UserFill,
  CipherUse.PasskeySignIn,
  CipherUse.Badge,
]);

/**
 * The uses that also list a leased cipher the user has not used yet, by its restricted stored copy
 * (name and URIs). A restricted copy holds no passkeys, so passkey sign-in does not list it.
 */
const UNUSED_LEASE_USES: ReadonlySet<CipherUse> = new Set([CipherUse.UserFill, CipherUse.Badge]);

/**
 * Adds the leased ciphers to user fills, passkey sign-ins and the badge count only. Every other
 * use gets the stored ciphers. Blocks a save prompt for a form that may hold a leased login.
 *
 * The server audits each fetch of a leased cipher as a use, so the lists offer a leased cipher the
 * user has not used yet by its restricted copy, and a lookup that picks a cipher to fill
 * ({@link ciphersForIds} and the keyboard shortcut rotations) fetches it first.
 */
export class PamFillCipherPolicy extends DefaultFillCipherPolicy {
  /** The keyboard shortcut rotations, used only while the user holds leases. */
  private readonly sortedCiphersCache: SortedCiphersCache;
  /** The ciphers each cached URL or type key was built from, so a change rebuilds the rotation. */
  private readonly cachedSignatures = new Map<string, string>();

  constructor(
    cipherService: CipherService,
    private readonly revealedCipherService: RevealedCipherService & RevealableCiphers,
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
      this.revealedCipherService.revealable$(userId).pipe(map((): void => undefined)),
    );
  }

  override async ciphers(userId: UserId, use: CipherUse): Promise<CipherView[]> {
    if (!REVEALED_USES.has(use)) {
      return super.ciphers(userId, use);
    }
    const [ciphers, { revealed, unused }] = await Promise.all([
      super.ciphers(userId, use),
      this.getLeased(userId, use),
    ]);
    return withLeased(ciphers, revealed.concat(unused));
  }

  /** Fetches each leased cipher among `ids` that the user has not used yet. */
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
      this.revealAll(userId, ids),
    ]);
    return withLeased(ciphers, revealed);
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
    const [ciphers, { revealed, unused }] = await Promise.all([
      super.ciphersForUrl(url, userId, use, options),
      this.getLeased(userId, use),
    ]);
    if (revealed.length === 0 && unused.length === 0) {
      return ciphers;
    }
    const matching = await Promise.all([
      this.cipherService.filterCiphersForUrl(
        revealed,
        url,
        options?.includeOtherTypes,
        options?.defaultMatch,
      ),
      this.cipherService.filterRestrictedCiphersForUrl(
        unused,
        url,
        options?.includeOtherTypes,
        options?.defaultMatch,
      ),
    ]);
    return withLeased(ciphers, matching.flat());
  }

  override async nextCipherForUrl(url: string, userId: UserId): Promise<CipherView | undefined> {
    if (!(await this.holdsLeases(userId))) {
      return super.nextCipherForUrl(url, userId);
    }
    const next = this.nextInRotation(
      url,
      await this.ciphersForUrl(url, userId, CipherUse.UserFill),
    );
    return this.revealPicked(userId, next);
  }

  override async nextCardCipher(userId: UserId): Promise<CipherView | undefined> {
    if (!(await this.holdsLeases(userId))) {
      return super.nextCardCipher(userId);
    }
    return this.nextOfType(userId, CipherType.Card, "cardCiphers");
  }

  override async nextIdentityCipher(userId: UserId): Promise<CipherView | undefined> {
    if (!(await this.holdsLeases(userId))) {
      return super.nextIdentityCipher(userId);
    }
    return this.nextOfType(userId, CipherType.Identity, "identityCiphers");
  }

  /** Advances both the stored and the leased rotation. */
  override advanceRotation(url: string): void {
    super.advanceRotation(url);
    this.sortedCiphersCache.updateLastUsedIndex(url);
  }

  /**
   * False when the username, password, or new password of the form is a revealed login for its
   * URL, or when a leased login the user has not used yet matches the URL. Its restricted copy has
   * no username or password to compare, so any form on its site may hold its secret.
   */
  override async canOfferSave(form: SaveCandidate, userId: UserId): Promise<boolean> {
    const username = form.username?.toLowerCase();
    const passwords = [form.password, form.newPassword].filter((p) => !!p);
    const [revealed, unused] = await Promise.all([
      this.getRevealed(userId),
      this.getUnused(userId),
    ]);
    const matches = revealed.filter((c) => {
      const usernameMatches = !!username && c.login?.username?.toLowerCase() === username;
      const passwordMatches = !!c.login?.password && passwords.includes(c.login.password);
      return usernameMatches || passwordMatches;
    });
    const unusedLogins = unused.filter((c) => c.type === CipherType.Login);
    if (matches.length === 0 && unusedLogins.length === 0) {
      return true;
    }
    const [revealedForUrl, unusedForUrl] = await Promise.all([
      this.cipherService.filterCiphersForUrl(matches, form.uri),
      this.cipherService.filterRestrictedCiphersForUrl(unusedLogins, form.uri),
    ]);
    return revealedForUrl.length === 0 && unusedForUrl.length === 0;
  }

  /** The next card or identity rotation entry, from the stored ciphers and the leased ones. */
  private async nextOfType(
    userId: UserId,
    type: CipherType,
    key: string,
  ): Promise<CipherView | undefined> {
    const ciphers = (await this.ciphers(userId, CipherUse.UserFill)).filter(
      (c) => c.type === type && c.deletedDate == null && !c.isArchived,
    );
    return this.revealPicked(userId, this.nextInRotation(key, ciphers));
  }

  private nextInRotation(key: string, ciphers: CipherView[]): CipherView | undefined {
    if (ciphers.length === 0) {
      return undefined;
    }
    // A lease that starts or ends, a first use, or a stored cipher that changes rebuilds the rotation.
    const signature = ciphers
      .map((c) => `${c.id}:${c.partial}:${c.revisionDate?.getTime()}`)
      .sort()
      .join();
    if (!this.sortedCiphersCache.isCached(key) || this.cachedSignatures.get(key) !== signature) {
      this.sortedCiphersCache.addCiphers(key, ciphers);
      this.cachedSignatures.set(key, signature);
    }
    return this.sortedCiphersCache.getNext(key) ?? undefined;
  }

  /** The picked cipher, fetched first when it is a leased one the user has not used yet. */
  private async revealPicked(
    userId: UserId,
    picked: CipherView | undefined,
  ): Promise<CipherView | undefined> {
    if (picked == null || !RestrictedCipherPolicy.isRestricted(picked)) {
      return picked;
    }
    return (
      (await this.revealedCipherService.getOrReveal(userId, picked.id as CipherId)) ?? undefined
    );
  }

  /** The full views of the leased ciphers among `ids`, fetching the ones not used yet. */
  private async revealAll(userId: UserId, ids: string[]): Promise<CipherView[]> {
    const revealable = await firstValueFrom(this.revealedCipherService.revealable$(userId));
    const leasedIds = ids.filter((id) => revealable.has(id as CipherId));
    const views = await Promise.all(
      leasedIds.map((id) => this.revealedCipherService.getOrReveal(userId, id as CipherId)),
    );
    return views.filter((view) => view != null);
  }

  /** The revealed views, and for {@link UNUSED_LEASE_USES} the leased ciphers not used yet. */
  private async getLeased(
    userId: UserId,
    use: CipherUse,
  ): Promise<{ revealed: CipherView[]; unused: CipherView[] }> {
    const [revealed, unused] = await Promise.all([
      this.getRevealed(userId),
      UNUSED_LEASE_USES.has(use) ? this.getUnused(userId) : [],
    ]);
    return { revealed, unused };
  }

  private async getRevealed(userId: UserId): Promise<CipherView[]> {
    return [...(await firstValueFrom(this.revealedCipherService.revealed$(userId))).values()];
  }

  /** The restricted stored copies of the leased ciphers the user has not used yet. */
  private async getUnused(userId: UserId): Promise<CipherView[]> {
    const [revealable, revealed] = await Promise.all([
      firstValueFrom(this.revealedCipherService.revealable$(userId)),
      firstValueFrom(this.revealedCipherService.revealed$(userId)),
    ]);
    const ids = [...revealable].filter((id) => !revealed.has(id));
    if (ids.length === 0) {
      return [];
    }
    const stored = await this.cipherService.getAllDecryptedForIdsIncludingRestricted(userId, ids);
    return stored.filter((view) => RestrictedCipherPolicy.isRestricted(view));
  }

  private async holdsLeases(userId: UserId): Promise<boolean> {
    return (await firstValueFrom(this.revealedCipherService.revealable$(userId))).size > 0;
  }
}

/**
 * Appends the leased views. The stored lookups exclude restricted ciphers, so a stored copy of the
 * same ID is no longer restricted and wins over its old leased view.
 */
function withLeased(ciphers: CipherView[], leased: CipherView[]): CipherView[] {
  const ids = new Set(ciphers.map((cipher) => cipher.id));
  return ciphers.concat(leased.filter((view) => !ids.has(view.id)));
}
