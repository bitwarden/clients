import { CipherView } from "../view/cipher.view";

import { SortedCiphersCache } from "./sorted-ciphers-cache";

describe("SortedCiphersCache", () => {
  const url = "https://example.com";

  let cache: SortedCiphersCache;

  const view = (id: string) => Object.assign(new CipherView(), { id });

  /** Picks a cipher with `pick`, then moves the rotation with `move`, `times` times. */
  const walk = (times: number, pick: () => CipherView, move: () => void) =>
    Array.from({ length: times }, () => {
      const id = pick().id;
      move();
      return id;
    });

  beforeEach(() => {
    jest.useFakeTimers();
    cache = new SortedCiphersCache(() => 0);
    cache.addCiphers(url, [view("a"), view("b"), view("c")]);
  });

  afterEach(() => {
    cache.clear();
    jest.useRealTimers();
  });

  it("cycles forward through the ciphers and wraps to the first", () => {
    const picked = walk(
      4,
      () => cache.getNext(url),
      () => cache.updateLastUsedIndex(url),
    );

    expect(picked).toEqual(["a", "b", "c", "a"]);
  });

  it("cycles backward from the start of the rotation, wrapping to the last cipher", () => {
    const picked = walk(
      4,
      () => cache.getPrevious(url),
      () => cache.updateLastUsedIndexToPrevious(url),
    );

    expect(picked).toEqual(["c", "b", "a", "c"]);
  });

  it("goes back to the cipher filled before the last one", () => {
    walk(
      2,
      () => cache.getNext(url),
      () => cache.updateLastUsedIndex(url),
    );

    // "a" then "b" were filled; going back offers "a" again.
    expect(cache.getPrevious(url).id).toBe("a");
    cache.updateLastUsedIndexToPrevious(url);
    // Going forward again from "a" offers "b".
    expect(cache.getNext(url).id).toBe("b");
  });

  it("offers the only cipher in both directions", () => {
    cache.addCiphers(url, [view("only")]);

    expect(cache.getPrevious(url).id).toBe("only");
    cache.updateLastUsedIndexToPrevious(url);
    expect(cache.getPrevious(url).id).toBe("only");
    expect(cache.getNext(url).id).toBe("only");
  });

  it("returns null for a URL it has not cached", () => {
    expect(cache.getPrevious("https://other.example")).toBeNull();
  });

  it("forgets the rotation after the cache expires", () => {
    cache.getPrevious(url);

    jest.advanceTimersByTime(3000);

    expect(cache.isCached(url)).toBe(false);
  });

  it("keeps the rotation alive while the user steps backward", () => {
    jest.advanceTimersByTime(2000);
    cache.getPrevious(url);
    jest.advanceTimersByTime(2000);

    // 4 s after the rotation was cached, but only 2 s after the last step.
    expect(cache.isCached(url)).toBe(true);

    jest.advanceTimersByTime(1000);

    expect(cache.isCached(url)).toBe(false);
  });

  it("restarts the reverse rotation from the last cipher once rebuilt after expiry", () => {
    walk(
      2,
      () => cache.getNext(url),
      () => cache.updateLastUsedIndex(url),
    );

    jest.advanceTimersByTime(3000);
    cache.addCiphers(url, [view("a"), view("b"), view("c")]);

    expect(cache.getPrevious(url).id).toBe("c");
  });
});
