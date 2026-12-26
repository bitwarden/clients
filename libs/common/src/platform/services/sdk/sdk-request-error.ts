/**
 * Whether an SDK call failed because its request got no response: the server is unreachable, its
 * name does not resolve, or the device is offline. An error response from the server is no match.
 *
 * The SDK gives these failures no type of their own, only the `Api` variant that every failed
 * request shares, so this matches the message of the underlying request error.
 */
export function isServerUnreachableSdkError(error: unknown): boolean {
  return (
    error instanceof Error &&
    "variant" in error &&
    error.variant === "Api" &&
    error.message.includes("error sending request")
  );
}
