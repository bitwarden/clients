import { mock, MockProxy } from "jest-mock-extended";
import {
  BehaviorSubject,
  combineLatest,
  firstValueFrom,
  map,
  Observable,
  Subject,
  take,
  toArray,
} from "rxjs";

import { CipherUse } from "@bitwarden/browser/autofill/services/abstractions/fill-cipher-policy";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import type { RevealableCiphers } from "@bitwarden/vault";

import { PamFillCipherPolicy } from "./pam-fill-cipher-policy";

describe("PamFillCipherPolicy", () => {
  const userId = "user-id" as UserId;
  const url = "https://example.com";

  let cipherService: MockProxy<CipherService>;
  let revealed$: BehaviorSubject<ReadonlyMap<CipherId, CipherView>>;
  /** Leased ciphers the user has not used yet, so no full view is held. */
  let unused$: BehaviorSubject<ReadonlySet<CipherId>>;
  let revealedCipherService: MockProxy<RevealedCipherService & RevealableCiphers>;
  let policy: PamFillCipherPolicy;

  const view = (id: string, revisionDate = new Date(0)) =>
    Object.assign(new CipherView(), { id, revisionDate });
  /** The stored copy of a restricted cipher: name and URIs only. */
  const restricted = (id: string) => Object.assign(view(id), { partial: true });
  const reveal = (...views: CipherView[]) =>
    revealed$.next(new Map(views.map((v) => [v.id as CipherId, v])));
  const leaseUnused = (...ids: string[]) => unused$.next(new Set(ids as CipherId[]));

  const revealedUses: CipherUse[] = [CipherUse.UserFill, CipherUse.PasskeySignIn, CipherUse.Badge];
  const otherUses = Object.values(CipherUse).filter((use) => !revealedUses.includes(use));

  beforeEach(() => {
    cipherService = mock<CipherService>();
    cipherService.getAllDecrypted.mockResolvedValue([view("stored")]);
    cipherService.getAllDecryptedForUrl.mockResolvedValue([view("stored")]);
    cipherService.filterCiphersForUrl.mockImplementation(async (ciphers) =>
      ciphers.filter((c) => c.id !== "other-site"),
    );
    cipherService.sortCiphersByLastUsed.mockReturnValue(0);
    cipherService.filterRestrictedCiphersForUrl.mockImplementation(async (ciphers) =>
      ciphers.filter((c) => c.id !== "other-site"),
    );
    cipherService.getAllDecryptedForIdsIncludingRestricted.mockImplementation(
      async (_userId, ids) => ids.map(restricted),
    );
    revealed$ = new BehaviorSubject<ReadonlyMap<CipherId, CipherView>>(new Map());
    unused$ = new BehaviorSubject<ReadonlySet<CipherId>>(new Set());
    revealedCipherService = mock<RevealedCipherService & RevealableCiphers>();
    revealedCipherService.revealed$.mockReturnValue(revealed$);
    revealedCipherService.revealable$.mockReturnValue(
      combineLatest([revealed$, unused$]).pipe(
        map(([revealed, unused]) => new Set([...revealed.keys(), ...unused])),
      ),
    );
    revealedCipherService.getOrReveal.mockImplementation(
      async (_userId, id) => revealed$.value.get(id) ?? (unused$.value.has(id) ? view(id) : null),
    );

    policy = new PamFillCipherPolicy(cipherService, revealedCipherService);
  });

  describe("changed$", () => {
    it("emits for decrypted stored cipher changes and revealed view changes", async () => {
      const listViews$ = new Subject<CipherView[] | null>();
      cipherService.cipherListViews$.mockReturnValue(listViews$ as Observable<CipherView[]>);

      const emitted = firstValueFrom(policy.changed$(userId).pipe(take(3), toArray()));
      listViews$.next(null);
      listViews$.next([view("stored")]);
      reveal(view("revealed"));

      expect(await emitted).toEqual([undefined, undefined, undefined]);
    });
  });

  describe("ciphers", () => {
    it.each(revealedUses)(
      "appends the revealed views to the stored ciphers for %s",
      async (use) => {
        reveal(view("revealed"));

        const ciphers = await policy.ciphers(userId, use);

        expect(ciphers.map((c) => c.id)).toEqual(["stored", "revealed"]);
      },
    );

    it("keeps the stored copy over an old revealed view of the same cipher", async () => {
      const stored = view("stored");
      cipherService.getAllDecrypted.mockResolvedValue([stored]);
      reveal(view("stored"));

      const ciphers = await policy.ciphers(userId, CipherUse.UserFill);

      expect(ciphers).toEqual([stored]);
      expect(ciphers[0]).toBe(stored);
    });

    it.each(otherUses)("returns only the stored ciphers for %s", async (use) => {
      reveal(view("revealed"));

      const ciphers = await policy.ciphers(userId, use);

      expect(ciphers.map((c) => c.id)).toEqual(["stored"]);
    });
  });

  describe("ciphersForIds", () => {
    beforeEach(() => {
      cipherService.getAllDecryptedForIds.mockImplementation(async (_userId, ids) =>
        [view("stored")].filter((c) => ids.includes(c.id)),
      );
    });

    it.each(revealedUses)("appends the requested revealed views for %s", async (use) => {
      reveal(view("revealed"), view("unrequested"));

      const ciphers = await policy.ciphersForIds(userId, ["stored", "revealed"], use);

      expect(ciphers.map((c) => c.id)).toEqual(["stored", "revealed"]);
    });

    it.each(otherUses)("returns only the stored ciphers for %s", async (use) => {
      reveal(view("revealed"));

      const ciphers = await policy.ciphersForIds(userId, ["stored", "revealed"], use);

      expect(ciphers.map((c) => c.id)).toEqual(["stored"]);
    });
  });

  describe("ciphersForUrl", () => {
    it.each(revealedUses)(
      "appends only the revealed views that match the URL for %s",
      async (use) => {
        reveal(view("revealed"), view("other-site"));

        const ciphers = await policy.ciphersForUrl(url, userId, use, {
          includeOtherTypes: [CipherType.Card],
        });

        expect(ciphers.map((c) => c.id)).toEqual(["stored", "revealed"]);
        expect(cipherService.getAllDecryptedForUrl).toHaveBeenCalledWith(
          url,
          userId,
          [CipherType.Card],
          undefined,
        );
        expect(cipherService.filterCiphersForUrl).toHaveBeenCalledWith(
          expect.any(Array),
          url,
          [CipherType.Card],
          undefined,
        );
      },
    );

    it("returns the stored lookup as it is without revealed views", async () => {
      const ciphers = await policy.ciphersForUrl(url, userId, CipherUse.UserFill);

      expect(ciphers.map((c) => c.id)).toEqual(["stored"]);
      expect(cipherService.filterCiphersForUrl).not.toHaveBeenCalled();
    });

    it.each(otherUses)("returns only the stored ciphers for %s", async (use) => {
      reveal(view("revealed"));

      const ciphers = await policy.ciphersForUrl(url, userId, use);

      expect(ciphers.map((c) => c.id)).toEqual(["stored"]);
      expect(cipherService.filterCiphersForUrl).not.toHaveBeenCalled();
    });
  });

  describe("lastLaunchedForUrl and lastUsedForUrl", () => {
    it("return the stored cipher, not a revealed view", async () => {
      reveal(view("revealed"));
      const stored = view("stored");
      cipherService.getLastLaunchedForUrl.mockResolvedValue(stored);
      cipherService.getLastUsedForUrl.mockResolvedValue(stored);

      expect(await policy.lastLaunchedForUrl(url, userId, true)).toBe(stored);
      expect(await policy.lastUsedForUrl(url, userId, true)).toBe(stored);
    });
  });

  describe("nextCipherForUrl", () => {
    it("uses the CipherService rotation without revealed views", async () => {
      const next = view("next");
      cipherService.getNextCipherForUrl.mockResolvedValue(next);

      expect(await policy.nextCipherForUrl(url, userId)).toBe(next);
      expect(cipherService.getAllDecryptedForUrl).not.toHaveBeenCalled();
    });

    it("rotates through the stored ciphers and the revealed views", async () => {
      reveal(view("revealed"));
      const picked: string[] = [];

      for (let i = 0; i < 3; i++) {
        picked.push((await policy.nextCipherForUrl(url, userId))!.id);
        policy.advanceRotation(url);
      }

      expect(picked).toEqual(["stored", "revealed", "stored"]);
      expect(cipherService.getNextCipherForUrl).not.toHaveBeenCalled();
      expect(cipherService.updateLastUsedIndexForUrl).toHaveBeenCalledWith(url);
    });

    it("restarts the rotation when a revealed view ends", async () => {
      reveal(view("revealed"), view("second"));
      await policy.nextCipherForUrl(url, userId);
      policy.advanceRotation(url);

      reveal(view("second"));
      const next = await policy.nextCipherForUrl(url, userId);

      expect(next?.id).toBe("stored");
    });

    it("returns undefined when nothing matches the URL", async () => {
      cipherService.getAllDecryptedForUrl.mockResolvedValue([]);
      reveal(view("other-site"));

      expect(await policy.nextCipherForUrl(url, userId)).toBeUndefined();
    });
  });

  describe("nextCardCipher and nextIdentityCipher", () => {
    const typed = (id: string, type: CipherType, fields: Partial<CipherView> = {}) =>
      Object.assign(view(id), { type }, fields);

    beforeEach(() => {
      cipherService.getAllDecrypted.mockResolvedValue([
        typed("stored-card", CipherType.Card),
        typed("stored-identity", CipherType.Identity),
        typed("stored-login", CipherType.Login),
      ]);
    });

    it("uses the CipherService rotation without revealed views", async () => {
      const card = typed("next-card", CipherType.Card);
      const identity = typed("next-identity", CipherType.Identity);
      cipherService.getNextCardCipher.mockResolvedValue(card);
      cipherService.getNextIdentityCipher.mockResolvedValue(identity);

      expect(await policy.nextCardCipher(userId)).toBe(card);
      expect(await policy.nextIdentityCipher(userId)).toBe(identity);
      expect(cipherService.getAllDecrypted).not.toHaveBeenCalled();
    });

    it("rotates through the stored cards and the revealed cards", async () => {
      reveal(typed("revealed-card", CipherType.Card));
      const picked: string[] = [];

      for (let i = 0; i < 3; i++) {
        picked.push((await policy.nextCardCipher(userId))!.id);
        policy.advanceRotation("cardCiphers");
      }

      expect(picked).toEqual(["stored-card", "revealed-card", "stored-card"]);
      expect(cipherService.getNextCardCipher).not.toHaveBeenCalled();
    });

    it("rotates through the stored identities and the revealed identities", async () => {
      reveal(typed("revealed-identity", CipherType.Identity));
      const picked: string[] = [];

      for (let i = 0; i < 3; i++) {
        picked.push((await policy.nextIdentityCipher(userId))!.id);
        policy.advanceRotation("identityCiphers");
      }

      expect(picked).toEqual(["stored-identity", "revealed-identity", "stored-identity"]);
      expect(cipherService.getNextIdentityCipher).not.toHaveBeenCalled();
    });

    it("leaves out other types and deleted or archived cards", async () => {
      reveal(
        typed("revealed-login", CipherType.Login),
        typed("deleted-card", CipherType.Card, { deletedDate: new Date() }),
        typed("archived-card", CipherType.Card, { archivedDate: new Date() }),
      );
      const picked: string[] = [];

      for (let i = 0; i < 2; i++) {
        picked.push((await policy.nextCardCipher(userId))!.id);
        policy.advanceRotation("cardCiphers");
      }

      expect(picked).toEqual(["stored-card", "stored-card"]);
    });

    it("restarts the rotation when a revealed card ends", async () => {
      reveal(typed("revealed-card", CipherType.Card), typed("second", CipherType.Login));
      await policy.nextCardCipher(userId);
      policy.advanceRotation("cardCiphers");

      reveal(typed("second", CipherType.Login));
      const next = await policy.nextCardCipher(userId);

      expect(next?.id).toBe("stored-card");
    });

    it("returns undefined when no card is available", async () => {
      cipherService.getAllDecrypted.mockResolvedValue([]);
      reveal(typed("revealed-login", CipherType.Login));

      expect(await policy.nextCardCipher(userId)).toBeUndefined();
    });
  });

  describe("canOfferSave", () => {
    beforeEach(() => {
      reveal(
        Object.assign(view("revealed"), {
          login: { username: "Admin", password: "revealed" },
        }),
      );
      cipherService.filterCiphersForUrl.mockImplementation(async (ciphers, ciphersUrl) =>
        ciphersUrl === url ? ciphers : [],
      );
    });

    it.each([
      [false, "the revealed username, in any case", { username: "ADMIN", password: "other" }],
      [false, "a password-only form", { username: "", password: "revealed" }],
      [
        false,
        "a change-password form with no username",
        { password: "old", newPassword: "revealed" },
      ],
      [true, "another username and password", { username: "other", password: "other" }],
      [true, "another site", { username: "Admin", password: "revealed", uri: "https://other.com" }],
    ])("is %s for %s", async (expected, _, form) => {
      const data = { uri: url, username: "", ...form };

      expect(await policy.canOfferSave(data, userId)).toBe(expected);
    });

    it("is true without revealed views", async () => {
      reveal();

      expect(await policy.canOfferSave({ uri: url, username: "Admin" }, userId)).toBe(true);
    });
  });
  describe("leased ciphers the user has not used yet", () => {
    const listingUses: CipherUse[] = [CipherUse.UserFill, CipherUse.Badge];
    const otherListingUses = Object.values(CipherUse).filter((use) => !listingUses.includes(use));

    beforeEach(() => leaseUnused("unused"));

    it.each(listingUses)("lists the restricted copy without fetching it for %s", async (use) => {
      const ciphers = await policy.ciphers(userId, use);

      expect(ciphers.map((c) => [c.id, c.partial])).toEqual([
        ["stored", false],
        ["unused", true],
      ]);
      expect(revealedCipherService.getOrReveal).not.toHaveBeenCalled();
    });

    it.each(otherListingUses)("does not list it for %s", async (use) => {
      const ciphers = await policy.ciphers(userId, use);

      expect(ciphers.map((c) => c.id)).toEqual(["stored"]);
    });

    it("matches it to the URL by its restricted copy's URIs", async () => {
      leaseUnused("unused", "other-site");

      const ciphers = await policy.ciphersForUrl(url, userId, CipherUse.UserFill);

      expect(ciphers.map((c) => c.id)).toEqual(["stored", "unused"]);
      expect(cipherService.filterRestrictedCiphersForUrl).toHaveBeenCalledWith(
        [expect.objectContaining({ id: "unused" }), expect.objectContaining({ id: "other-site" })],
        url,
        undefined,
        undefined,
      );
      expect(revealedCipherService.getOrReveal).not.toHaveBeenCalled();
    });

    it.each([CipherUse.UserFill, CipherUse.PasskeySignIn])(
      "fetches it when %s picks it by id",
      async (use) => {
        cipherService.getAllDecryptedForIds.mockResolvedValue([]);

        const [cipher] = await policy.ciphersForIds(userId, ["unused"], use);

        expect(revealedCipherService.getOrReveal).toHaveBeenCalledWith(userId, "unused");
        expect(cipher.id).toBe("unused");
        expect(cipher.partial).toBeFalsy();
      },
    );

    it("does not fetch it for a lookup that only shows ciphers", async () => {
      cipherService.getAllDecryptedForIds.mockResolvedValue([]);

      await policy.ciphersForIds(userId, ["unused"], CipherUse.SavePrompt);

      expect(revealedCipherService.getOrReveal).not.toHaveBeenCalled();
    });

    it("does not fetch a cipher the user holds no lease on", async () => {
      cipherService.getAllDecryptedForIds.mockResolvedValue([]);

      const ciphers = await policy.ciphersForIds(userId, ["unleased"], CipherUse.UserFill);

      expect(ciphers).toEqual([]);
      expect(revealedCipherService.getOrReveal).not.toHaveBeenCalled();
    });

    it("fetches it when the keyboard shortcut rotation reaches it", async () => {
      policy.advanceRotation(url);
      await policy.nextCipherForUrl(url, userId);
      policy.advanceRotation(url);

      const next = await policy.nextCipherForUrl(url, userId);

      expect(revealedCipherService.getOrReveal).toHaveBeenCalledWith(userId, "unused");
      expect(next?.id).toBe("unused");
      expect(next?.partial).toBeFalsy();
    });

    it("returns undefined when the rotation reaches it and the fetch fails", async () => {
      cipherService.getAllDecryptedForUrl.mockResolvedValue([]);
      revealedCipherService.getOrReveal.mockResolvedValue(null);

      expect(await policy.nextCipherForUrl(url, userId)).toBeUndefined();
    });

    it("blocks a save prompt on its site, whatever the form holds", async () => {
      cipherService.filterRestrictedCiphersForUrl.mockImplementation(async (ciphers, ciphersUrl) =>
        ciphersUrl === url ? ciphers : [],
      );
      cipherService.getAllDecryptedForIdsIncludingRestricted.mockResolvedValue([
        Object.assign(restricted("unused"), { type: CipherType.Login }),
      ]);

      expect(await policy.canOfferSave({ uri: url, username: "anyone" }, userId)).toBe(false);
      expect(
        await policy.canOfferSave({ uri: "https://other.com", username: "anyone" }, userId),
      ).toBe(true);
    });
  });
});
