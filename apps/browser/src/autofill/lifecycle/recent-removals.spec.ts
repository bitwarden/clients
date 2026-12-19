import { RECENT_REMOVAL_WARNING_MS, RecentRemovals } from "./recent-removals";

describe("RecentRemovals", () => {
  let now: number;
  let evicted: Array<[number, number]>;
  let removals: RecentRemovals;

  beforeEach(() => {
    now = 0;
    evicted = [];
    removals = new RecentRemovals(
      (tabId, ageMs) => evicted.push([tabId, ageMs]),
      () => now,
      2,
    );
  });

  it("remembers a removed tab", () => {
    removals.add(1);

    expect(removals.has(1)).toBe(true);
    expect(removals.has(2)).toBe(false);
  });

  it("forgets the oldest removal once the capacity is exceeded", () => {
    removals.add(1);
    removals.add(2);

    removals.add(3);

    expect([1, 2, 3].map((tabId) => removals.has(tabId))).toEqual([false, true, true]);
  });

  it("treats a repeated removal as the newest", () => {
    removals.add(1);
    removals.add(2);
    removals.add(1);

    removals.add(3);

    expect([1, 2, 3].map((tabId) => removals.has(tabId))).toEqual([true, false, true]);
  });

  it.each([
    { ageMs: RECENT_REMOVAL_WARNING_MS - 1, reported: [[1, RECENT_REMOVAL_WARNING_MS - 1]] },
    { ageMs: RECENT_REMOVAL_WARNING_MS, reported: [] },
  ])("forgetting a removal $ageMs ms old reports $reported", ({ ageMs, reported }) => {
    removals.add(1);
    removals.add(2);
    now = ageMs;

    removals.add(3);

    expect(evicted).toEqual(reported);
  });

  it("keeps a removal however old, while within capacity", () => {
    removals.add(1);
    now = RECENT_REMOVAL_WARNING_MS * 10;

    removals.add(2);

    expect(removals.has(1)).toBe(true);
  });

  it("measures a repeated removal's age from its latest removal", () => {
    removals.add(1);
    now = RECENT_REMOVAL_WARNING_MS;
    removals.add(1);
    removals.add(2);

    removals.add(3);

    expect(evicted).toEqual([[1, 0]]);
  });

  it("keeps only the latest removals as it wraps around the ring", () => {
    [1, 2, 3, 4, 5].forEach((tabId) => removals.add(tabId));

    expect([1, 2, 3, 4, 5].map((tabId) => removals.has(tabId))).toEqual([
      false,
      false,
      false,
      true,
      true,
    ]);
  });

  it("overwrites an older removal of a tab removed again since without forgetting the tab", () => {
    removals.add(1);
    removals.add(1);

    removals.add(2);

    expect([1, 2].map((tabId) => removals.has(tabId))).toEqual([true, true]);
    expect(evicted).toEqual([]);
  });

  it("forgets every removal when cleared, and reports none of them", () => {
    removals.add(1);
    removals.add(2);

    removals.clear();
    removals.add(3);
    removals.add(4);

    expect(removals.has(1)).toBe(false);
    expect(evicted).toEqual([]);
  });

  it.each([0, 1.5, NaN])("rejects a capacity of %p", (capacity) => {
    expect(() => new RecentRemovals(undefined, undefined, capacity)).toThrow(/positive integer/);
  });

  it("remembers only the latest removal at a capacity of 1", () => {
    const single = new RecentRemovals(undefined, () => now, 1);

    single.add(1);
    single.add(2);

    expect([1, 2].map((tabId) => single.has(tabId))).toEqual([false, true]);
  });
});
