import { online$, ONLINE_POLL_MS } from "./online";

describe("online$", () => {
  let onLine: jest.SpyInstance<boolean>;

  const setOnline = (online: boolean) => {
    onLine.mockReturnValue(online);
    globalThis.dispatchEvent(new Event(online ? "online" : "offline"));
  };

  beforeEach(() => {
    jest.useFakeTimers();
    onLine = jest.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    jest.useRealTimers();
    onLine.mockRestore();
  });

  it("emits the current state on subscribe, then each change", () => {
    const emissions: boolean[] = [];
    const subscription = online$().subscribe((online) => emissions.push(online));

    setOnline(false);
    setOnline(true);
    subscription.unsubscribe();

    expect(emissions).toEqual([true, false, true]);
  });

  it("reads the state on subscribe, not on creation", () => {
    const observable = online$();
    onLine.mockReturnValue(false);
    const emissions: boolean[] = [];

    observable.subscribe((online) => emissions.push(online)).unsubscribe();

    expect(emissions).toEqual([false]);
  });

  it("does not re-emit when an event repeats the current state", () => {
    const emissions: boolean[] = [];
    const subscription = online$().subscribe((online) => emissions.push(online));

    setOnline(true);
    setOnline(false);
    setOnline(false);
    subscription.unsubscribe();

    expect(emissions).toEqual([true, false]);
  });

  it("notices a change that fires no event within the poll interval", () => {
    const emissions: boolean[] = [];
    const subscription = online$().subscribe((online) => emissions.push(online));

    onLine.mockReturnValue(false);
    jest.advanceTimersByTime(ONLINE_POLL_MS - 1);
    expect(emissions).toEqual([true]);

    jest.advanceTimersByTime(1);
    expect(emissions).toEqual([true, false]);

    onLine.mockReturnValue(true);
    jest.advanceTimersByTime(ONLINE_POLL_MS);
    subscription.unsubscribe();

    expect(emissions).toEqual([true, false, true]);
  });

  it("does not re-emit when a poll reads the current state", () => {
    const emissions: boolean[] = [];
    const subscription = online$().subscribe((online) => emissions.push(online));

    jest.advanceTimersByTime(ONLINE_POLL_MS * 3);
    subscription.unsubscribe();

    expect(emissions).toEqual([true]);
  });
});
