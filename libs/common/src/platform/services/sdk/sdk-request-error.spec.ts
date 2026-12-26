import { isServerUnreachableSdkError } from "./sdk-request-error";

function sdkError(variant: string, message: string): Error {
  return Object.assign(new Error(message), { name: "EditCipherError", variant });
}

describe("isServerUnreachableSdkError", () => {
  it("matches a request that got no response", () => {
    const error = sdkError("Api", "error in reqwest-middleware: error sending request");

    expect(isServerUnreachableSdkError(error)).toBe(true);
  });

  it("does not match an error response from the server", () => {
    const error = sdkError("Api", "error in response: status code 503 Service Unavailable");

    expect(isServerUnreachableSdkError(error)).toBe(false);
  });

  it("does not match another variant with the same message", () => {
    const error = sdkError("Crypto", "error sending request");

    expect(isServerUnreachableSdkError(error)).toBe(false);
  });

  it("does not match an error that is not from the SDK", () => {
    expect(isServerUnreachableSdkError(new Error("error sending request"))).toBe(false);
    expect(isServerUnreachableSdkError("error sending request")).toBe(false);
    expect(isServerUnreachableSdkError(undefined)).toBe(false);
  });
});
