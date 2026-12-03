const POLL_TIMEOUT_MS = 15_000;
const POLL_INTERVAL_MS = 250;

export type PollOptions = {
  timeout?: number;
  interval?: number;
  /** Names what was awaited, for the error thrown when the predicate never held. */
  message: string;
};

/**
 * Calls `fn` until its result satisfies `predicate`, and returns that result. A call that throws
 * counts as not satisfied yet, e.g. the client has not loaded its automation driver; the last
 * such error is the cause of the timeout.
 */
export async function poll<T>(
  fn: () => Promise<T>,
  predicate: (value: T) => boolean,
  { timeout = POLL_TIMEOUT_MS, interval = POLL_INTERVAL_MS, message }: PollOptions,
): Promise<T> {
  const deadline = Date.now() + timeout;
  let last: { value: T } | { error: unknown } | undefined;

  do {
    try {
      const value = await fn();
      if (predicate(value)) {
        return value;
      }
      last = { value };
    } catch (error) {
      last = { error };
    }

    await new Promise((resolve) => setTimeout(resolve, interval));
  } while (Date.now() < deadline);

  const cause = last != null && "error" in last ? last.error : undefined;
  const lastValue =
    last != null && "value" in last ? ` Last value: ${JSON.stringify(last.value)}.` : "";
  throw Object.assign(
    new Error(`Timed out after ${timeout}ms waiting for ${message}.${lastValue}`),
    { cause },
  );
}

export async function waitForUrl(
  driver: WebdriverIO.Browser,
  pattern: RegExp,
  { timeout = POLL_TIMEOUT_MS }: { timeout?: number } = {},
) {
  await driver.waitUntil(async () => pattern.test(await driver.getUrl()), {
    timeout,
    timeoutMsg: `URL did not match ${pattern} within ${timeout}ms`,
  });
}
