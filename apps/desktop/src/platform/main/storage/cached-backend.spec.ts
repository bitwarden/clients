import { CachedBackend } from "./cached-backend";
import { StorageBackend } from "./storage-backend";

function createMockBackend(initial: Record<string, unknown> = {}): StorageBackend {
  let data = { ...initial };
  return {
    read: jest.fn(() => ({ ...data })),
    update: jest.fn((updater: (store: Record<string, unknown>) => Record<string, unknown>) => {
      data = updater(data);
    }),
    flush: jest.fn(() => {}),
  };
}

describe("CachedBackend", () => {
  let inner: StorageBackend;
  let onFlushError: jest.Mock;
  let sut: CachedBackend;

  beforeEach(() => {
    jest.useFakeTimers();
    inner = createMockBackend({ key1: "value1" });
    onFlushError = jest.fn();
    sut = new CachedBackend(inner, onFlushError);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe("read", () => {
    it("should load data from inner backend during construction", () => {
      expect(inner.read).toHaveBeenCalledTimes(1);
      expect(sut.read()).toEqual({ key1: "value1" });
    });

    it("should return cached data on subsequent reads without calling inner backend again", () => {
      sut.read();
      sut.read();
      sut.read();

      expect(inner.read).toHaveBeenCalledTimes(1);
    });

    it("should return updated data immediately without waiting for flush", () => {
      sut.update((store) => ({ ...store, key1: "updated" }));

      expect(sut.read()).toEqual({ key1: "updated" });
      expect(inner.update).not.toHaveBeenCalled();
    });
  });

  describe("update", () => {
    it("should flush to inner backend after debounce delay", async () => {
      sut.update((store) => ({ ...store, key1: "updated" }));

      expect(inner.update).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(200);

      expect(inner.update).toHaveBeenCalledTimes(1);
    });

    it("should coalesce rapid updates into a single flush", async () => {
      sut.update((store) => ({ ...store, key1: "first" }));
      await jest.advanceTimersByTimeAsync(100);

      sut.update((store) => ({ ...store, key1: "second" }));
      await jest.advanceTimersByTimeAsync(100);

      sut.update((store) => ({ ...store, key1: "third" }));
      await jest.advanceTimersByTimeAsync(200);

      expect(inner.update).toHaveBeenCalledTimes(1);
    });

    it("should flush after max wait even with continuous updates", async () => {
      for (let i = 0; i < 50; i++) {
        sut.update((store) => ({ ...store, iteration: i }));
        await jest.advanceTimersByTimeAsync(150);
      }

      expect((inner.update as jest.Mock).mock.calls.length).toBeGreaterThanOrEqual(1);
    });

    it("should reset debounce cycle after flush", async () => {
      sut.update(() => ({ batch: 1 }));
      await jest.advanceTimersByTimeAsync(200);

      expect(inner.update).toHaveBeenCalledTimes(1);

      sut.update(() => ({ batch: 2 }));
      await jest.advanceTimersByTimeAsync(200);

      expect(inner.update).toHaveBeenCalledTimes(2);
    });

    it("should apply sequential updates correctly", () => {
      sut.update((store) => ({ ...store, a: 1 }));
      sut.update((store) => ({ ...store, b: 2 }));

      expect(sut.read().a).toBe(1);
      expect(sut.read().b).toBe(2);
    });
  });

  describe("flush", () => {
    it("should immediately persist pending data to inner backend", () => {
      sut.update((store) => ({ ...store, key1: "pending" }));

      expect(inner.update).not.toHaveBeenCalled();

      sut.flush();

      expect(inner.update).toHaveBeenCalledTimes(1);
    });

    it("should be a no-op when there are no pending changes", () => {
      sut.flush();

      expect(inner.update).not.toHaveBeenCalled();
    });

    it("should only write once when flush is called twice sequentially", () => {
      sut.update((store) => ({ ...store, key1: "value" }));
      sut.flush();
      sut.flush();

      expect(inner.update).toHaveBeenCalledTimes(1);
    });

    it("should not double-flush if debounce timer fires after explicit flush", async () => {
      sut.update((store) => ({ ...store, key1: "value" }));
      sut.flush();

      await jest.advanceTimersByTimeAsync(5000);

      expect(inner.update).toHaveBeenCalledTimes(1);
    });
  });

  describe("unchanged store", () => {
    it("should not write when an update leaves the store unchanged", async () => {
      sut.update((store) => ({ ...store, key1: "value1" }));

      await jest.advanceTimersByTimeAsync(5000);

      expect(inner.update).not.toHaveBeenCalled();
    });

    it("should not write when changes are reverted before the flush", async () => {
      sut.update((store) => ({ ...store, key1: "changed" }));
      sut.update((store) => ({ ...store, key1: "value1" }));

      await jest.advanceTimersByTimeAsync(5000);

      expect(inner.update).not.toHaveBeenCalled();
    });

    it("should not rewrite the store when the same value is saved again after a flush", async () => {
      sut.update((store) => ({ ...store, key1: "updated" }));
      await jest.advanceTimersByTimeAsync(200);
      expect(inner.update).toHaveBeenCalledTimes(1);

      // A periodic save of identical state must not rewrite the file (#25573).
      sut.update((store) => ({ ...store, key1: "updated" }));
      await jest.advanceTimersByTimeAsync(5000);

      expect(inner.update).toHaveBeenCalledTimes(1);
    });

    it("should still write when a nested value changes", async () => {
      sut.update((store) => ({ ...store, nested: { count: 1 } }));
      await jest.advanceTimersByTimeAsync(200);
      expect(inner.update).toHaveBeenCalledTimes(1);

      sut.update((store) => ({ ...store, nested: { count: 2 } }));
      await jest.advanceTimersByTimeAsync(200);

      expect(inner.update).toHaveBeenCalledTimes(2);
      expect(inner.read()).toEqual({ key1: "value1", nested: { count: 2 } });
    });

    it("should write again after an unchanged flush when the store then changes", async () => {
      sut.update((store) => ({ ...store }));
      sut.flush();
      expect(inner.update).not.toHaveBeenCalled();

      sut.update((store) => ({ ...store, key1: "updated" }));
      sut.flush();

      expect(inner.update).toHaveBeenCalledTimes(1);
      expect(inner.read()).toEqual({ key1: "updated" });
    });
  });

  describe("flush failures", () => {
    const writeError = new Error("EBUSY: resource busy or locked, rename");

    it("should not throw from the timer or an explicit flush when the write fails", async () => {
      (inner.update as jest.Mock).mockImplementation(() => {
        throw writeError;
      });
      sut.update((store) => ({ ...store, key1: "pending" }));

      // A throw from the debounce timer would reject here.
      await jest.advanceTimersByTimeAsync(200);
      expect(() => sut.flush()).not.toThrow();

      expect(inner.update).toHaveBeenCalledTimes(2);
      expect(onFlushError).toHaveBeenCalledWith(writeError);
    });

    it("should keep the cached data after a failed write", () => {
      (inner.update as jest.Mock).mockImplementationOnce(() => {
        throw writeError;
      });
      sut.update((store) => ({ ...store, key1: "pending" }));
      sut.flush();

      expect(sut.read()).toEqual({ key1: "pending" });
    });

    it("should retry a failed write without further updates", async () => {
      (inner.update as jest.Mock).mockImplementationOnce(() => {
        throw writeError;
      });
      sut.update((store) => ({ ...store, key1: "pending" }));
      sut.flush();

      await jest.advanceTimersByTimeAsync(5000);

      expect(inner.update).toHaveBeenCalledTimes(2);
      expect(inner.read()).toEqual({ key1: "pending" });

      await jest.advanceTimersByTimeAsync(5000);

      expect(inner.update).toHaveBeenCalledTimes(2);
    });

    it("should report the error once per streak of failures", async () => {
      const update = inner.update as jest.Mock;
      update.mockImplementation(() => {
        throw writeError;
      });
      sut.update((store) => ({ ...store, key1: "pending" }));
      sut.flush();
      await jest.advanceTimersByTimeAsync(15000);

      expect(update.mock.calls.length).toBeGreaterThan(1);
      expect(onFlushError).toHaveBeenCalledTimes(1);

      update.mockReset();
      await jest.advanceTimersByTimeAsync(5000);
      update.mockImplementation(() => {
        throw writeError;
      });
      sut.update((store) => ({ ...store, key1: "again" }));
      sut.flush();

      expect(onFlushError).toHaveBeenCalledTimes(2);
    });
  });
});
